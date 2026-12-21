import { bounds } from './geometry.js';
import { buildCsv, buildSvg, downloadFile, safeFileName } from './exports.js';
import { cutFigure, orderPieces, worldPoint, center, fmt } from './mounting.js';
import { currentVariant, projectJoints, variantLayout } from './planning.js';

const svgNS = 'http://www.w3.org/2000/svg';
const pageSize = 12;
const maxZoom = 40;

function svg(tag, attributes = {}) {
  const element = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function pathFor(rings) {
  return rings.map(ring => 'M' + ring.map(point => point.join(',')).join('L') + 'Z').join('');
}

function drawingForCut(piece, grout) {
  const figure = cutFigure(piece, grout);
  const { left, top, right, bottom } = figure.box;
  const width = right - left, height = bottom - top;
  const longest = Math.max(4, ...figure.labels.map(label => label.text.length));
  // Choose the label size so it comes out around 11 px, whatever the piece proportions.
  let font = Math.max(width, height) * .06, marginX = 0, marginY = 0;
  for (let i = 0; i < 6; i++) {
    marginX = longest * .6 * font + font;
    marginY = font * 1.8;
    font = 11 / Math.min(250 / (width + 2 * marginX), 108 / (height + 2 * marginY));
  }
  const offset = font * .5;
  const view = [left - marginX, top - marginY, width + 2 * marginX, height + 2 * marginY];
  const element = svg('svg', { viewBox: view.join(' '), role: 'img', 'aria-label': 'Kontur elementu z wymiarami' });
  if (piece.cut) element.append(svg('path', { d: pathFor([figure.ghost]), class: 'cut-removed' }));
  element.append(svg('path', { d: pathFor(figure.outline), 'fill-rule': 'evenodd', class: 'cut-outline' }));
  for (const label of figure.labels) {
    const node = svg('text', {
      x: label.x + (label.ax === 'start' ? offset : label.ax === 'end' ? -offset : 0),
      y: label.y + (label.ay === 'below' ? offset : label.ay === 'above' ? -offset : 0),
      'font-size': font, 'text-anchor': label.ax,
      'dominant-baseline': label.ay === 'below' ? 'hanging' : label.ay === 'above' ? 'text-after-edge' : 'central',
      class: 'cut-dimension'
    });
    node.textContent = label.text;
    element.append(node);
  }
  return { element, note: figure.note };
}

export function createInstallation(getProject, notifyEdit) {
  const $ = id => document.getElementById(id);
  const dialog = $('installationDialog');
  const filter = $('installationFilter');
  let items = [], page = 0, signature, result, project, grout = 0, startPoint;
  let base, view, selected;

  const doneSet = () => {
    const saved = project.planning.progress;
    return new Set(saved.key === signature ? saved.done : []);
  };
  const visiblePieces = done => filter.value === 'all'
    ? items : items.filter(piece => !done.has(piece.number) && (filter.value === 'remaining' || piece.cut));

  // Lupa: the viewBox is the visible window, and its aspect ratio never changes, so the plan keeps its size on screen.
  function setView(next) {
    const width = Math.min(base.w, Math.max(base.w / maxZoom, next.w));
    const height = width * base.h / base.w;
    view = {
      w: width, h: height,
      x: width >= base.w ? base.x : Math.min(base.x + base.w - width * .8, Math.max(base.x - width * .2, next.x)),
      y: width >= base.w ? base.y : Math.min(base.y + base.h - height * .8, Math.max(base.y - height * .2, next.y))
    };
    const plan = $('installationPlan').querySelector('svg');
    if (plan) plan.setAttribute('viewBox', [view.x, view.y, view.w, view.h].join(' '));
    $('installationPlan').classList.toggle('is-zoomed', view.w < base.w);
  }

  function zoomAt(factor, cx, cy) {
    const width = view.w / factor;
    const scale = width / view.w;
    setView({ x: cx - (cx - view.x) * scale, y: cy - (cy - view.y) * scale, w: width });
  }

  function planPoint(event) {
    const plan = $('installationPlan').querySelector('svg');
    return new DOMPoint(event.clientX, event.clientY).matrixTransform(plan.getScreenCTM().inverse());
  }

  function focusPiece(piece) {
    selected = piece.number;
    const box = piece.worldBox;
    const width = Math.max(base.w / 8, (box.right - box.left) * 5, (box.bottom - box.top) * 5 * base.w / base.h);
    const [x, y] = center(piece.world[0]);
    drawMap(doneSet());
    setView({ x: x - width / 2, y: y - width * base.h / base.w / 2, w: width });
    $('installationPlan').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function drawMap(done) {
    const { left, top, right, bottom } = bounds(project.room);
    const w = right - left, h = bottom - top, m = Math.max(w, h) * .04;
    base = { x: left - m, y: top - m, w: w + m * 2, h: h + m * 2 };
    view ??= { ...base };
    const plan = svg('svg', { viewBox: [view.x, view.y, view.w, view.h].join(' '), role: 'img', 'aria-label': 'Rzut z numerami elementów' });
    plan.append(svg('path', { d: pathFor([project.room]), class: 'cut-outline' }));
    for (const piece of items) {
      const classes = ['mount-piece'];
      if (piece.cut) classes.push('mount-cut');
      if (done.has(piece.number)) classes.push('mount-done');
      if (piece.number === selected) classes.push('mount-selected');
      const outline = svg('path', { d: pathFor(piece.world), 'fill-rule': 'evenodd', class: classes.join(' ') });
      const [x, y] = center(piece.world[0]);
      const label = svg('text', { x, y, 'font-size': Math.min(Math.max(w, h) / 70, Math.max(14, piece.width * .42)), class: 'mount-number' });
      label.textContent = piece.number;
      plan.append(outline, label);
    }
    $('installationPlan').replaceChildren(plan);
    $('installationPlan').classList.toggle('is-zoomed', view.w < base.w);
  }

  function drawRows() {
    const done = doneSet();
    const visible = visiblePieces(done);
    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    page = Math.min(page, pages - 1);
    $('cutPage').textContent = (page + 1) + ' / ' + pages;
    $('previousCuts').disabled = page === 0;
    $('nextCuts').disabled = page + 1 >= pages;
    for (const id of ['downloadInstallation', 'downloadCsv', 'downloadSvg']) $(id).disabled = !items.length;
    $('installationSummary').textContent = result.message ?? (project.name + ' · ' + items.length + ' elementów · zamontowano ' + done.size
      + ' · pozostałe docinki: ' + items.filter(piece => piece.cut && !done.has(piece.number)).length);
    const rows = document.createDocumentFragment();
    for (const piece of visible.slice(page * pageSize, (page + 1) * pageSize)) {
      const card = document.createElement('article');
      card.className = 'cut-card';
      const heading = document.createElement('h3');
      heading.textContent = '#' + piece.number + ' · rząd ' + piece.rowNumber + ' · ' + fmt(piece.length) + ' × ' + fmt(piece.width) + ' mm';
      const label = document.createElement('label');
      label.className = 'mount-check';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = done.has(piece.number);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) done.add(piece.number);
        else done.delete(piece.number);
        project.planning.progress = { key: signature, done: [...done] };
        notifyEdit();
        drawRows();
      });
      label.append(checkbox, ' Zamontowany');
      const locate = document.createElement('button');
      locate.type = 'button';
      locate.className = 'mount-locate';
      locate.textContent = 'Pokaż na rzucie';
      locate.addEventListener('click', () => focusPiece(piece));
      const { element, note } = drawingForCut(piece, grout);
      card.append(heading, label, element);
      if (note) {
        const description = document.createElement('p');
        description.textContent = note;
        card.append(description);
      }
      card.append(locate);
      rows.append(card);
    }
    if (!visible.length && !result.message) rows.append('Brak elementów w tym widoku.');
    $('installationRows').replaceChildren(rows);
    drawMap(done);
  }

  filter.addEventListener('change', () => { page = 0; drawRows(); });
  $('previousCuts').addEventListener('click', () => { page--; drawRows(); });
  $('nextCuts').addEventListener('click', () => { page++; drawRows(); });

  const container = $('installationPlan');
  const centre = () => [view.x + view.w / 2, view.y + view.h / 2];
  $('mapZoomIn').addEventListener('click', () => zoomAt(1.6, ...centre()));
  $('mapZoomOut').addEventListener('click', () => zoomAt(1 / 1.6, ...centre()));
  $('mapReset').addEventListener('click', () => { selected = undefined; setView({ ...base }); drawMap(doneSet()); });
  container.addEventListener('dblclick', () => setView({ ...base }));
  container.addEventListener('wheel', event => {
    if (!base) return;
    event.preventDefault();
    const point = planPoint(event);
    zoomAt(event.deltaY < 0 ? 1.25 : 1 / 1.25, point.x, point.y);
  }, { passive: false });
  let pan;
  container.addEventListener('pointerdown', event => {
    if (!view || view.w >= base.w || event.button !== 0) return;
    const plan = container.querySelector('svg');
    pan = { clientX: event.clientX, clientY: event.clientY, view: { ...view }, k: plan.getScreenCTM().a };
    container.setPointerCapture(event.pointerId);
    container.classList.add('is-panning');
  });
  container.addEventListener('pointermove', event => {
    if (!pan) return;
    setView({
      ...pan.view,
      x: pan.view.x - (event.clientX - pan.clientX) / pan.k,
      y: pan.view.y - (event.clientY - pan.clientY) / pan.k
    });
  });
  const endPan = () => { pan = undefined; container.classList.remove('is-panning'); };
  container.addEventListener('pointerup', endPan);
  container.addEventListener('pointercancel', endPan);

  $('downloadInstallation').addEventListener('click', async () => {
    const button = $('downloadInstallation');
    const error = $('installationError');
    const caption = button.textContent;
    error.hidden = true;
    button.disabled = true;
    button.textContent = 'Tworzenie PDF…';
    try {
      const done = doneSet();
      const { buildInstructionPdf } = await import('./pdf.js');
      const scope = $('pdfScope').value;
      const bytes = await buildInstructionPdf({
        project, items, visible: visiblePieces(done), done, start: startPoint, grout, mode: filter.value, scope
      });
      downloadFile(new Blob([bytes], { type: 'application/pdf' }), safeFileName(project.name) + (scope === 'plan' ? ' - rzut.pdf' : ' - instrukcja montażu.pdf'));
    } catch (problem) {
      console.error(problem);
      error.textContent = 'Nie udało się utworzyć PDF. Spróbuj ponownie.';
      error.hidden = false;
    } finally {
      button.textContent = caption;
      button.disabled = !items.length;
    }
  });

  $('downloadCsv').addEventListener('click', () => {
    downloadFile(new Blob([buildCsv(items, doneSet())], { type: 'text/csv;charset=utf-8' }), safeFileName(project.name) + ' - elementy.csv');
  });
  $('downloadSvg').addEventListener('click', () => {
    downloadFile(new Blob([buildSvg(project, items, doneSet())], { type: 'image/svg+xml' }), safeFileName(project.name) + ' - rzut.svg');
  });

  return () => {
    project = getProject();
    const variant = currentVariant(project);
    result = variantLayout(project, variant);
    const { minCut, minWidth, minJoint, ...placement } = variant.settings;
    signature = JSON.stringify([project.room, project.obstacles, projectJoints(project), variant.material, variant.start, variant.mountStart, placement]);
    grout = variant.settings.grout ?? 0;
    startPoint = variant.mountStart ?? variant.start ?? project.room[0];
    items = orderPieces(result, startPoint).map(piece => {
      const world = piece.polygon.map(ring => ring.map(point => worldPoint(point, result)));
      return { ...piece, world, worldBox: bounds(world[0]) };
    });
    page = 0;
    view = undefined;
    selected = undefined;
    $('installationError').hidden = true;
    drawRows();
    dialog.showModal();
  };
}
