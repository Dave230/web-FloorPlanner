import './style.css';
import { bounds, containsObstacle, floorGeometry, planLayout, projectOntoEdge, rectangle, validRing, wallClearances } from './geometry.js';
import { angles, deleteProject, groutSizes, newProject, readProjects, saveProject, templateGeometry, validateProject } from './project.js';
import { createPlanView, measured, rounded } from './view.js';
import { showIcons } from './icons.js';

const $ = selector => document.querySelector(selector);
const svg = $('#plan');
const view = createPlanView(svg);
const nameInput = $('#projectName');
const settingsInputs = [...document.querySelectorAll('[data-key]')];
const geometryDialog = $('#geometryDialog');
const projectsDialog = $('#projectsDialog');
const shapes = $('#shapeSelect');
const coordinates = $('#vertices');
const planMenu = $('#planMenu');
const planAction = $('#planAction');
const workspace = $('#workspace');
const main = workspace.parentElement;
const sidebar = $('#settingsSidebar');
const summary = $('#workspaceSummary');
const toggleWorkspace = $('#toggleWorkspace');
const toggleSidebar = $('#toggleSidebar');
const narrowWorkspace = window.matchMedia('(max-width: 760px)');
let project = newProject();
try {
  const [last] = readProjects();
  if (last) project = last;
} catch { /* The editor and file export still work if storage is unavailable. */ }

let dirty = false, mode = 'inspect', draft, drag, toastTimer;
let frame = 0, cachedFloor, shownRoom, shownObstacles, lockedPanel;
let geometryDraft, selectedObstacle, selectedWall, selectedSlope, shownSlopes, contextAction, skipPlanClick;
const isTiles = () => project.material === 'tiles';
const activeSettings = () => isTiles() ? project.tileSettings : project.settings;
const groutSelect = $('#grout');
groutSelect.replaceChildren(...groutSizes.map(size => new Option(measured(size) + ' mm', size)));
let optimization, worker, preview;

function optimizerInput() {
  return {
    room: project.room, obstacles: project.obstacles, priorities: project.wallPriorities,
    settings: { ...activeSettings(), grout: isTiles() ? activeSettings().grout : 0 }
  };
}

function optimizerStatus(message) {
  $('#optimizerStatus').textContent = message;
  $('#optimizerStatus').hidden = !message;
}

function clearOptimization(message = '') {
  worker?.terminate();
  worker = optimization = preview = undefined;
  $('#optimize').textContent = 'Znajdź lepszy układ';
  $('#optimizerResults').hidden = true;
  $('#optimizerActions').hidden = true;
  optimizerStatus(message);
}

function drawOptimizationResults(result) {
  const { base, best } = result;
  const labels = [
    project.wallPriorities.length ? 'Najlepsze przy ważnych ścianach' : 'Najmniej problematycznych elementów',
    'Najmniej materiału',
    'Kompromis'
  ];
  const rows = document.createDocumentFragment();
  function row(label, item, candidate = false) {
    const element = document.createElement(candidate ? 'button' : 'div');
    element.className = 'optimization-row';
    const title = document.createElement('strong');
    title.textContent = label;
    const detail = document.createElement('small');
    detail.textContent = item.needed + ' szt. · odpad ' + measured(item.waste) + '% · problemy: ' + item.issues
      + (project.wallPriorities.length ? ' (ważne ściany: ' + item.priorityIssues + ')' : '');
    element.append(title, detail);
    if (candidate) {
      element.type = 'button';
      element.setAttribute('aria-pressed', String(preview === item));
      element.addEventListener('click', () => {
        preview = item;
        drawOptimizationResults(result);
        const selected = $('#optimizerResults [aria-pressed="true"]');
        selected?.focus({ preventScroll: true });
        scheduleRender();
      });
    }
    rows.append(element);
  }
  row('Obecny układ', base);
  const unique = new Set([base]);
  best.forEach((item, i) => {
    if (!unique.has(item)) row(labels[i], item, true);
    unique.add(item);
  });
  $('#optimizerResults').replaceChildren(rows);
  $('#optimizerResults').hidden = false;
  $('#optimizerActions').hidden = !preview;
  optimizerStatus('Sprawdzono ' + result.samples + ' przesunięć. '
    + (preview ? 'Podgląd propozycji — projekt nie został zmieniony.'
      : unique.size === 1 ? 'Nie znaleziono lepszego przesunięcia.' : 'Wybierz propozycję, aby podejrzeć rzut.'));
}

$('#choosePriorities').addEventListener('click', () => {
  setMode(mode === 'priorities' ? 'inspect' : 'priorities');
  if (mode !== 'priorities') return;
  if (workspace.classList.contains('is-large') && narrowWorkspace.matches) showSidebar(false);
  svg.scrollIntoView({ block: 'nearest' });
});
$('#optimize').addEventListener('click', () => {
  if (worker) {
    clearOptimization('Wyszukiwanie przerwane.');
    return;
  }
  if (!currentProject()) return;
  clearOptimization();
  setMode('inspect');
  scheduleRender();
  const input = optimizerInput();
  optimization = { key: JSON.stringify(input) };
  optimizerStatus('Sprawdzam przesunięcia…');
  $('#optimize').textContent = 'Zatrzymaj wyszukiwanie';
  worker = new Worker(new URL('./optimizer-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (optimization.key !== JSON.stringify(optimizerInput())) {
      clearOptimization('Układ się zmienił. Uruchom optymalizację ponownie.');
      return;
    }
    worker.terminate();
    worker = undefined;
    $('#optimize').textContent = 'Znajdź lepszy układ';
    if (data.message) optimizerStatus(data.message);
    else {
      optimization.result = data;
      drawOptimizationResults(data);
    }
  };
  worker.onerror = () => clearOptimization('Nie udało się uruchomić optymalizacji.');
  worker.postMessage(input);
});
$('#cancelPreview').addEventListener('click', () => {
  preview = undefined;
  drawOptimizationResults(optimization.result);
  scheduleRender();
});
$('#applyPreview').addEventListener('click', () => {
  if (!preview || optimization.key !== JSON.stringify(optimizerInput())) return;
  updateOffset(preview.offsetX, preview.offsetY);
  clearOptimization('Zastosowano wybrane przesunięcie.');
});

function showSidebar(visible) {
  workspace.classList.toggle('sidebar-closed', !visible);
  toggleSidebar.setAttribute('aria-expanded', String(visible));
}

function expandWorkspace(expanded) {
  workspace.classList.toggle('is-large', expanded);
  document.body.classList.toggle('workspace-large', expanded);
  $('.topbar').inert = expanded;
  $('.intro').inert = expanded;
  toggleWorkspace.setAttribute('aria-pressed', String(expanded));
  toggleWorkspace.title = expanded ? 'Przywróć zwykły widok' : 'Powiększ obszar roboczy';
  toggleWorkspace.setAttribute('aria-label', toggleWorkspace.title);
  toggleWorkspace.querySelector('[data-icon="expand"]').hidden = expanded;
  toggleWorkspace.querySelector('[data-icon="collapse"]').hidden = !expanded;
  toggleSidebar.hidden = !expanded;
  (expanded ? sidebar : main).append(summary);
  showSidebar(!expanded || !narrowWorkspace.matches);
  closePlanMenu();
  toggleWorkspace.focus({ preventScroll: true });
}

toggleWorkspace.addEventListener('click', () => expandWorkspace(!workspace.classList.contains('is-large')));
toggleSidebar.addEventListener('click', () => showSidebar(workspace.classList.contains('sidebar-closed')));

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3200);
}

function panelInfo(target) {
  const piece = view.inspect(target);
  const dimensions = piece ? measured(piece.length) + ' × ' + measured(piece.width) + ' mm' : '';
  $('#panelInfo').textContent = piece
    ? 'Rząd ' + piece.row + ' · ' + (piece.cut ? 'Docinka ' : isTiles() ? 'Płytka ' : 'Panel ') + dimensions
      + (piece.reasons.length ? ' · ' + piece.reasons.join(', ') : '')
    : mode === 'pan' ? 'Przeciągnij rzut, aby przesunąć widok bez zmiany układu.'
      : mode === 'edit' ? 'Przeciągnij narożnik, ścianę lub przeszkodę. Kliknij skos, aby go edytować.'
        : mode === 'priorities' ? 'Kliknij ścianę na rzucie, aby włączyć lub wyłączyć priorytet.'
          : 'Wskaż ' + (isTiles() ? 'płytkę' : 'panel') + ', aby sprawdzić wymiary i numer rzędu.';
}

function showClearances(ring = project.obstacles[selectedObstacle], invalid = false) {
  $('#clearances').hidden = !ring;
  if (!ring) { view.clearObstacleMeasure(); return; }
  const measures = wallClearances(project.room, ring);
  const closest = measures.reduce((a, b) => a.distance <= b.distance ? a : b);
  const active = measures[selectedWall] ?? closest;
  view.drawObstaclePreview(selectedObstacle, ring, active, invalid);
  $('#clearanceTitle').textContent = invalid ? 'Przeszkoda wychodzi poza obrys' : 'Przeszkoda ' + (selectedObstacle + 1) + ' · odległości od ścian';
  const list = $('#clearanceList');
  if (list.childElementCount !== measures.length) {
    list.replaceChildren(...measures.map(({wall}) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => {
        selectedWall = selectedWall === wall ? undefined : wall;
        showClearances();
      });
      return button;
    }));
  }
  measures.forEach(({wall, distance}, i) => {
    const button = list.children[i];
    button.textContent = 'Ściana ' + (wall + 1) + ': ' + measured(distance) + ' mm';
    button.setAttribute('aria-pressed', String(wall === active.wall));
  });
}

function showSelectedSlope(ring = project.slopes[selectedSlope]) {
  $('#slopeEditor').hidden = !ring;
  view.selectSlope(ring);
  if (!ring) return;
  const { left, top, right, bottom } = bounds(ring);
  $('#slopeTitle').textContent = 'Skos ' + (selectedSlope + 1);
  $('#slopeWidth').value = right - left;
  $('#slopeDepth').value = bottom - top;
}

function selectSlope(index) {
  selectedSlope = index;
  if (index !== undefined) {
    selectedObstacle = selectedWall = undefined;
    showClearances();
  }
  showSelectedSlope();
}

function replaceSelectedSlope(ring) {
  if (!validRing(ring)) {
    showSelectedSlope();
    toast('Nie można zmienić skosu: sprawdź rozmiar i czy jego krawędzie się nie przecinają.');
    return;
  }
  const slopes = project.slopes.slice();
  slopes[selectedSlope] = ring;
  changeSlopes(slopes);
  showSelectedSlope();
}

function removeSlope(index) {
  if (selectedSlope === index) selectSlope(undefined);
  else if (selectedSlope > index) selectedSlope--;
  changeSlopes(project.slopes.filter((_, i) => i !== index));
  showSelectedSlope();
}

$('#deleteSlope').addEventListener('click', () => removeSlope(selectedSlope));
$('#slopeEditor').addEventListener('submit', event => {
  event.preventDefault();
  const ring = project.slopes[selectedSlope];
  if (!ring) return;
  const { left, top, right, bottom } = bounds(ring);
  const width = $('#slopeWidth').valueAsNumber, depth = $('#slopeDepth').valueAsNumber;
  replaceSelectedSlope(ring.map(([x, y]) => [
    left + Math.round((x - left) * width / (right - left)),
    top + Math.round((y - top) * depth / (bottom - top))
  ]));
});

function render() {
  frame = 0;
  const { room, obstacles } = project;
  if (optimization && optimization.key !== JSON.stringify(optimizerInput())) clearOptimization('Układ się zmienił. Uruchom optymalizację ponownie.');
  const settings = preview ? { ...activeSettings(), offsetX: preview.offsetX, offsetY: preview.offsetY } : activeSettings();
  const changedRoom = shownRoom !== room || shownObstacles !== obstacles;
  if (changedRoom || shownSlopes !== project.slopes) {
    view.drawRoom(project);
    shownRoom = room;
    shownObstacles = obstacles;
    shownSlopes = project.slopes;
  }
  const message = $('#layoutMessage');
  let layout, area;
  try {
    if (changedRoom || cachedFloor?.gap !== settings.gap) {
      cachedFloor = { ...floorGeometry(room, obstacles, settings.gap), gap: settings.gap };
    }
    area = cachedFloor.area;
    layout = planLayout(cachedFloor.surface, { ...settings, grout: isTiles() ? settings.grout : 0 }, room[0]);
    message.textContent = layout.message ?? '';
  } catch (error) {
    console.error(error);
    cachedFloor = undefined;
    layout = { pieces: [] };
    message.textContent = 'Nie udało się obliczyć układu dla tej geometrii. Sprawdź obrys i ustawienia.';
  }
  message.hidden = !message.textContent;
  view.drawPanels(layout, isTiles());
  view.drawPriorities(room, project.wallPriorities);
  $('#priorityCount').textContent = 'Ważne ściany: ' + project.wallPriorities.length;
  lockedPanel = undefined;
  panelInfo();
  view.drawEditing(mode, draft);
  showClearances();
  $('#area').textContent = area === undefined ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(area / 1e6) + ' m²';
  $('#needed').textContent = message.hidden ? rounded(layout.needed) + ' szt.' : '—';
  $('#waste').textContent = message.hidden ? measured(layout.waste) + '%' : '—';
  $('#warnings').textContent = message.hidden ? rounded(layout.warnings) : '—';
  $('#reuse').textContent = layout.reused ? 'Z odzysku: ' + layout.reused + ' · bez zapasu' : 'Szacunek bez zapasu';
}

function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(render);
}

function syncInputs() {
  nameInput.value = project.name;
  $('#snap').checked = project.snap;
  $('#template').value = project.template;
  $('#atticNote').hidden = project.template !== 'attic';
  $('#slopeLegend').hidden = !project.slopes.length;
  $('#roomInfo').textContent = project.room.length + ' narożników · przeszkody: ' + project.obstacles.length;
  const tiles = isTiles();
  const settings = activeSettings();
  const pattern = settings.pattern;
  const groutField = $('#groutField');
  const gap = $('#panelGapField');
  const tileGap = $('#tileGapField');
  if (tiles) tileGap.append(gap);
  else groutField.before(gap);
  tileGap.hidden = !tiles;
  groutField.hidden = !tiles;
  $('#stagger').replaceChildren(
    tiles ? new Option('Bez przesunięcia', 'aligned') : new Option('Z odpadu (ekonomiczny)', 'waste'),
    new Option('Cegiełka 1/2', 'half'),
    new Option('Schodkowy 1/3', 'third')
  );
  $('#materialHeading').textContent = tiles ? 'Płytki i układ' : 'Panele i układ';
  $('#materialLegend').textContent = tiles ? 'Płytka' : 'Panel';
  $('#materialSwatch').classList.toggle('tile-swatch', tiles);
  $('#neededTitle').textContent = tiles ? 'Płytki do kupienia' : 'Panele do kupienia';
  $('#warningsTitle').textContent = tiles ? 'Płytki z ostrzeżeniem' : 'Panele z ostrzeżeniem';
  $('#warningsDetail').textContent = tiles ? 'Za krótkie lub za wąskie docinki' : 'Wymiary lub mijanka';
  svg.classList.toggle('has-tiles', tiles);
  for (const [mode, label] of [['inspect', tiles ? 'Wskaż płytkę' : 'Wskaż panel'], ['move', tiles ? 'Przesuń układ płytek' : 'Przesuń układ paneli']]) {
    const tool = document.querySelector('.tool[data-mode="' + mode + '"]');
    tool.title = label;
    tool.setAttribute('aria-label', label);
  }
  document.querySelectorAll('[data-material]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.material === project.material));
  });
  const angleSelect = $('#angle');
  angleSelect.replaceChildren(...angles(pattern).map(angle => new Option(angle + '°', angle)));
  settingsInputs.forEach(input => { input.value = settings[input.dataset.key] ?? ''; });
  $('#staggerField').hidden = pattern === 'herringbone';
  $('#mirrorField').hidden = pattern !== 'herringbone';
  $('#mirror').checked = settings.mirror;
  document.querySelector('[data-key="minJoint"]').closest('label').hidden = tiles || pattern === 'herringbone';
  document.querySelectorAll('[data-pattern]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.pattern === pattern));
  });
}

function setMode(nextMode) {
  closePlanMenu();
  mode = nextMode;
  $('#choosePriorities').setAttribute('aria-pressed', String(mode === 'priorities'));
  if (mode !== 'draw') draft = undefined;
  svg.dataset.mode = mode;
  lockedPanel = undefined;
  selectedObstacle = selectedWall = undefined;
  showClearances();
  selectSlope(undefined);
  panelInfo();
  document.querySelectorAll('[data-mode].tool').forEach(button => {
    const active = button.dataset.mode === mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('#drawingTip').hidden = mode !== 'draw';
  view.drawEditing(mode, draft);
}

function changeGeometry(room, obstacles, template, fit = false) {
  if ((fit || room.length !== project.room.length) && JSON.stringify(room) !== JSON.stringify(project.room)) {
    project.wallPriorities = [];
  }
  Object.assign(project, { room, obstacles, template });
  dirty = true;
  syncInputs();
  if (fit) view.fit(room);
  scheduleRender();
}

function changeSlopes(slopes) {
  project.slopes = slopes;
  dirty = true;
  syncInputs();
  scheduleRender();
}

function updateOffset(x, y) {
  const settings = activeSettings();
  settings.offsetX = Math.max(-100000, Math.min(100000, Math.round(x)));
  settings.offsetY = Math.max(-100000, Math.min(100000, Math.round(y)));
  document.querySelector('[data-key="offsetX"]').value = settings.offsetX;
  document.querySelector('[data-key="offsetY"]').value = settings.offsetY;
  dirty = true;
  scheduleRender();
}

settingsInputs.forEach(input => {
  input.addEventListener('input', () => {
    if (!input.validity.valid) return;
    const key = input.dataset.key;
    const value = input.type === 'number' ? input.valueAsNumber : key === 'stagger' ? input.value : Number(input.value);
    activeSettings()[key] = value;
    dirty = true;
    scheduleRender();
  });
  input.addEventListener('change', () => {
    if (!input.validity.valid) input.reportValidity();
  });
});

document.querySelectorAll('[data-pattern]').forEach(button => button.addEventListener('click', () => {
  const pattern = button.dataset.pattern;
  const settings = activeSettings();
  if (pattern === settings.pattern) return;
  settings.pattern = pattern;
  if (!angles(pattern).includes(settings.angle)) settings.angle = angles(pattern)[0];
  dirty = true;
  syncInputs();
  scheduleRender();
}));

document.querySelectorAll('[data-material]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.material === project.material) return;
  project.material = button.dataset.material;
  dirty = true;
  syncInputs();
  scheduleRender();
}));

document.querySelectorAll('[data-mode].tool').forEach(button => {
  button.addEventListener('click', () => setMode(button.dataset.mode));
});

nameInput.addEventListener('input', () => {
  project.name = nameInput.value.trim();
  dirty = true;
});
$('#snap').addEventListener('change', event => { project.snap = event.target.checked; dirty = true; });
$('#template').addEventListener('change', event => {
  if (event.target.value === 'custom') {
    project.template = 'custom';
    dirty = true;
    return;
  }
  const next = templateGeometry(event.target.value);
  setMode('inspect');
  project.slopes = next.slopes;
  if (next.template === 'attic') {
    project.material = 'panels';
    Object.assign(project.settings, { pattern: 'herringbone', angle: 90, length: 630, width: 126, gap: 12, mirror: true, offsetX: 0, offsetY: 0 });
  }
  changeGeometry(next.room, next.obstacles, next.template, true);
});
$('#mirror').addEventListener('change', event => {
  activeSettings().mirror = event.target.checked;
  dirty = true;
  scheduleRender();
});
$('#resetOffset').addEventListener('click', () => updateOffset(0, 0));
$('#zoomOut').addEventListener('click', () => { view.zoom(1 / 1.25); view.drawEditing(mode, draft); });
$('#zoomIn').addEventListener('click', () => { view.zoom(1.25); view.drawEditing(mode, draft); });
$('#fit').addEventListener('click', () => { view.fit(project.room); view.drawEditing(mode, draft); });

function startDrawing(kind) {
  if (kind === 'obstacle' && project.obstacles.length >= 50) return toast('Projekt może mieć maksymalnie 50 przeszkód.');
  if (kind === 'slope' && project.slopes.length >= 50) return toast('Projekt może mieć maksymalnie 50 skosów.');
  draft = { kind, points: [] };
  $('#drawingText').textContent = kind === 'room' ? 'Klikaj narożniki nowego obrysu.'
    : kind === 'slope' ? 'Klikaj narożniki obszaru pod skosem.' : 'Klikaj narożniki przeszkody.';
  $('#finishShape').disabled = true;
  setMode('draw');
}

function finishDrawing() {
  if (!draft || !validRing(draft.points)) {
    toast('Obrys musi mieć co najmniej trzy różne narożniki, a jego boki nie mogą się przecinać.');
    return;
  }
  if (draft.kind === 'room') changeGeometry(draft.points, project.obstacles, 'custom', true);
  else if (draft.kind === 'obstacle') changeGeometry(project.room, [...project.obstacles, draft.points], 'custom');
  else {
    changeSlopes([...project.slopes, draft.points]);
    setMode('edit');
    selectSlope(project.slopes.length - 1);
    return;
  }
  setMode('inspect');
}

$('#drawRoom').addEventListener('click', () => startDrawing('room'));
$('#drawObstacle').addEventListener('click', () => startDrawing('obstacle'));
$('#drawSlope').addEventListener('click', () => startDrawing('slope'));
$('#finishShape').addEventListener('click', finishDrawing);
$('#cancelShape').addEventListener('click', () => setMode('inspect'));
document.addEventListener('keydown', event => {
  if (geometryDialog.open || projectsDialog.open) return;
  if (event.key === 'Escape') {
    if (!planMenu.hidden) closePlanMenu();
    else if (draft) setMode('inspect');
    else if (workspace.classList.contains('is-large')) expandWorkspace(false);
  }
  if (event.key === 'Enter' && event.target === document.body && draft?.points.length >= 3) finishDrawing();
});

function snapped(event, useGrid = project.snap) {
  const { x, y } = view.point(event);
  const step = useGrid ? 50 : 1;
  return [x, y].map(value => Math.round(value / step) * step);
}

function nearestWall([x, y]) {
  let nearest, limit = 12 * view.unit;
  project.room.forEach((start, index) => {
    const end = project.room[(index + 1) % project.room.length];
    const point = projectOntoEdge([x, y], start, end);
    const distance = Math.hypot(point[0] - x, point[1] - y);
    if (distance < limit) {
      nearest = { index, start, end, point };
      limit = distance;
    }
  });
  return nearest;
}

function closePlanMenu() {
  planMenu.hidden = true;
  contextAction = undefined;
}

function openPlanMenu(event, label, action) {
  event.preventDefault();
  contextAction = action;
  planAction.textContent = label;
  planMenu.hidden = false;
  const box = planMenu.parentElement.getBoundingClientRect();
  planMenu.style.left = Math.max(4, Math.min(event.clientX - box.left, box.width - planMenu.offsetWidth - 4)) + 'px';
  planMenu.style.top = Math.max(4, Math.min(event.clientY - box.top, box.height - planMenu.offsetHeight - 4)) + 'px';
  planAction.focus();
}

function offerCorner(event, wall) {
  openPlanMenu(event, 'Dodaj narożnik', () => {
    if (project.room.length >= 150) return toast('Obrys może mieć maksymalnie 150 narożników.');
    const candidate = project.snap ? projectOntoEdge(snapped(event), wall.start, wall.end) : wall.point;
    const point = candidate.map(Math.round);
    const room = project.room.slice();
    room.splice(wall.index + 1, 0, point);
    if (!validRing(room)) return toast('Wybierz miejsce na ścianie z dala od istniejącego narożnika.');
    setMode('edit');
    changeGeometry(room, project.obstacles, 'custom');
  });
}

planAction.addEventListener('click', () => {
  const action = contextAction;
  closePlanMenu();
  action?.();
});
document.addEventListener('pointerdown', event => { if (!planMenu.contains(event.target)) closePlanMenu(); });

function slopeAt(x, y) {
  const point = new DOMPoint(x, y);
  if (!svg.querySelector('.subfloor').isPointInFill(point)) return;
  const slope = [...svg.querySelectorAll('[data-slope]')].reverse().find(path => path.isPointInFill(point));
  return slope ? Number(slope.dataset.slope) : undefined;
}

svg.addEventListener('contextmenu', event => {
  if (draft || drag) return;
  const obstacle = event.target.closest('[data-obstacle]');
  if (obstacle) {
    openPlanMenu(event, 'Przesuń przeszkodę', () => {
      setMode('edit');
      selectedObstacle = Number(obstacle.dataset.obstacle);
      showClearances();
    });
    return;
  }
  const { x, y } = view.point(event);
  const wall = nearestWall([x, y]);
  if (wall) { offerCorner(event, wall); return; }
  const slope = slopeAt(x, y);
  if (slope !== undefined) openPlanMenu(event, 'Usuń skos', () => removeSlope(slope));
});

svg.addEventListener('pointerdown', event => {
  skipPlanClick = false;
  if (event.button !== 0 && event.button !== 1) return;
  const pan = mode === 'pan' || event.button === 1 || event.shiftKey;
  const vertex = mode === 'edit' ? event.target.closest('.vertex') : null;
  const obstacle = mode === 'edit' ? event.target.closest('[data-obstacle]') : null;
  const slopeHandle = mode === 'edit' ? event.target.closest('[data-slope-vertex]') : null;
  if (!pan && !['edit', 'move'].includes(mode)) return;
  const point = view.point(event);
  const wall = mode === 'edit' && !vertex && !obstacle && !slopeHandle && !pan ? nearestWall([point.x, point.y]) : null;
  if (!pan && mode !== 'move' && !vertex && !obstacle && !slopeHandle && !wall) return;
  event.preventDefault();
  if (obstacle && !pan) {
    selectSlope(undefined);
    selectedObstacle = Number(obstacle.dataset.obstacle);
    selectedWall = undefined;
    showClearances();
  }
  drag = {
    kind: pan ? 'pan' : slopeHandle ? 'slope' : vertex ? 'vertex' : obstacle ? 'obstacle' : wall ? 'wall' : 'layout',
    clientX: event.clientX, clientY: event.clientY,
    point, offsetX: activeSettings().offsetX, offsetY: activeSettings().offsetY,
    vertex: slopeHandle ? Number(slopeHandle.dataset.slopeVertex) : vertex ? Number(vertex.dataset.vertex) : null,
    shape: vertex ? Number(vertex.dataset.shape) : null,
    wall
  };
  svg.setPointerCapture(event.pointerId);
  svg.classList.add('dragging');
});

svg.addEventListener('pointermove', event => {
  if (drag?.kind === 'pan') {
    view.pan(event.clientX - drag.clientX, event.clientY - drag.clientY);
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;
    view.drawEditing(mode, draft);
  } else if (drag?.kind === 'layout') {
    const point = view.point(event);
    updateOffset(drag.offsetX + point.x - drag.point.x, drag.offsetY + point.y - drag.point.y);
  } else if (drag?.kind === 'slope') {
    drag.preview = project.slopes[selectedSlope].slice();
    drag.preview[drag.vertex] = snapped(event);
    showSelectedSlope(drag.preview);
  } else if (drag?.kind === 'obstacle') {
    const point = view.point(event);
    const step = project.snap ? 50 : 1;
    const dx = Math.round((point.x - drag.point.x) / step) * step;
    const dy = Math.round((point.y - drag.point.y) / step) * step;
    drag.preview = project.obstacles[selectedObstacle].map(([x, y]) => [x + dx, y + dy]);
    drag.valid = validRing(drag.preview) && containsObstacle(project.room, drag.preview);
    showClearances(drag.preview, !drag.valid);
    const shapes = [project.room, ...project.obstacles];
    shapes[selectedObstacle + 1] = drag.preview;
    view.drawEditing(mode, draft, null, shapes);
  } else if (drag?.kind === 'wall' || drag?.kind === 'vertex') {
    if (!drag.preview && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return;
    drag.preview = structuredClone([project.room, ...project.obstacles]);
    if (drag.wall) {
      const { index, start, end } = drag.wall;
      const dx = end[0] - start[0], dy = end[1] - start[1];
      const length = Math.hypot(dx, dy), nx = -dy / length, ny = dx / length;
      const point = view.point(event), step = project.snap ? 50 : 1;
      const shift = Math.round(((point.x - drag.point.x) * nx + (point.y - drag.point.y) * ny) / step) * step;
      for (const i of [index, (index + 1) % project.room.length]) {
        const [x, y] = project.room[i];
        drag.preview[0][i] = [x + Math.round(shift * nx), y + Math.round(shift * ny)];
      }
    } else {
      drag.preview[drag.shape][drag.vertex] = snapped(event);
    }
    view.drawEditing(mode, draft, null, drag.preview, drag.shape === 0 ? drag.vertex : null, drag.wall?.index);
  } else if (draft) {
    view.drawEditing(mode, draft, snapped(event));
  } else if (mode === 'inspect' && !lockedPanel) panelInfo(event.target);
});

function endDrag(commit) {
  if (!drag) return;
  if (drag.kind === 'slope' && drag.preview) {
    if (commit) replaceSelectedSlope(drag.preview);
    else showSelectedSlope();
  } else if (drag.kind === 'obstacle' && drag.preview) {
    if (commit && drag.valid) {
      const obstacles = project.obstacles.slice();
      obstacles[selectedObstacle] = drag.preview;
      changeGeometry(project.room, obstacles, 'custom');
      showClearances(drag.preview);
    } else {
      if (commit) toast('Przeszkoda musi zmieścić się w obrysie pomieszczenia.');
      showClearances();
    }
  } else if (['wall', 'vertex'].includes(drag.kind) && commit && drag.preview) {
    if (drag.preview.every(validRing)) changeGeometry(drag.preview[0], drag.preview.slice(1), 'custom');
    else toast('Nie można zmienić obrysu: boki się przecinają lub punkt się powtarza.');
  }
  skipPlanClick = drag.kind !== 'wall' || Boolean(drag.preview);
  drag = undefined;
  svg.classList.remove('dragging');
  view.drawEditing(mode, draft);
}

svg.addEventListener('pointerup', () => endDrag(true));
svg.addEventListener('pointercancel', () => endDrag(false));
svg.addEventListener('lostpointercapture', () => endDrag(false));
svg.addEventListener('pointerleave', () => {
  if (!drag && !lockedPanel) panelInfo();
  if (draft) view.drawEditing(mode, draft);
});
svg.addEventListener('click', event => {
  if (skipPlanClick || event.shiftKey || event.button !== 0) return;
  if (draft) {
    const point = snapped(event);
    const first = draft.points[0];
    if (draft.points.length >= 3 && Math.hypot(first[0] - point[0], first[1] - point[1]) < 10 * view.unit) {
      finishDrawing();
    } else if (draft.points.length < 150 && !draft.points.some(([x, y]) => x === point[0] && y === point[1])) {
      draft.points.push(point);
      $('#finishShape').disabled = draft.points.length < 3;
      view.drawEditing(mode, draft);
    }
  } else if (mode === 'priorities') {
    const { x, y } = view.point(event);
    const wall = nearestWall([x, y]);
    if (wall) {
      const { wallPriorities } = project;
      project.wallPriorities = wallPriorities.includes(wall.index)
        ? wallPriorities.filter(i => i !== wall.index)
        : [...wallPriorities, wall.index];
      dirty = true;
      scheduleRender();
    }
  } else if (mode === 'edit') {
    const { x, y } = view.point(event);
    const wall = nearestWall([x, y]);
    if (wall) offerCorner(event, wall);
    else selectSlope(slopeAt(x, y));
  } else if (mode === 'inspect') {
    const board = event.target.closest('[data-piece]');
    lockedPanel = board === lockedPanel ? null : board;
    panelInfo(lockedPanel);
  }
});

function shapeOptions(selected = 0) {
  shapes.replaceChildren(...geometryDraft.map((_, i) => new Option(i ? 'Przeszkoda ' + i : 'Obrys pomieszczenia', i)));
  shapes.value = selected;
  showVertices();
}

function showVertices() {
  const index = Number(shapes.value);
  coordinates.replaceChildren(...geometryDraft[index].map(([x, y], i) => {
    const row = document.createElement('div');
    const number = document.createElement('span');
    number.textContent = i + 1 + '.';
    row.append(number);
    for (const [axis, value] of [['X', x], ['Y', y]]) {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = -100000;
      input.max = 100000;
      input.step = 1;
      input.required = true;
      input.value = value ?? '';
      input.setAttribute('aria-label', axis + ' wierzchołka ' + (i + 1));
      input.addEventListener('input', () => { geometryDraft[index][i][axis === 'X' ? 0 : 1] = input.valueAsNumber; });
      row.append(input);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'close';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Usuń wierzchołek ' + (i + 1));
    remove.disabled = geometryDraft[index].length <= 3;
    remove.addEventListener('click', () => { geometryDraft[index].splice(i, 1); showVertices(); });
    row.append(remove);
    return row;
  }));
  $('#removeObstacle').disabled = index === 0;
}

$('#geometry').addEventListener('click', () => {
  geometryDraft = structuredClone([project.room, ...project.obstacles]);
  $('#geometryError').textContent = '';
  shapeOptions();
  geometryDialog.showModal();
});
shapes.addEventListener('change', showVertices);
$('#addVertex').addEventListener('click', () => {
  const points = geometryDraft[Number(shapes.value)];
  if (points.length >= 150) return;
  points.push([null, null]);
  showVertices();
  coordinates.lastElementChild.querySelector('input').focus();
});
$('#removeObstacle').addEventListener('click', () => {
  const index = Number(shapes.value);
  if (!index) return;
  geometryDraft.splice(index, 1);
  shapeOptions(Math.min(index, geometryDraft.length - 1));
});

$('#rectangleForm').addEventListener('submit', event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const ring = rectangle(...['x', 'y', 'w', 'h'].map(key => Number(form.get(key))));
  const error = $('#geometryError');
  if (!validRing(ring)) {
    error.textContent = 'Współrzędne narożników muszą mieścić się w zakresie ±100 000 mm.';
    return;
  }
  let index = Number(shapes.value);
  if (event.submitter?.value === 'add') {
    if (geometryDraft.length >= 51) { error.textContent = 'Maksymalnie 50 przeszkód.'; return; }
    index = geometryDraft.length;
  }
  geometryDraft[index] = ring;
  error.textContent = '';
  shapeOptions(index);
});

$('#applyGeometry').addEventListener('click', () => {
  const failed = geometryDraft.findIndex(ring => !validRing(ring));
  if (failed >= 0) {
    shapeOptions(failed);
    $('#geometryError').textContent = 'Sprawdź współrzędne: użyj różnych punktów w zakresie ±100 000 mm i unikaj przecinania boków.';
    return;
  }
  setMode('inspect');
  changeGeometry(geometryDraft[0], geometryDraft.slice(1), 'custom', true);
  geometryDialog.close();
});

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

function currentProject() {
  for (const input of settingsInputs) {
    if (!input.validity.valid) {
      const details = input.closest('details');
      if (details) details.open = true;
      input.reportValidity();
      return null;
    }
  }
  return validateProject(project);
}

$('#save').addEventListener('click', () => {
  const current = currentProject();
  if (!current) return;
  try {
    saveProject(current);
    project.name = current.name;
    nameInput.value = current.name;
    dirty = false;
    toast('Projekt zapisany w tej przeglądarce.');
  } catch {
    toast('Nie udało się zapisać lokalnie. Użyj Eksportuj, aby zachować plik.');
  }
});

$('#export').addEventListener('click', () => {
  const current = currentProject();
  if (!current) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = (current.name.replace(/[^\p{L}\p{N} _-]/gu, '_') || 'projekt') + '.panele.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Wyeksportowano projekt do pliku JSON.');
});

function loadProject(next, unsaved = false) {
  if (dirty && !window.confirm('Bieżący projekt ma niezapisane zmiany. Przejść do innego projektu?')) return false;
  clearOptimization();
  project = next;
  dirty = unsaved;
  syncInputs();
  setMode('inspect');
  view.fit(project.room);
  render();
  projectsDialog.close();
  return true;
}

function renderProjectList() {
  const list = $('#projectList');
  const error = $('#projectError');
  list.replaceChildren();
  error.textContent = '';
  try {
    const records = readProjects();
    if (!records.length) list.textContent = 'Nie ma jeszcze zapisanych projektów.';
    for (const record of records) {
      const row = document.createElement('div');
      row.className = 'saved-project';
      const text = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = record.name;
      const time = document.createElement('small');
      time.textContent = record.saved ? new Date(record.saved).toLocaleString('pl-PL') : '';
      text.append(title, time);
      const open = document.createElement('button');
      open.textContent = 'Otwórz';
      open.addEventListener('click', () => loadProject(record));
      const remove = document.createElement('button');
      remove.textContent = 'Usuń';
      remove.addEventListener('click', () => {
        if (!window.confirm('Usunąć zapis projektu „' + record.name + '”?')) return;
        try { deleteProject(record.id); renderProjectList(); }
        catch { error.textContent = 'Nie udało się usunąć projektu.'; }
      });
      row.append(text, open, remove);
      list.append(row);
    }
  } catch {
    error.textContent = 'Nie można odczytać zapisu lokalnego. Nadal możesz importować pliki JSON.';
  }
}

$('#openProjects').addEventListener('click', () => {
  renderProjectList();
  projectsDialog.showModal();
});
$('#newProject').addEventListener('click', () => loadProject(newProject()));
$('#import').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('Plik projektu jest za duży.');
    const next = validateProject(JSON.parse(await file.text()));
    next.id = crypto.randomUUID();
    if (loadProject(next, true)) toast('Projekt wczytany. Zapisz go, aby zachować go w tej przeglądarce.');
  } catch {
    $('#projectError').textContent = 'Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera paneli.';
  }
});

showIcons();
syncInputs();
view.fit(project.room);
render();
setMode('inspect');
