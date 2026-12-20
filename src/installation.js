import { bounds } from './geometry.js';
import { currentVariant, projectJoints, variantLayout } from './planning.js';
import { measured } from './view.js';

const svgNS = 'http://www.w3.org/2000/svg';
const pageSize = 12;

function svg(tag, attributes = {}) {
  const element = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function pathFor(rings) {
  return rings.map(ring => 'M' + ring.map(point => point.join(',')).join('L') + 'Z').join('');
}

function center(ring) {
  const box = bounds(ring);
  return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
}

export function worldPoint([x, y], layout) {
  const angle = layout.rotation * Math.PI / 180;
  const sx = x * Math.cos(angle) - y * Math.sin(angle), sy = x * Math.sin(angle) + y * Math.cos(angle);
  return [layout.mirrorX == null ? sx : 2 * layout.mirrorX - sx, sy];
}

function ordered(layout, start) {
  const groups = new Map();
  for (const piece of layout.pieces) {
    const [x, y] = worldPoint(center(piece.polygon[0]), layout);
    const row = groups.get(piece.row) ?? [];
    row.push({ ...piece, distance: Math.hypot(x - start[0], y - start[1]) });
    groups.set(piece.row, row);
  }
  const rows = [...groups.values()].map(row => row.sort((a, b) => a.distance - b.distance));
  rows.sort((a, b) => a[0].distance - b[0].distance);
  return rows.flat().map((piece, i) => ({ ...piece, number: i + 1 }));
}

function drawingForCut(piece) {
  const outline = piece.polygon.map(ring => ring.map(([x, y]) =>
    piece.tile.vertical ? [y - piece.tile.y, -(x - piece.tile.x)] : [x - piece.tile.x, y - piece.tile.y]));
  const {left, top, right, bottom} = bounds(outline[0]);
  const margin = Math.max(right - left, bottom - top) * .22;
  const figure = svg('svg', { viewBox: [left - margin, top - margin, right - left + 2 * margin, bottom - top + 2 * margin].join(' '), role: 'img', 'aria-label': 'Kontur docinki' });
  figure.append(svg('path', { d: pathFor(outline), 'fill-rule': 'evenodd', class: 'cut-outline' }));
  const edges = [];
  outline.forEach((source, ringIndex) => {
    const ring = source.slice(0, -1);
    ring.forEach(([x, y], i) => {
      const [x2, y2] = ring[(i + 1) % ring.length];
      const length = Math.hypot(x2 - x, y2 - y);
      if (length < .01) return;
      const letter = ringIndex ? ringIndex + '.' + (i + 1) : String(i + 1);
      const label = svg('text', { x: (x + x2) / 2, y: (y + y2) / 2, 'font-size': margin * .32, class: 'cut-number' });
      label.textContent = letter;
      figure.append(label);
      let angle = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI;
      angle = ((angle + 90) % 180 + 180) % 180 - 90;
      edges.push(letter + ': ' + measured(length) + ' mm / ' + measured(angle) + '°');
    });
  });
  return { figure, edges };
}

export function createInstallation(getProject, notifyEdit) {
  const $ = id => document.getElementById(id);
  const dialog = $('installationDialog');
  const filter = $('installationFilter');
  let items = [], page = 0, signature, result, project;

  function drawMap(done) {
    const { left, top, right, bottom } = bounds(project.room);
    const w = right - left, h = bottom - top, m = Math.max(w, h) * .04;
    const plan = svg('svg', { viewBox: [left - m, top - m, w + m * 2, h + m * 2].join(' '), role: 'img', 'aria-label': 'Rzut z numerami elementów' });
    plan.append(svg('path', { d: pathFor([project.room]), class: 'cut-outline' }));
    for (const piece of items) {
      const world = piece.polygon.map(ring => ring.map(point => worldPoint(point, result)));
      const outline = svg('path', { d: pathFor(world), 'fill-rule': 'evenodd', class: done.has(piece.number) ? 'mount-piece mount-done' : 'mount-piece' });
      const [x, y] = worldPoint(center(piece.polygon[0]), result);
      const label = svg('text', { x, y, 'font-size': Math.min(Math.max(w, h) / 70, Math.max(14, piece.width * .42)), class: 'mount-number' });
      label.textContent = piece.number;
      plan.append(outline, label);
    }
    $('installationPlan').replaceChildren(plan);
  }

  function drawRows(printing = false) {
    const saved = project.planning.progress;
    const done = new Set(saved.key === signature ? saved.done : []);
    const visible = filter.value === 'all' ? items : items.filter(piece => !done.has(piece.number) && (filter.value === 'remaining' || piece.cut));
    const pages = Math.max(1, Math.ceil(visible.length / pageSize));
    page = Math.min(page, pages - 1);
    $('cutPage').textContent = (page + 1) + ' / ' + pages;
    $('previousCuts').disabled = page === 0;
    $('nextCuts').disabled = page + 1 >= pages;
    $('installationSummary').textContent = result.message ?? (project.name + ' · ' + items.length + ' elementów · zamontowano ' + done.size
      + ' · pozostałe docinki: ' + items.filter(piece => piece.cut && !done.has(piece.number)).length);
    const rows = document.createDocumentFragment();
    for (const piece of printing ? visible : visible.slice(page * pageSize, (page + 1) * pageSize)) {
      const card = document.createElement('article');
      card.className = 'cut-card';
      const heading = document.createElement('h3');
      heading.textContent = '#' + piece.number + ' · rząd ' + piece.row + ' · ' + measured(piece.length) + ' × ' + measured(piece.width) + ' mm';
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
      card.append(heading, label);
      if (piece.cut) {
        const { figure, edges } = drawingForCut(piece);
        const lengths = document.createElement('p');
        lengths.textContent = 'Krawędzie — długość / kąt względem osi elementu: ' + edges.join(' · ');
        card.append(figure, lengths);
      }
      rows.append(card);
    }
    if (!visible.length && !result.message) rows.append('Brak elementów w tym widoku.');
    $('installationRows').replaceChildren(rows);
    drawMap(done);
  }

  filter.addEventListener('change', () => { page = 0; drawRows(); });
  $('previousCuts').addEventListener('click', () => { page--; drawRows(); });
  $('nextCuts').addEventListener('click', () => { page++; drawRows(); });
  $('printInstallation').addEventListener('click', () => {
    drawRows(true);
    document.body.classList.add('printing-installation');
    window.print();
  });
  window.addEventListener('afterprint', () => {
    if (!document.body.classList.contains('printing-installation')) return;
    document.body.classList.remove('printing-installation');
    if (dialog.open) drawRows();
  });
  return () => {
    project = getProject();
    const variant = currentVariant(project);
    result = variantLayout(project, variant);
    const { minCut, minWidth, minJoint, ...placement } = variant.settings;
    signature = JSON.stringify([project.room, project.obstacles, projectJoints(project), variant.material, variant.start, placement]);
    items = ordered(result, variant.start ?? project.room[0]);
    page = 0;
    drawRows();
    dialog.showModal();
  };
}
