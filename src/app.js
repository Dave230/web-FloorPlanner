import './style.css';
import { bounds, containsObstacle, floorGeometry, planLayout, projectOntoEdge, maxObstacles, rectangle, roomFits, validRing, wallClearances } from './geometry.js';
import { angles, cleanName, groutSizes, newProject, patternLabels, recommendedReserve, reserveAdvice, reserveRange, templateGeometry, validateProject } from './project.js';
import { formatMoney, formatNumber, materialCost, rolls, normalizeCosts, shoppingList, shoppingTotal, skirtingBoards, underlayCost } from './costs.js';
import { getProject, getSetting, importLibrary, lastProject, listProjects, onLibraryChange, removeFromLibrary, saveToLibrary, setActive, setSetting } from './library.js';
import { createPlanView, measured, rounded } from './view.js';
import { showIcons } from './icons.js';
import { createCollapsibleCards } from './cards.js';
import { alignTopbarWithSidebar } from './topbar-align.js';
import { currentVariant, furniture, objectLabels, projectJoints, roomNote, validPoint, variantLayout } from './planning.js';
import { createInstallation } from './installation.js';
import { createShareLink, hasShareLink, isViewLink, readShareLink } from './share.js';
import { createGuide } from './guide.js';
import { createTooltips } from './tooltip.js';
import { center, worldPoint } from './mounting.js';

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
const mainColumn = $('#mainColumn');
const sidebar = $('#settingsSidebar');
const summary = $('#workspaceSummary');
const toggleWorkspace = $('#toggleWorkspace');
const toggleSidebar = $('#toggleSidebar');
const narrowWorkspace = window.matchMedia('(max-width: 760px)');
let project = newProject();

let dirty = false, mode = 'inspect', draft, drag, toastTimer;
let saveQueue = Promise.resolve(), savedRevision = 0;
// The library revision of the open project that this tab loaded or last saved; null for a project not stored yet.
// A save with a known revision is refused when another tab stored a newer one (see library.js saveToLibrary).
let knownRevision = null;
let frame = 0, cachedFloor, shownRoom, shownObstacles, lockedPanel, lastLayout;
let geometryDraft, selectedObstacle, selectedWall, selectedSlope, shownSlopes, contextAction, skipPlanClick;
const isTiles = () => project.material === 'tiles';
const activeSettings = () => isTiles() ? project.tileSettings : project.settings;
const groutSelect = $('#grout');
groutSelect.replaceChildren(...groutSizes.map(size => new Option(measured(size) + ' mm', size)));
let optimization, worker, preview;
let planTool, editedMark;
let measure = []; // points of the ruler tool; they are never saved in the project
const history = { previous: [], next: [], current: JSON.stringify(project), group: undefined };

// The name field is as wide as its text, so the save state sits right after the name.
const fitName = () => { nameInput.style.width = 'calc(' + Math.min(40, Math.max(4, nameInput.value.length + 1)) + 'ch + 12px)'; };

function historyButtons() {
  $('#undo').disabled = !history.previous.length;
  $('#redo').disabled = !history.next.length;
}

function recordEdit(group) {
  const next = JSON.stringify(project);
  if (next !== history.current) leavePreview();
  if (next === history.current) return;
  if (!group || history.group !== group) {
    history.previous.push(history.current);
    if (history.previous.length > 60) history.previous.shift();
  }
  history.current = next;
  history.group = group;
  history.next = [];
  dirty = true; showSaveState();
  hideWelcome();
  historyButtons();
  if (!group) queueSave();
}

function queueSave() {
  const snapshot = structuredClone(project);
  const revision = ++savedRevision;
  const saved = saveQueue.then(() => saveToLibrary(snapshot, { expected: project.id === snapshot.id ? knownRevision ?? undefined : undefined }));
  saveQueue = saved.then(stored => {
    if (project.id === snapshot.id) knownRevision = stored;
    if (revision === savedRevision && project.id === snapshot.id && JSON.stringify(project) === JSON.stringify(snapshot)) {
      dirty = false;
      showSaveState();
    }
  }).catch(error => {
    if (project.id !== snapshot.id) return;
    if (error?.name === 'ConflictError') resolveConflict();
    else if (revision === savedRevision) toast('Autozapis niedostępny. Wyeksportuj projekt do pliku JSON.');
  });
  return saved;
}

// Another tab saved the open project. Without unsaved changes here the newer version is loaded quietly; with them
// the user chooses: load the newer version (this tab's changes are dropped) or keep this tab's work as a copy.
let resolving = false;
async function resolveConflict() {
  if (resolving) return;
  resolving = true;
  try {
    const id = project.id;
    if (window.confirm('Ten projekt zmieniono w innej karcie. OK: wczytaj nowszą wersję (Twoje niezapisane zmiany przepadną). '
      + 'Anuluj: zapisz Twoje zmiany jako osobną kopię.')) {
      await reloadFromLibrary(id);
    } else {
      openProject({ ...project, id: crypto.randomUUID(), name: project.name.slice(0, 58) + ' (kopia z innej karty)' }, true);
      toast('Twoje zmiany zapisano jako osobną kopię. Nowsza wersja z innej karty jest w Projektach.');
    }
  } finally {
    resolving = false;
  }
}

async function reloadFromLibrary(id) {
  const record = await getProject(id).catch(() => null);
  if (!record || project.id !== id) { knownRevision = null; return; }
  openProject(record);
  toast('Projekt zmieniono w innej karcie. Wczytano nowszą wersję.');
}

onLibraryChange(async message => {
  if (viewing || message?.id !== project.id || message.revision === knownRevision) return;
  await saveQueue;
  if (resolving || message.id !== project.id || message.revision === knownRevision) return;
  if (dirty) resolveConflict();
  else reloadFromLibrary(message.id);
});

// Shows whether the open project is stored in this browser's library. Autosave runs after every edit, so the
// "unsaved" state normally lasts a moment; it stays when saving fails.
function showSaveState() {
  $('.project-line').classList.toggle('is-unsaved', dirty && !viewing);
  $('.project-line').classList.toggle('is-preview', viewing);
  $('#saveState').textContent = viewing ? 'podgląd' : dirty ? 'niezapisano' : 'zapisano';
}

// Preview: a shared project opened for looking. Full screen, no side panel, the plan can only be moved around; the first
// edit (or "Edytuj kopię") leaves the preview and the project becomes the recipient's own copy.
let viewing = false;
function enterPreview() {
  viewing = true;
  document.body.classList.add('is-preview');
  $('#previewBar').hidden = false;
  expandWorkspace(true);
  showSidebar(false);
  setMode('pan');
  showSaveState();
}
function leavePreview() {
  if (!viewing) return;
  viewing = false;
  document.body.classList.remove('is-preview');
  $('#previewBar').hidden = true;
  showSaveState();
}
$('#previewInstruction').addEventListener('click', () => $('#openInstallation').click());
$('#previewEdit').addEventListener('click', () => {
  leavePreview();
  expandWorkspace(false);
  setMode('inspect');
  dirty = true;
  showSaveState();
  queueSave();
  toast('Projekt zapisany jako Twoja kopia. Możesz go edytować.');
});

function moveHistory(redo = false) {
  const from = redo ? history.next : history.previous;
  const to = redo ? history.previous : history.next;
  if (!from.length) return;
  to.push(history.current);
  history.current = from.pop();
  history.group = undefined;
  project = JSON.parse(history.current);
  dirty = true; showSaveState();
  queueSave();
  clearOptimization();
  setMode('inspect');
  syncInputs();
  historyButtons();
  scheduleRender();
}

$('#undo').addEventListener('click', () => moveHistory());
$('#redo').addEventListener('click', () => moveHistory(true));
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  // In a text or number field Ctrl+Z undoes the typing there, as everywhere else; the project history is for the
  // plan (F-73). The field's own edit is one history step anyway once the field is left.
  const field = event.target.closest?.('input, textarea, select, [contenteditable="true"]');
  if (field && !field.readOnly && !field.disabled && field.type !== 'checkbox' && field.type !== 'radio' && field.type !== 'range') return;
  event.preventDefault();
  moveHistory(key === 'y' || event.shiftKey);
});

$('#openInstallation').addEventListener('click', createInstallation(() => project, recordEdit));

function optimizerInput() {
  return {
    room: project.room, obstacles: project.obstacles, priorities: project.wallPriorities,
    joints: projectJoints(project), start: project.planning.start, symmetry: project.planning.symmetry,
    zones: project.planning.marks.filter(mark => mark.type === 'zone').map(mark => mark.points),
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
    'Kompromis',
    'Najbardziej symetryczne docinki'
  ];
  const rows = document.createDocumentFragment();
  function row(label, item, candidate = false) {
    const element = document.createElement(candidate ? 'button' : 'div');
    element.className = 'optimization-row';
    const title = document.createElement('strong');
    title.textContent = label;
    const detail = document.createElement('small');
    detail.textContent = item.needed + ' szt. · odpad ' + measured(item.waste) + '% · problemy: ' + item.issues
      + (project.wallPriorities.length || project.planning.marks.some(mark => mark.type === 'zone') ? ' (priorytety: ' + item.priorityIssues + ')' : '')
      + (item.symmetry == null ? '' : ' · różnica skrajnych docinek: ' + measured(item.symmetry) + ' mm');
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
$('#chooseSymmetry').addEventListener('click', () => {
  setMode(mode === 'symmetry' ? 'inspect' : 'symmetry');
  if (mode === 'symmetry') svg.scrollIntoView({ block: 'nearest' });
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

// The warnings card highlights the panels with a warning on the plan and dims the rest.
function setWarningFocus(on) {
  svg.classList.toggle('show-warnings', on);
  $('#showWarnings').setAttribute('aria-pressed', String(on));
  $('#warningsAction').textContent = on ? 'Kliknij, aby wyłączyć podświetlenie' : 'Kliknij, aby podświetlić na rzucie';
}
$('#showWarnings').addEventListener('click', () => setWarningFocus(!svg.classList.contains('show-warnings')));

function showSidebar(visible) {
  workspace.classList.toggle('sidebar-closed', !visible);
  toggleSidebar.setAttribute('aria-expanded', String(visible));
  const label = visible ? 'Ukryj panel z ustawieniami' : 'Pokaż panel z ustawieniami';
  toggleSidebar.dataset.tip = label;
  toggleSidebar.setAttribute('aria-label', label);
}

function expandWorkspace(expanded) {
  if (!expanded) leavePreview();
  workspace.classList.toggle('is-large', expanded);
  document.body.classList.toggle('workspace-large', expanded);
  $('.topbar').inert = expanded;
  toggleWorkspace.setAttribute('aria-pressed', String(expanded));
  const workspaceLabel = expanded ? 'Przywróć zwykły widok' : 'Powiększ obszar roboczy';
  toggleWorkspace.dataset.tip = workspaceLabel;
  toggleWorkspace.setAttribute('aria-label', workspaceLabel);
  toggleWorkspace.querySelector('[data-icon="expand"]').hidden = expanded;
  toggleWorkspace.querySelector('[data-icon="collapse"]').hidden = !expanded;
  toggleSidebar.hidden = !expanded;
  (expanded ? sidebar : mainColumn).append(summary);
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

// Centre of a piece in room coordinates (the layout may be rotated or mirrored).
const pieceCentre = piece => worldPoint(center(piece.polygon[0]), lastLayout).map(Math.round);
const isMountStart = piece => {
  const start = project.planning.mountStart;
  if (!start || !piece) return false;
  const [x, y] = pieceCentre(piece);
  return Math.hypot(x - start[0], y - start[1]) < 3;
};

$('#mountStart').addEventListener('click', () => {
  const piece = lockedPanel ? view.inspect(lockedPanel) : null;
  if (!piece || !lastLayout?.pieces) return;
  const clear = isMountStart(piece);
  project.planning.mountStart = clear ? null : pieceCentre(piece);
  project.planning.mountStartHidden = false;
  recordEdit();
  scheduleRender();
  toast(clear ? 'Usunięto start montażu.' : 'Numeracja w instrukcji zaczyna się teraz od tego panela. Układ się nie zmienił.');
});

function panelInfo(target) {
  const piece = view.inspect(target);
  const dimensions = piece ? measured(piece.length) + ' × ' + measured(piece.width) + ' mm' : '';
  $('#panelInfo').textContent = piece
    ? 'Rząd ' + piece.row + ' · ' + (piece.cut ? 'Docinka ' : isTiles() ? 'Płytka ' : 'Panel ') + dimensions
      + (piece.reasons.length ? ' · ' + piece.reasons.join(', ') : '')
    : mode === 'pan' ? 'Przeciągnij rzut, aby przesunąć widok bez zmiany układu.'
      : mode === 'measure' ? 'Miarka: kliknij dwa punkty na rzucie.'
      : mode === 'edit' ? 'Przeciągnij narożnik, ścianę lub przeszkodę. Kliknij skos, aby go edytować.'
        : mode === 'symmetry' ? 'Wskaż dwie przeciwległe, równoległe ściany.'
          : mode === 'priorities' ? 'Kliknij ścianę na rzucie, aby włączyć lub wyłączyć priorytet.'
          : 'Wskaż ' + (isTiles() ? 'płytkę' : 'panel') + ', aby sprawdzić wymiary i numer rzędu.';
  // The button only appears for a panel that was clicked (selected), not while hovering.
  const mountButton = $('#mountStart');
  mountButton.hidden = !(piece && lockedPanel && target === lockedPanel && lastLayout?.pieces);
  if (!mountButton.hidden) mountButton.textContent = isMountStart(piece) ? 'Usuń start' : 'Zacznij stąd';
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
    if (changedRoom || cachedFloor?.gap !== settings.gap || cachedFloor?.marks !== project.planning.marks) {
      cachedFloor = { ...floorGeometry(room, obstacles, settings.gap, projectJoints(project)), gap: settings.gap, marks: project.planning.marks };
    }
    area = cachedFloor.area;
    layout = planLayout(cachedFloor.surface, { ...settings, grout: isTiles() ? settings.grout : 0 }, project.planning.start ?? room[0]);
    message.textContent = layout.message ?? '';
  } catch (error) {
    console.error(error);
    cachedFloor = undefined;
    layout = { pieces: [] };
    message.textContent = 'Nie udało się obliczyć układu dla tej geometrii. Sprawdź obrys i ustawienia.';
  }
  message.hidden = !message.textContent;
  lastLayout = layout;
  view.drawPanels(layout, isTiles(), { flat: drag?.kind === 'layout' });
  view.drawPriorities(room, project.wallPriorities);
  drawPlanning();
  $('#priorityCount').textContent = 'Ważne ściany: ' + project.wallPriorities.length;
  $('#symmetryStatus').textContent = project.planning.symmetry.length
    ? 'Ściany do symetrii: ' + project.planning.symmetry.map(i => i + 1).join(', ')
    : 'Opcjonalnie wskaż dwie przeciwległe, równoległe ściany.';
  lockedPanel = undefined;
  panelInfo();
  view.drawEditing(mode, draft);
  showClearances();
  $('#area').textContent = area === undefined ? '—' : new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(area / 1e6) + ' m²';
  $('#needed').textContent = message.hidden ? rounded(layout.needed) + ' szt.' : '—';
  $('#waste').textContent = message.hidden ? measured(layout.waste) + '%' : '—';
  $('#reserve').textContent = message.hidden ? 'Dokup zapas: ' + reserveAdvice(settings, project.slopes.length > 0) : '';
  $('#warnings').textContent = message.hidden ? rounded(layout.warnings) : '—';
  const warningCount = message.hidden ? layout.warnings : 0;
  $('#showWarnings').disabled = !warningCount;
  if (!warningCount) setWarningFocus(false);
  $('#reuse').textContent = layout.reused ? 'Z odzysku: ' + layout.reused + ' · bez zapasu' : 'Szacunek bez zapasu';
  updateSummary(message.hidden && area !== undefined ? layout : null, area);
  netArea = message.hidden ? area : undefined;
  renderCosts();
  // The "Pomiary" tick shows or hides every measurement of the project and mirrors what the marks list says.
  const rulers = project.planning.marks.filter(mark => mark.type === 'ruler');
  $('#rulersLabel').hidden = !rulers.length;
  $('#showRulers').checked = rulers.some(mark => !mark.hidden);
  const note = roomNote(project);
  $('#roomNote').textContent = note;
  $('#roomNote').hidden = !note;
}

// "Koszty i zapas": price by area with spare material, skirting boards and underlay (calculations are in costs.js).
let netArea;
const costField = {
  price: $('#costPrice'), reserve: $('#costReserve'),
  skOn: $('#skOn'), skLength: $('#skLength'), skCut: $('#skCut'), skPrice: $('#skPrice'),
  ulOn: $('#ulOn'), ulBasis: $('#ulBasis'), ulReserve: $('#ulReserve'), ulMode: $('#ulMode'), ulPrice: $('#ulPrice'), ulRoll: $('#ulRoll')
};
const recommendedNow = () => recommendedReserve(activeSettings(), project.slopes.length > 0);
const optionalNumber = field => field.value.trim() === '' ? null : Number(field.value);

function syncCostInputs() {
  const { price, reserve, skirting, underlay } = project.costs;
  costField.price.value = price ?? '';
  costField.reserve.value = reserve ?? recommendedNow();
  costField.skOn.checked = skirting.on;
  costField.skLength.value = skirting.pieceLength;
  costField.skCut.value = skirting.cutReserve;
  costField.skPrice.value = skirting.price ?? '';
  costField.ulOn.checked = underlay.on;
  costField.ulBasis.value = underlay.basis;
  costField.ulReserve.value = underlay.reserve;
  costField.ulMode.value = underlay.mode;
  costField.ulPrice.value = underlay.price ?? '';
  costField.ulRoll.value = underlay.rollArea;
}

function readCosts() {
  project.costs = normalizeCosts({
    price: optionalNumber(costField.price),
    reserve: project.costs.reserve,
    skirting: { on: costField.skOn.checked, pieceLength: Number(costField.skLength.value), cutReserve: Number(costField.skCut.value), price: optionalNumber(costField.skPrice) },
    underlay: {
      on: costField.ulOn.checked, basis: costField.ulBasis.value, reserve: Number(costField.ulReserve.value),
      mode: costField.ulMode.value, price: optionalNumber(costField.ulPrice), rollArea: Number(costField.ulRoll.value)
    }
  });
}

function costSections() {
  const known = netArea !== undefined;
  const material = known ? materialCost(project.costs, netArea, recommendedNow()) : null;
  return { material, skirting: skirtingBoards(project), underlay: known ? underlayCost(project, netArea) : null };
}

function renderCosts() {
  const costs = project.costs;
  const recommended = recommendedNow();
  const [low, high] = reserveRange(activeSettings(), project.slopes.length > 0);
  const reserve = costs.reserve ?? recommended;
  const { material, skirting, underlay } = costSections();
  costField.reserve.value = reserve;
  $('#costReservePill').textContent = '+' + reserve + '%';
  $('#costReserveHint').textContent = 'Zalecany dla tego układu: ' + recommended + '% (' + low + '–' + high + '%).';
  $('#costReserveReset').hidden = reserve === recommended;
  $('#costArea').textContent = material ? formatNumber(material.area) + ' m²' : '—';
  $('#costNet').textContent = material && material.netCost !== null ? formatMoney(material.netCost) : '—';
  $('#costWithReserveLabel').textContent = 'Z zapasem ' + reserve + '%';
  $('#costWithReserve').textContent = material ? formatNumber(material.withReserve) + ' m²' : '—';
  $('#costTotal').textContent = material && material.cost !== null ? formatMoney(material.cost) : '—';
  const metres = value => formatNumber(value / 1000);
  $('#skResult').textContent = 'Ściany ' + metres(skirting.walls) + ' + przeszkody ' + metres(skirting.around) + ' − drzwi ' + metres(skirting.doorWidth)
    + ' = ' + metres(skirting.total) + ' mb\nDo kupienia: ' + skirting.pieces + ' szt. po ' + metres(skirting.pieceLength) + ' m'
    + (skirting.cost !== null ? ', ' + formatMoney(skirting.cost) : '')
    + '\nNarożniki wewnętrzne: ' + skirting.inner + ', zewnętrzne: ' + skirting.outer + ', zaślepki: ' + skirting.caps;
  $('#ulRollField').hidden = costs.underlay.mode !== 'roll';
  $('#ulResult').textContent = !underlay ? '—' : 'Powierzchnia ' + formatNumber(underlay.base) + ' m² + ' + underlay.reserve + '% = ' + formatNumber(underlay.area) + ' m²'
    + (underlay.mode === 'roll' ? '\nDo kupienia: ' + rolls(underlay.rolls) + ' po ' + formatNumber(underlay.rollArea) + ' m²' : '')
    + (underlay.cost !== null ? '\nKoszt: ' + formatMoney(underlay.cost) : '');
  // The sum of everything on the shopping list, shown once the underlay or the skirting boards are ticked.
  const extras = costs.skirting.on || costs.underlay.on;
  $('#costGrand').hidden = !extras || !material;
  if (extras && material) {
    const total = shoppingTotal(project, material, skirting, underlay);
    $('#costGrandLabel').textContent = total.complete || !total.priced ? 'Razem' : 'Razem (bez pozycji bez ceny)';
    $('#costGrandValue').textContent = total.priced ? formatMoney(total.sum) : '—';
  }
  $('#copyShopping').disabled = !material;
}

for (const field of Object.values(costField)) {
  if (field === costField.reserve) continue;
  field.addEventListener('input', () => { readCosts(); renderCosts(); });
  field.addEventListener('change', () => { readCosts(); syncCostInputs(); renderCosts(); recordEdit(); });
}
costField.reserve.addEventListener('input', () => { project.costs.reserve = Number(costField.reserve.value); renderCosts(); });
costField.reserve.addEventListener('change', () => recordEdit());
$('#costReserveReset').addEventListener('click', () => {
  project.costs.reserve = null;
  syncCostInputs();
  renderCosts();
  recordEdit();
});

async function copyShoppingList() {
  const { material, skirting, underlay } = costSections();
  if (!material) return;
  const text = shoppingList(project, material, skirting, underlay);
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Clipboard API unavailable (for example an insecure page): the old way through a hidden text area.
    const area = Object.assign(document.createElement('textarea'), { value: text });
    area.style.position = 'fixed';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    if (!copied) return toast('Nie udało się skopiować listy. Zaznacz i skopiuj ją ręcznie.');
  }
  toast('Lista zakupów skopiowana do schowka.');
}
$('#copyShopping').addEventListener('click', copyShoppingList);

// Key numbers next to the plan, so they are visible without scrolling down to the cards.
function updateSummary(layout, area) {
  const summary = $('#planSummary');
  const welcome = $('#welcomeText');
  if (!layout) {
    summary.replaceChildren();
    welcome.textContent = 'Zmień wymiary, wzór lub materiał po prawej, a rzut i wynik przeliczą się od razu.';
    return;
  }
  const unit = isTiles() ? 'płytek' : 'paneli';
  const areaText = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(area / 1e6) + ' m²';
  const cuts = layout.pieces.filter(piece => piece.cut).length;
  const chips = [areaText, rounded(layout.needed) + ' ' + unit, 'odpad ' + measured(layout.waste) + '%', rounded(cuts) + ' docinków'];
  summary.replaceChildren(...chips.map(text => Object.assign(document.createElement('span'), { textContent: text })));
  welcome.textContent = 'Przykładowy pokój ' + areaText + ': ' + rounded(layout.needed) + ' ' + unit + ', odpad ' + measured(layout.waste)
    + '%, ' + rounded(cuts) + ' docinków. Zmień wymiary, wzór lub materiał po prawej, a wynik przeliczy się od razu.';
}

const welcomeKey = 'planer-podlogi:welcome-hidden';
function showWelcome() {
  try { if (localStorage.getItem(welcomeKey)) return; } catch { /* storage unavailable: show the hint anyway */ }
  $('#welcome').hidden = false;
  scheduleRender();
}
function hideWelcome() {
  if ($('#welcome').hidden) return;
  $('#welcome').hidden = true;
  try { localStorage.setItem(welcomeKey, '1'); } catch { /* ignore */ }
}
$('#welcomeClose').addEventListener('click', hideWelcome);
$('#welcomeDraw').addEventListener('click', () => { hideWelcome(); startDrawing('room'); });

function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(render);
}

function syncInputs() {
  nameInput.value = project.name;
  fitName();
  syncCostInputs();
  renderPresets();
  $('#snap').checked = project.snap;
  $('#template').value = project.template;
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
  ($('#materialHeading .card-label') ?? $('#materialHeading')).textContent = tiles ? 'Płytki i układ' : 'Panele i układ';
  $('#materialLegend').textContent = tiles ? 'Płytka' : 'Panel';
  $('#materialSwatch').classList.toggle('tile-swatch', tiles);
  $('#neededTitle').textContent = tiles ? 'Płytki do kupienia' : 'Panele do kupienia';
  $('#warningsTitle').textContent = tiles ? 'Płytki z ostrzeżeniem' : 'Panele z ostrzeżeniem';
  $('#warningsDetail').textContent = tiles ? 'Za krótkie lub za wąskie docinki' : 'Wymiary lub mijanka';
  svg.classList.toggle('has-tiles', tiles);
  for (const [mode, label] of [['inspect', tiles ? 'Wybierz: wskaż płytkę' : 'Wybierz: wskaż panel'], ['move', tiles ? 'Przesuń układ płytek' : 'Przesuń układ paneli']]) {
    const tool = document.querySelector('.tool[data-mode="' + mode + '"]');
    tool.setAttribute('aria-label', label);
  }
  document.querySelectorAll('[data-material]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.material === project.material));
  });
  const angleSelect = $('#angle');
  angleSelect.replaceChildren(...angles(pattern).map(angle => new Option(angle + '°', angle)));
  settingsInputs.forEach(input => { input.value = settings[input.dataset.key] ?? ''; });
  $('#staggerField').hidden = pattern !== 'straight';
  $('#cutAngleField').hidden = pattern !== 'chevron';
  $('#mirrorField').hidden = pattern !== 'herringbone';
  $('#mirror').checked = settings.mirror;
  document.querySelector('[data-key="minJoint"]').closest('label').hidden = tiles || pattern !== 'straight';
  document.querySelectorAll('[data-pattern]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.pattern === pattern));
  });
}

const modeNames = {
  draw: 'Rysowanie', planning: 'Dodawanie elementu', move: 'Przesuwanie układu', edit: 'Edycja obrysu', measure: 'Miarka',
  priorities: 'Ważne ściany', symmetry: 'Symetria'
};
const modeHints = {
  move: 'Przeciągnij układ po rzucie. Zmienią się wartości przesunięcia X i Y.',
  edit: 'Przeciągnij narożnik albo ścianę. Prawy przycisk dodaje i usuwa narożnik.',
  measure: 'Kliknij dwa punkty, żeby sprawdzić odległość. Przyciąga do narożników i siatki 50 mm. Niczego nie zmienia w projekcie.',
  priorities: 'Kliknij ściany, które mają wyglądać najlepiej. Kolejne kliknięcie cofa wybór.',
  symmetry: 'Wskaż dwie przeciwległe, równoległe ściany.'
};

function setMode(nextMode) {
  closePlanMenu();
  mode = nextMode;
  $('#choosePriorities').setAttribute('aria-pressed', String(mode === 'priorities'));
  $('#chooseSymmetry').setAttribute('aria-pressed', String(mode === 'symmetry'));
  if (mode !== 'draw') draft = undefined;
  if (mode !== 'planning') planTool = undefined;
  measure = [];
  view.drawMeasure();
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
  // The right side of the plan toolbar shows the legend, or what the active mode needs (hint, cancel, finish).
  const task = mode !== 'inspect' && mode !== 'pan';
  $('#drawingTip').hidden = !task;
  $('#legendInfo').hidden = task;
  $('#modeLabel').textContent = modeNames[mode] ?? '';
  if (modeHints[mode]) $('#drawingText').textContent = modeHints[mode];
  $('#finishShape').hidden = mode !== 'draw' && mode !== 'planning';
  $('#snapChip').hidden = !['draw', 'planning', 'edit', 'measure'].includes(mode);
  view.drawEditing(mode, draft);
  drawPlanning();
}

function changeGeometry(room, obstacles, template, fit = false) {
  if (!roomFits(room)) {
    toast('Pomieszczenie może mieć najwyżej 20 × 20 m.');
    scheduleRender();
    return false;
  }
  if ((fit || room.length !== project.room.length) && JSON.stringify(room) !== JSON.stringify(project.room)) {
    project.wallPriorities = [];
    project.planning.symmetry = [];
  }
  Object.assign(project, { room, obstacles, template });
  recordEdit();
  syncInputs();
  if (fit) view.fit(room);
  scheduleRender();
}

function changeSlopes(slopes) {
  project.slopes = slopes;
  recordEdit();
  syncInputs();
  scheduleRender();
}

function updateOffset(x, y) {
  const settings = activeSettings();
  settings.offsetX = Math.max(-100000, Math.min(100000, Math.round(x)));
  settings.offsetY = Math.max(-100000, Math.min(100000, Math.round(y)));
  document.querySelector('[data-key="offsetX"]').value = settings.offsetX;
  document.querySelector('[data-key="offsetY"]').value = settings.offsetY;
  recordEdit(drag);
  scheduleRender();
}

function drawPlanning(cursor) {
  const isOpening = planTool && opening(planTool.type);
  const pending = planTool && !isOpening ? [...planTool.points, ...(cursor ? [cursor] : [])] : null;
  const measurement = $('#openingMeasure');
  let guide;
  if (isOpening) {
    const wall = planTool.wall ?? (cursor && nearestWall(cursor));
    if (wall) {
      const { length, position } = wallAxis(wall);
      const point = cursor ? projectOntoEdge(cursor, wall.start, wall.end).map(Math.round) : planTool.points[0];
      const anchor = planTool.points[0];
      const footprint = anchor && fitOpening(anchor, point, planTool.width, wall);
      guide = { wall, point, footprint };
      const at = position(point);
      const distances = [at, length - at].map(value => measured(Math.max(0, value)) + ' mm');
      measurement.textContent = 'Punkt od narożników: ' + distances.join(' / ');
      if (footprint) {
        const [from, to] = footprint.map(position).sort((a, b) => a - b);
        measurement.textContent += ' · Od narożników do krawędzi otworu: ' + measured(Math.max(0, from))
          + ' / ' + measured(Math.max(0, length - to)) + ' mm';
      }
    }
  }
  measurement.hidden = !guide;
  const shown = project.planning.marks.filter(mark => !mark.hidden);
  view.drawPlanning(shown, project.planning.startHidden ? null : project.planning.start, pending, project.planning.symmetry, guide,
    project.planning.mountStartHidden ? null : project.planning.mountStart);
}

function parallelWalls(first, second) {
  const [a, b] = [first, second].map(index => {
    const start = project.room[index], end = project.room[(index + 1) % project.room.length];
    return [end[0] - start[0], end[1] - start[1]];
  });
  return Math.abs(a[0] * b[1] - a[1] * b[0]) <= Math.hypot(...a) * Math.hypot(...b) * .02
    && a[0] * b[0] + a[1] * b[1] < 0;
}

const planningDialog = $('#planningDialog');
const planKind = $('#planKind');
const markName = $('#markName');
const markWidth = $('#markWidth');
const markHeight = $('#markHeight');
// The tools dialog has two entries: measurements and markings, and furnishings (sofa, cabinet, bed, TV unit).
const planGroups = {
  marks: { title: 'Pomiary i oznaczenia', kinds: ['start', 'ruler', 'laser', 'zone', 'door', 'window', 'joint'] },
  furniture: { title: 'Wyposażenie', kinds: furniture }
};
const groupOf = type => furniture.includes(type) ? 'furniture' : 'marks';
let planGroup = 'marks';
function fillKinds() {
  const previous = planKind.value;
  const options = planGroups[planGroup].kinds.map(key => new Option(key === 'start' ? 'Punkt startowy' : objectLabels[key], key));
  planKind.replaceChildren(...options);
  if (planGroups[planGroup].kinds.includes(previous)) planKind.value = previous;
}
fillKinds();

const opening = kind => kind === 'door' || kind === 'window';
function syncPlanningForm(defaults = false) {
  const kind = planKind.value;
  const named = kind !== 'start';
  $('#markNameField').hidden = !named;
  $('#markWidthField').hidden = !opening(kind) && !furniture.includes(kind) && kind !== 'joint';
  $('#markHeightField').hidden = !opening(kind) && !furniture.includes(kind);
  markWidth.disabled = $('#markWidthField').hidden;
  markHeight.disabled = $('#markHeightField').hidden;
  $('#markWidthField').firstChild.textContent = kind === 'joint' ? 'Szerokość profilu (mm)' : 'Długość (mm)';
  $('#markHeightField').firstChild.textContent = opening(kind) ? 'Wysokość (mm)' : 'Głębokość (mm)';
  $('#updateMark').hidden = editedMark === undefined;
  $('#planToolHint').textContent = kind === 'start' ? 'Kliknij narożnik albo dowolny punkt rzutu.'
    : opening(kind) ? 'Wskaż początek na ścianie, potem kierunek otworu.'
      : kind === 'zone' ? 'Klikaj narożniki strefy i wybierz Zakończ.'
        : furniture.includes(kind) ? 'Wskaż środek krótszego boku i kierunek dłuższej krawędzi.'
          : 'Wskaż dwa punkty na rzucie.';
  if (!defaults) return;
  markName.value = objectLabels[kind] ?? '';
  const dimensions = { door: [900, 2050], window: [1200, 1300], sofa: [2100, 900], cabinet: [1200, 600], bed: [2000, 1600], tv: [1400, 400], joint: [10, 1] };
  [markWidth.value, markHeight.value] = dimensions[kind] ?? [1, 1];
}

function saveMark(mark, index) {
  const marks = [...project.planning.marks];
  if (index === undefined) marks.push(mark);
  else marks[index] = { ...mark, hidden: marks[index]?.hidden === true }; // editing keeps the element hidden or shown
  project.planning.marks = marks;
  recordEdit();
  scheduleRender();
}

function showPlanningDialog(index) {
  editedMark = index;
  const mark = project.planning.marks[index];
  if (mark) planGroup = groupOf(mark.type);
  fillKinds();
  $('#planningTitle').textContent = planGroups[planGroup].title;
  $('#startCoordinates').hidden = planGroup !== 'marks';
  planKind.disabled = !!mark;
  if (mark) {
    planKind.value = mark.type;
    markName.value = mark.label;
    markWidth.value = mark.width;
    markHeight.value = mark.height || 1;
  }
  syncPlanningForm(!mark);
  const [x, y] = project.planning.start ?? project.room[0];
  $('#startCoordinates').elements.x.value = x;
  $('#startCoordinates').elements.y.value = y;
  const list = $('#planningMarks');
  list.replaceChildren(...project.planning.marks.flatMap((item, i) => {
    if (groupOf(item.type) !== planGroup) return [];
    const row = document.createElement('div');
    row.className = 'saved-project';
    const name = document.createElement('div');
    name.textContent = item.label;
    if (item.hidden) {
      row.classList.add('is-hidden');
      // Hidden only on the plan: these two kinds still count in the layout or the optimizer.
      const note = item.type === 'joint' ? 'ukryta, nadal wpływa na układ' : item.type === 'zone' ? 'ukryta, nadal liczy się w optymalizacji' : 'ukryty';
      const small = document.createElement('small');
      small.textContent = note;
      name.append(small);
    }
    const toggle = document.createElement('button');
    toggle.textContent = item.hidden ? 'Pokaż' : 'Ukryj';
    toggle.addEventListener('click', () => {
      project.planning.marks = project.planning.marks.map((mark, n) => n === i ? { ...mark, hidden: !mark.hidden } : mark);
      recordEdit();
      scheduleRender();
      showPlanningDialog();
    });
    const edit = document.createElement('button');
    edit.textContent = 'Edytuj';
    edit.addEventListener('click', () => showPlanningDialog(i));
    const remove = document.createElement('button');
    remove.textContent = 'Usuń';
    remove.addEventListener('click', () => {
      project.planning.marks = project.planning.marks.filter((_, n) => n !== i);
      recordEdit();
      scheduleRender();
      showPlanningDialog();
    });
    row.append(name, toggle, edit, remove);
    return [row];
  }));
  // The start point is not in the marks list, so it gets its own row at the top.
  const startRow = document.createElement('div');
  startRow.className = 'saved-project' + (project.planning.startHidden ? ' is-hidden' : '');
  const startName = document.createElement('div');
  startName.textContent = 'Punkt startowy';
  if (project.planning.startHidden) {
    const small = document.createElement('small');
    small.textContent = 'ukryty, numeracja nadal od niego';
    startName.append(small);
  }
  const startToggle = document.createElement('button');
  startToggle.textContent = project.planning.startHidden ? 'Pokaż' : 'Ukryj';
  startToggle.addEventListener('click', () => {
    project.planning.startHidden = !project.planning.startHidden;
    recordEdit();
    scheduleRender();
    showPlanningDialog();
  });
  startRow.append(startName, startToggle);
  if (planGroup === 'marks') list.prepend(startRow);
  // The mounting start (set with "Zacznij stąd" on a panel) gets its own row, with hide/show and delete.
  if (planGroup === 'marks' && project.planning.mountStart) {
    const mountRow = document.createElement('div');
    mountRow.className = 'saved-project' + (project.planning.mountStartHidden ? ' is-hidden' : '');
    const mountName = document.createElement('div');
    mountName.textContent = 'Start montażu';
    if (project.planning.mountStartHidden) {
      const small = document.createElement('small');
      small.textContent = 'ukryty, numeracja nadal od niego';
      mountName.append(small);
    }
    const mountToggle = document.createElement('button');
    mountToggle.textContent = project.planning.mountStartHidden ? 'Pokaż' : 'Ukryj';
    mountToggle.addEventListener('click', () => {
      project.planning.mountStartHidden = !project.planning.mountStartHidden;
      recordEdit();
      scheduleRender();
      showPlanningDialog();
    });
    const mountRemove = document.createElement('button');
    mountRemove.textContent = 'Usuń';
    mountRemove.addEventListener('click', () => {
      project.planning.mountStart = null;
      recordEdit();
      scheduleRender();
      showPlanningDialog();
    });
    mountRow.append(mountName, mountToggle, mountRemove);
    startRow.after(mountRow);
  }
  $('#toggleAllMarks').textContent = anyGroupShown() ? 'Ukryj wszystkie' : 'Pokaż wszystkie';
  $('.list-actions').hidden = !list.children.length;
  if (!planningDialog.open) planningDialog.showModal();
}

function wallAxis(wall) {
  const [x, y] = wall.start;
  const dx = wall.end[0] - x, dy = wall.end[1] - y, length = Math.hypot(dx, dy);
  const ux = dx / length, uy = dy / length;
  return {
    length,
    position: ([px, py]) => Math.max(0, Math.min(length, (px - x) * ux + (py - y) * uy)),
    point: distance => [Math.round(x + distance * ux), Math.round(y + distance * uy)]
  };
}

function fitOpening(anchor, direction, width, wall) {
  const { length, position, point } = wallAxis(wall);
  if (width > length) return;
  const from = position(anchor);
  const reversed = position(direction) < from;
  const left = Math.max(0, Math.min(length - width, reversed ? from - width : from));
  return reversed ? [point(left + width), point(left)] : [point(left), point(left + width)];
}

function resizedMark(mark, points, wall) {
  const [a, b] = points;
  const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
  if (!length) return;
  if (opening(mark.type)) return wall && fitOpening(a, b, mark.width, wall);
  if (furniture.includes(mark.type)) return [a, [Math.round(a[0] + dx * mark.width / length), Math.round(a[1] + dy * mark.width / length)]];
  return points;
}

function applyStart(point) {
  if (!validPoint(point)) return;
  project.planning.start = point;
  recordEdit();
  setMode('inspect');
  scheduleRender();
}

$('#openPlanning').addEventListener('click', () => { planGroup = 'marks'; showPlanningDialog(); });
$('#openFurniture').addEventListener('click', () => { planGroup = 'furniture'; showPlanningDialog(); });
planKind.addEventListener('change', () => syncPlanningForm(true));
$('#startCoordinates').addEventListener('submit', event => {
  event.preventDefault();
  const { x, y } = event.currentTarget.elements;
  applyStart([x.valueAsNumber, y.valueAsNumber]);
  planningDialog.close();
});
// True when something of the open group (the start points belong to "marks") is still shown on the plan.
function anyGroupShown() {
  const { startHidden, mountStart, mountStartHidden, marks } = project.planning;
  const startsShown = planGroup === 'marks' && (!startHidden || (mountStart && !mountStartHidden));
  return startsShown || marks.some(mark => groupOf(mark.type) === planGroup && !mark.hidden);
}
$('#toggleAllMarks').addEventListener('click', () => {
  const hide = anyGroupShown();
  if (planGroup === 'marks') {
    project.planning.startHidden = hide;
    project.planning.mountStartHidden = hide;
  }
  project.planning.marks = project.planning.marks.map(mark => groupOf(mark.type) === planGroup ? { ...mark, hidden: hide } : mark);
  recordEdit();
  scheduleRender();
  showPlanningDialog();
});
$('#resetStart').addEventListener('click', () => {
  project.planning.start = null;
  recordEdit();
  showPlanningDialog();
  scheduleRender();
});

$('#planToolForm').addEventListener('submit', event => {
  event.preventDefault();
  const type = planKind.value;
  const mark = {
    type, label: markName.value.trim() || objectLabels[type],
    width: markWidth.disabled ? 1 : markWidth.valueAsNumber, height: markHeight.disabled ? 0 : markHeight.valueAsNumber
  };
  if (event.submitter?.value === 'update' && editedMark !== undefined) {
    const old = project.planning.marks[editedMark];
    const points = type === 'zone' ? old.points : resizedMark(mark, old.points, nearestWall(old.points[0]));
    if (!points?.every(validPoint)) return toast('Element nie mieści się na tej krawędzi.');
    saveMark({ ...mark, points }, editedMark);
    showPlanningDialog(editedMark);
    return;
  }
  if (type !== 'start' && editedMark === undefined && project.planning.marks.length >= 100) return toast('Projekt może mieć do 100 adnotacji.');
  planTool = { ...mark, points: [], index: editedMark };
  $('#drawingText').textContent = $('#planToolHint').textContent;
  $('#finishShape').disabled = true;
  planningDialog.close();
  setMode('planning');
  if (workspace.classList.contains('is-large') && narrowWorkspace.matches) showSidebar(false);
  svg.scrollIntoView({ block: 'nearest' });
});

function completePlanning() {
  const { points, index, wall, ...mark } = planTool;
  const result = mark.type === 'zone' ? (validRing(points) ? points : undefined) : resizedMark(mark, points, wall);
  if (!result?.every(validPoint)) {
    if (mark.type !== 'zone') points.pop();
    drawPlanning();
    return toast('Sprawdź punkty lub wymiary elementu. Otwór musi zmieścić się na jednej ścianie.');
  }
  saveMark({ ...mark, points: result }, index);
  setMode('inspect');
}

function addPlanningPoint(event) {
  const { x, y } = view.point(event);
  let point = snapped(event);
  if (planTool.type === 'start') {
    const corner = project.room.find(([px, py]) => Math.hypot(px - x, py - y) <= 12 * view.unit);
    applyStart(corner ?? point);
    return;
  }
  if (opening(planTool.type) && !planTool.points.length) {
    const wall = nearestWall([x, y]);
    if (!wall) return toast('Początek otworu wskaż na ścianie.');
    if (planTool.width > wallAxis(wall).length) return toast('Otwór jest szerszy niż ta ściana.');
    planTool.wall = wall;
    $('#drawingText').textContent = 'Wskaż kierunek otworu wzdłuż zaznaczonej ściany.';
  }
  if (planTool.wall) point = projectOntoEdge([x, y], planTool.wall.start, planTool.wall.end).map(Math.round);
  if (planTool.points.length < 150 && !planTool.points.some(p => p.join() === point.join())) planTool.points.push(point);
  if (planTool.type !== 'zone' && planTool.points.length === 2) completePlanning();
  else $('#finishShape').disabled = planTool.points.length < 3;
  drawPlanning([x, y]);
}

const variantsDialog = $('#variantsDialog');
function showVariants() {
  const variants = [currentVariant(project), ...project.planning.variants];
  $('#variantRows').replaceChildren(...variants.map((variant, index) => {
    const row = document.createElement('tr');
    const layout = variantLayout(project, variant);
    const { pattern, angle, length, width } = variant.settings;
    const cells = [
      (variant.name ?? 'Bieżący układ') + ' · ' + (variant.material === 'tiles' ? 'Płytki' : 'Panele') + ' · ' + patternLabels[pattern] + ' ' + angle + '°',
      layout.message ?? (layout.needed + ' szt. / ' + measured(layout.needed * length * width / 1e6) + ' m²'),
      layout.message ? '—' : measured(layout.waste) + '%', layout.message ? '—' : layout.warnings
    ];
    for (const value of cells) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const actions = document.createElement('td');
    if (index) {
      const apply = document.createElement('button');
      apply.textContent = 'Wczytaj';
      apply.addEventListener('click', () => {
        project.material = variant.material;
        if (isTiles()) project.tileSettings = { ...variant.settings };
        else project.settings = { ...variant.settings };
        project.planning.start = variant.start;
        project.planning.mountStart = variant.mountStart ?? null;
        recordEdit();
        syncInputs();
        scheduleRender();
        variantsDialog.close();
      });
      const remove = document.createElement('button');
      remove.textContent = 'Usuń';
      remove.addEventListener('click', () => {
        project.planning.variants.splice(index - 1, 1);
        recordEdit();
        showVariants();
      });
      actions.append(apply, remove);
    }
    row.append(actions);
    return row;
  }));
  if (!variantsDialog.open) variantsDialog.showModal();
}

$('#openVariants').addEventListener('click', showVariants);
$('#variantForm').addEventListener('submit', event => {
  event.preventDefault();
  if (project.planning.variants.length >= 12) return toast('Usuń jeden z wariantów. Limit to 12 wariantów na projekt.');
  const input = $('#variantName');
  const name = input.value.trim();
  if (!name) return;
  project.planning.variants.push({ ...currentVariant(project), name });
  input.value = '';
  recordEdit();
  showVariants();
});

// One edit of a field is one undo step: the keystrokes are grouped until the field is left (Enter, Tab or a click
// elsewhere fires "change"). Every keystroke is still saved.
function fieldEdit(group) {
  recordEdit(group);
  queueSave();
}
const closeFieldEdit = group => { if (history.group === group) history.group = undefined; };

settingsInputs.forEach(input => {
  const group = 'field:' + input.dataset.key;
  input.addEventListener('input', () => {
    if (!input.validity.valid) return;
    const key = input.dataset.key;
    const value = input.type === 'number' ? input.valueAsNumber : key === 'stagger' ? input.value : Number(input.value);
    activeSettings()[key] = value;
    fieldEdit(group);
    scheduleRender();
  });
  input.addEventListener('change', () => {
    closeFieldEdit(group);
    if (!input.validity.valid) input.reportValidity();
  });
});

// "Gotowe rozmiary": the list lives in this browser, not in the project. Every entry can be changed or deleted, and only the
// sizes of the chosen material (panels or tiles) are listed.
const presetsKey = 'planer-podlogi:presets';
const defaultPresets = () => [
  { id: 'panel-1285', name: 'Standard 1285 × 192 mm', material: 'panels', length: 1285, width: 192 },
  { id: 'panel-1380', name: 'Szeroka deska 1380 × 242 mm', material: 'panels', length: 1380, width: 242 },
  { id: 'panel-1800', name: 'Długa deska 1800 × 190 mm', material: 'panels', length: 1800, width: 190 },
  { id: 'jodelka-630', name: 'Jodełka 630 × 126 mm', material: 'panels', length: 630, width: 126 },
  { id: 'plytka-600', name: 'Kwadrat 600 × 600 mm', material: 'tiles', length: 600, width: 600 },
  { id: 'plytka-1200', name: 'Prostokąt 600 × 1200 mm', material: 'tiles', length: 1200, width: 600 },
  { id: 'plytka-800', name: 'Duży kwadrat 800 × 800 mm', material: 'tiles', length: 800, width: 800 },
  { id: 'plytka-deska', name: 'Deska gresowa 200 × 1200 mm', material: 'tiles', length: 1200, width: 200 }
];
// The first version of the list had other built-in entries; they are dropped, entries the user added are kept.
const retiredPresetIds = ['panel-1380', 'jodelka-630', 'plytka-600', 'plytka-1200'];
const validPreset = preset => preset && typeof preset.id === 'string' && typeof preset.name === 'string' && preset.name.trim()
  && (preset.material === 'panels' || preset.material === 'tiles')
  && [preset.length, preset.width].every(size => Number.isInteger(size) && size >= 1 && size <= 20000);
function loadPresets() {
  try {
    const stored = JSON.parse(localStorage.getItem(presetsKey));
    const items = Array.isArray(stored) ? stored : stored?.version === 2 && Array.isArray(stored.items) ? stored.items : null;
    if (items) {
      const clean = items.filter(validPreset).slice(0, 50)
        .map(({ id, name, material, length, width }) => ({ id: id.slice(0, 40), name: name.trim().slice(0, 60), material, length, width }));
      if (!Array.isArray(stored)) return clean;
      const own = clean.filter(preset => !retiredPresetIds.includes(preset.id));
      return [...defaultPresets(), ...own];
    }
  } catch { /* nothing stored yet, or unreadable: start from the defaults */ }
  return defaultPresets();
}
let presets = loadPresets(), activePreset;
function savePresets() {
  try { localStorage.setItem(presetsKey, JSON.stringify({ version: 2, items: presets })); } catch { toast('Nie udało się zapisać gotowych rozmiarów w tej przeglądarce.'); }
}

function renderPresets() {
  const settings = activeSettings();
  const shown = presets.filter(preset => preset.material === project.material);
  const same = preset => preset.length === settings.length && preset.width === settings.width;
  const active = shown.find(preset => preset.id === activePreset);
  const matching = shown.find(same);
  if (matching && !(active && same(active))) activePreset = matching.id;
  const current = shown.find(preset => preset.id === activePreset);
  if (!current) activePreset = undefined;
  const changed = Boolean(current) && !same(current);
  const select = $('#preset');
  select.replaceChildren(...shown.map(preset => new Option(preset.name + (preset === current && changed ? ' (zmieniony)' : ''), preset.id)));
  select.selectedIndex = current ? shown.indexOf(current) : -1;
  $('#presetUpdate').hidden = !changed;
  $('#presetReset').hidden = JSON.stringify(presets) === JSON.stringify(defaultPresets());
}

$('#preset').addEventListener('change', () => {
  const chosen = presets.find(preset => preset.id === $('#preset').value);
  activePreset = chosen?.id;
  if (!chosen) return renderPresets();
  Object.assign(activeSettings(), { length: chosen.length, width: chosen.width });
  recordEdit();
  syncInputs();
  scheduleRender();
});
$('#presetUpdate').addEventListener('click', () => {
  const current = presets.find(preset => preset.id === activePreset);
  if (!current) return;
  const settings = activeSettings();
  Object.assign(current, { length: settings.length, width: settings.width });
  savePresets();
  renderPresets();
});
$('#presetReset').addEventListener('click', () => {
  presets = defaultPresets();
  activePreset = undefined;
  savePresets();
  renderPresets();
});
settingsInputs.filter(input => input.dataset.key === 'length' || input.dataset.key === 'width')
  .forEach(input => input.addEventListener('input', renderPresets));

document.querySelectorAll('[data-pattern]').forEach(button => button.addEventListener('click', () => {
  const pattern = button.dataset.pattern;
  const settings = activeSettings();
  if (pattern === settings.pattern) return;
  settings.pattern = pattern;
  if (!angles(pattern).includes(settings.angle)) settings.angle = angles(pattern)[0];
  recordEdit();
  syncInputs();
  scheduleRender();
}));

document.querySelectorAll('[data-material]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.material === project.material) return;
  project.material = button.dataset.material;
  recordEdit();
  syncInputs();
  scheduleRender();
}));

document.querySelectorAll('[data-mode].tool').forEach(button => {
  button.addEventListener('click', () => setMode(button.dataset.mode));
});

nameInput.addEventListener('input', () => {
  fitName();
  // Control and direction characters (pasted or typed) never reach the name: they break the SVG export (F-31)
  // and the browser's questions that quote the name.
  project.name = cleanName(nameInput.value);
  fieldEdit('field:name');
});
nameInput.addEventListener('change', () => closeFieldEdit('field:name'));
$('#snap').addEventListener('change', event => { project.snap = event.target.checked; recordEdit(); });
// Shows or hides all "Pomiar" marks on the plan (only offered when the project has some).
$('#showRulers').addEventListener('change', event => {
  project.planning.marks = project.planning.marks.map(mark => mark.type === 'ruler' ? { ...mark, hidden: !event.target.checked } : mark);
  recordEdit();
  drawPlanning();
});
$('#template').addEventListener('change', event => {
  if (event.target.value === 'custom') {
    project.template = 'custom';
    recordEdit();
    return;
  }
  const next = templateGeometry(event.target.value);
  setMode('inspect');
  project.slopes = next.slopes;
  // Doors and other marks are tied to the walls of the room they were drawn on.
  if (next.marks || project.template === 'attic') project.planning.marks = next.marks ?? [];
  project.planning.mountStart = null; // a new room: the old mounting start point may lie outside it
  if (next.template === 'attic') {
    project.material = 'panels';
    Object.assign(project.settings, { pattern: 'herringbone', angle: 90, length: 630, width: 126, gap: 12, mirror: true, offsetX: 0, offsetY: 0 });
  }
  changeGeometry(next.room, next.obstacles, next.template, true);
});
$('#mirror').addEventListener('change', event => {
  activeSettings().mirror = event.target.checked;
  recordEdit();
  scheduleRender();
});
$('#resetOffset').addEventListener('click', () => updateOffset(0, 0));
$('#zoomOut').addEventListener('click', () => { view.zoom(1 / 1.25); view.drawEditing(mode, draft); });
$('#zoomIn').addEventListener('click', () => { view.zoom(1.25); view.drawEditing(mode, draft); });
$('#fit').addEventListener('click', () => { view.fit(project.room); view.drawEditing(mode, draft); });

function startDrawing(kind) {
  if (kind === 'obstacle' && project.obstacles.length >= maxObstacles) return toast('Projekt może mieć maksymalnie ' + maxObstacles + ' przeszkód.');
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
$('#finishShape').addEventListener('click', () => planTool ? completePlanning() : finishDrawing());
$('#cancelShape').addEventListener('click', () => setMode('inspect'));
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape') {
    if (!shareMenu.hidden) closeShareMenu();
    else if (!planMenu.hidden) closePlanMenu();
    else if (mode !== 'inspect' && mode !== 'pan') setMode('inspect');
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
  svg.querySelectorAll('.vertex-selected').forEach(element => element.classList.remove('vertex-selected'));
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

// Deletes one corner of the room (shape 0) or of an obstacle (shape 1+); its neighbours are joined directly.
function removeVertex(shape, index) {
  const ring = shape === 0 ? project.room : project.obstacles[shape - 1];
  if (!ring) return;
  if (ring.length <= 3) return toast('Obrys musi mieć co najmniej 3 narożniki.');
  const next = ring.filter((_, i) => i !== index);
  if (!validRing(next)) return toast('Po usunięciu tego narożnika obrys by się przecinał.');
  if (shape === 0) {
    if (project.obstacles.some(obstacle => !containsObstacle(next, obstacle))) {
      return toast('Po usunięciu narożnika przeszkoda wychodziłaby poza obrys.');
    }
    changeGeometry(next, project.obstacles, 'custom');
  } else {
    if (!containsObstacle(project.room, next)) return toast('Po usunięciu narożnika przeszkoda wychodziłaby poza obrys.');
    changeGeometry(project.room, project.obstacles.map((obstacle, i) => i === shape - 1 ? next : obstacle), project.template);
  }
  selectedWall = undefined;
}

svg.addEventListener('contextmenu', event => {
  if (draft || planTool || drag) return;
  const corner = event.target.closest('.vertex');
  if (corner) {
    // Right-clicking a corner selects it (highlighted until the menu closes) and offers deleting it.
    svg.querySelectorAll('.vertex-selected').forEach(element => element.classList.remove('vertex-selected'));
    corner.classList.add('vertex-selected');
    openPlanMenu(event, 'Usuń narożnik', () => removeVertex(Number(corner.dataset.shape), Number(corner.dataset.vertex)));
    return;
  }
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
  } else if (planTool && opening(planTool.type)) {
    const { x, y } = view.point(event);
    drawPlanning([x, y]);
  } else if (planTool?.points.length) {
    drawPlanning(snapped(event));
  } else if (mode === 'measure' && measure.length === 1) {
    view.drawMeasure(measure, measurePoint(event));
  } else if (mode === 'inspect' && !lockedPanel) panelInfo(event.target);
});

// Ruler point: a corner of the room, an obstacle or a slope when close to one, otherwise the 50 mm grid (or 1 mm without snapping).
function measurePoint(event) {
  const { x, y } = view.point(event);
  let nearest, distance = 12 * view.unit;
  for (const ring of [project.room, ...project.obstacles, ...project.slopes]) {
    for (const [px, py] of ring) {
      const away = Math.hypot(px - x, py - y);
      if (away < distance) { nearest = [px, py]; distance = away; }
    }
  }
  if (nearest) return nearest;
  const step = project.snap ? 50 : 1;
  return [Math.round(x / step) * step, Math.round(y / step) * step];
}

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
  if (history.group === drag) {
    history.group = undefined;
    queueSave();
  }
  const wasLayout = drag.kind === 'layout';
  drag = undefined;
  svg.classList.remove('dragging');
  if (wasLayout) scheduleRender();
  view.drawEditing(mode, draft);
}

svg.addEventListener('pointerup', () => endDrag(true));
svg.addEventListener('pointercancel', () => endDrag(false));
svg.addEventListener('lostpointercapture', () => endDrag(false));
svg.addEventListener('pointerleave', () => {
  if (!drag && !lockedPanel) panelInfo();
  if (draft) view.drawEditing(mode, draft);
  if (planTool) drawPlanning();
  if (measure.length === 1) view.drawMeasure(measure);
});
svg.addEventListener('click', event => {
  if (skipPlanClick || event.shiftKey || event.button !== 0) return;
  if (planTool) {
    addPlanningPoint(event);
  } else if (draft) {
    const point = snapped(event);
    const first = draft.points[0];
    if (draft.points.length >= 3 && Math.hypot(first[0] - point[0], first[1] - point[1]) < 10 * view.unit) {
      finishDrawing();
    } else if (draft.points.length < 150 && !draft.points.some(([x, y]) => x === point[0] && y === point[1])) {
      draft.points.push(point);
      $('#finishShape').disabled = draft.points.length < 3;
      view.drawEditing(mode, draft);
    }
  } else if (mode === 'measure') {
    measure = measure.length === 1 ? [measure[0], measurePoint(event)] : [measurePoint(event)];
    view.drawMeasure(measure);
    const [a, b] = measure;
    $('#drawingText').textContent = b
      ? 'Odległość ' + measured(Math.hypot(b[0] - a[0], b[1] - a[1])) + ' mm (poziomo ' + measured(Math.abs(b[0] - a[0]))
        + ', pionowo ' + measured(Math.abs(b[1] - a[1])) + '). Kliknij, aby zmierzyć od nowa.'
      : modeHints.measure;
  } else if (mode === 'priorities' || mode === 'symmetry') {
    const { x, y } = view.point(event);
    const wall = nearestWall([x, y]);
    if (wall) {
      if (mode === 'symmetry') {
        const selected = project.planning.symmetry;
        if (selected.includes(wall.index)) project.planning.symmetry = selected.filter(i => i !== wall.index);
        else if (selected.length === 2) project.planning.symmetry = [wall.index];
        else if (selected.length && !parallelWalls(selected[0], wall.index)) return toast('Wybierz drugą ścianę równoległą do pierwszej.');
        else project.planning.symmetry = [...selected, wall.index];
      } else {
        const { wallPriorities } = project;
        project.wallPriorities = wallPriorities.includes(wall.index)
          ? wallPriorities.filter(i => i !== wall.index)
          : [...wallPriorities, wall.index];
      }
      recordEdit();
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
    if (geometryDraft.length > maxObstacles) { error.textContent = 'Maksymalnie ' + maxObstacles + ' przeszkód.'; return; }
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
  if (!roomFits(geometryDraft[0])) {
    shapeOptions(0);
    $('#geometryError').textContent = 'Pomieszczenie może mieć najwyżej 20 × 20 m (20 000 mm w każdą stronę).';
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

$('#save').addEventListener('click', async () => {
  const current = currentProject();
  if (!current) return;
  try {
    project.name = current.name;
    nameInput.value = current.name;
    fitName();
    history.current = JSON.stringify(project);
    await queueSave();
    toast('Projekt zapisany w tej przeglądarce.');
  } catch (error) {
    // A save refused because another tab saved first is handled by resolveConflict (queueSave).
    if (error?.name !== 'ConflictError') toast('Nie udało się zapisać lokalnie. Użyj Eksportuj, aby zachować plik.');
  }
});

// The file starts with a note: it is for import into the planner, not for editing by hand (F-12). The import skips
// the note (validateProject keeps only known fields).
const jsonNote = 'Plik do importu w Planerze podłogi. Nie edytuj go ręcznie: zmiany mogą uszkodzić projekt albo dać złe wyliczenia.';
function downloadJSON(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ uwaga: jsonNote, ...data }, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#export').addEventListener('click', () => {
  const current = currentProject();
  if (!current) return;
  downloadJSON((current.name.replace(/[^\p{L}\p{N} _-]/gu, '_') || 'projekt') + '.panele.json', current);
  toast('Wyeksportowano projekt do pliku JSON.');
});

// "Udostępnij" offers two links: a preview (the recipient only looks) and an editable copy.
const shareMenu = $('#shareMenu');
function closeShareMenu() {
  shareMenu.hidden = true;
  $('#share').setAttribute('aria-expanded', 'false');
}
$('#share').addEventListener('click', () => {
  shareMenu.hidden = !shareMenu.hidden;
  $('#share').setAttribute('aria-expanded', String(!shareMenu.hidden));
});
document.addEventListener('click', event => {
  if (!shareMenu.hidden && !event.target.closest('.share-wrap')) closeShareMenu();
});
$('#shareView').addEventListener('click', () => { closeShareMenu(); shareProject(true); });
$('#shareEdit').addEventListener('click', () => { closeShareMenu(); shareProject(false); });

async function shareProject(view) {
  const current = currentProject();
  if (!current) return;
  try {
    const link = await createShareLink(current, view);
    try {
      await navigator.clipboard.writeText(link);
      toast(link.length > 6000
        ? 'Link skopiowany, ale jest długi (' + link.length + ' znaków). Niektóre komunikatory mogą go ucinać.'
        : view ? 'Link do podglądu skopiowany do schowka.' : 'Link do edycji skopiowany do schowka.');
    } catch {
      window.prompt('Skopiuj link z projektem:', link);
    }
  } catch {
    toast('Nie udało się utworzyć linku. Użyj Eksportuj, aby zapisać plik.');
  }
}
// A link carries the whole project in its fragment; opening it adds a copy to this browser's library.
async function openSharedLink() {
  if (!hasShareLink(location.hash)) return false;
  const hash = location.hash;
  window.history.replaceState(null, '', location.pathname + location.search);
  try {
    const shared = await readShareLink(hash);
    if (isViewLink(hash)) {
      // A preview link opens straight into the full-screen plan for looking; nothing is saved until the recipient edits
      // or clicks "Edytuj kopię" (F-21), and the recipient's own project stays the one opened next time (F-22).
      const loaded = await loadProject(shared, true, { save: false });
      if (loaded) enterPreview();
      return loaded;
    }
    if (!window.confirm('Ten link zawiera projekt „' + shared.name + '”. Wczytać go jako nową kopię w Twojej bibliotece?')) return false;
    return await loadProject(shared, true);
  } catch {
    toast('Nie można wczytać projektu z linku. Jest uszkodzony albo zbyt długi.');
    return false;
  }
}

async function loadProject(next, create = false, options) {
  await saveQueue;
  if (dirty && !window.confirm('Bieżący projekt ma niezapisane zmiany. Przejść do innego projektu?')) return false;
  return openProject(next, create, options);
}

// Shows a project without asking. `create` stores it as a new record; otherwise it is a record of the library and
// its revision is remembered, so a later save can tell when another tab saved in between. `save: false` (a preview)
// shows a new project without storing it or making it the active one.
function openProject(next, create = false, { save = true } = {}) {
  clearOptimization();
  knownRevision = create ? null : next.revision ?? '';
  project = validateProject(next);
  history.previous = [];
  history.next = [];
  history.current = JSON.stringify(project);
  history.group = undefined;
  historyButtons();
  dirty = create && save; showSaveState();
  syncInputs();
  setMode('inspect');
  view.fit(project.room);
  render();
  projectsDialog.close();
  if (!save) return true;
  if (create) queueSave();
  else setActive(project.id).catch(() => {});
  return true;
}

// Closing or reloading the tab while the project is not stored (a failed autosave) asks first (F-45).
// `dirty` is true only while a save is pending or after it failed, so normal work is not interrupted.
addEventListener('beforeunload', event => {
  if (!dirty || viewing) return;
  event.preventDefault();
  event.returnValue = '';
});

async function renderProjectList() {
  const list = $('#projectList');
  const error = $('#projectError');
  error.classList.remove('ok');
  list.replaceChildren();
  error.textContent = '';
  try {
    await saveQueue;
    const records = await listProjects();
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
      const duplicate = document.createElement('button');
      duplicate.textContent = 'Duplikuj';
      duplicate.addEventListener('click', () => loadProject({
        ...record, id: crypto.randomUUID(), name: record.name.slice(0, 70) + ' – kopia'
      }, true));
      const remove = document.createElement('button');
      remove.textContent = 'Usuń';
      remove.addEventListener('click', async () => {
        if (!window.confirm('Usunąć zapis projektu „' + record.name + '”?')) return;
        try {
          await saveQueue;
          await removeFromLibrary(record.id);
          if (record.id === project.id) {
            dirty = false; showSaveState();
            const remaining = await lastProject();
            await loadProject(remaining ?? newProject());
          }
          if (projectsDialog.open) await renderProjectList();
        }
        catch { error.textContent = 'Nie udało się usunąć projektu.'; }
      });
      row.append(text, open, duplicate, remove);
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
$('#newProject').addEventListener('click', () => loadProject(newProject(), true));
$('#saveAs').addEventListener('click', () => {
  const name = window.prompt('Nazwa nowej kopii projektu:', project.name);
  if (name?.trim()) loadProject({ ...project, id: crypto.randomUUID(), name: name.trim().slice(0, 80) }, true);
});
$('#exportLibrary').addEventListener('click', async () => {
  try {
    await saveQueue;
    const records = await listProjects();
    downloadJSON('floorplanner-kopia-' + new Date().toISOString().slice(0, 10) + '.json', { type: 'floorplanner-backup', version: 1, projects: records });
    toast('Wyeksportowano całą bibliotekę.');
  } catch { $('#projectError').classList.remove('ok'); $('#projectError').textContent = 'Nie udało się wyeksportować biblioteki.'; }
});
$('#persistLibrary').addEventListener('click', async () => {
  try {
    const persistent = await navigator.storage?.persist?.();
    $('#projectError').classList.toggle('ok', !!persistent);
    $('#projectError').textContent = persistent
      ? 'Przeglądarka przyznała trwałe przechowywanie danych.'
      : 'Przeglądarka nie przyznała trwałego przechowywania. Nadal możesz zapisywać i eksportować projekty.';
  } catch { $('#projectError').classList.remove('ok'); $('#projectError').textContent = 'Nie udało się wysłać prośby o trwały zapis.'; }
});
$('#import').addEventListener('click', () => $('#importFile').click());
$('#importFile').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  // Each failure gets its own message (F-15, F-16): a file that is too big, a file that is not a project, or a good
  // file that the browser could not store.
  const fail = message => {
    $('#projectError').classList.remove('ok');
    $('#projectError').textContent = message;
  };
  if (file.size > 20 * 1024 * 1024) return fail('Plik jest za duży (ponad 20 MB). Projekt z Planera podłogi zajmuje zwykle kilkadziesiąt kB.');
  let input, next;
  try {
    input = JSON.parse(await file.text());
    if (!(input?.type === 'floorplanner-backup' && input.version === 1)) next = validateProject(input);
  } catch {
    return fail('Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera podłogi.');
  }
  try {
    if (!next) {
      const count = await importLibrary(input.projects);
      await renderProjectList();
      toast('Dodano projekty z kopii: ' + count + '.');
      return;
    }
    next.id = crypto.randomUUID();
    if (await loadProject(next, true)) toast('Projekt wczytany do bieżącej biblioteki.');
  } catch (error) {
    // importLibrary validates every record before writing, so an invalid record in a backup is still a file problem.
    if (error instanceof DOMException || error?.name === 'ConflictError') {
      fail('Plik jest poprawny, ale przeglądarka nie mogła go zapisać (pamięć pełna albo zablokowana). Zwolnij miejsce lub wyłącz tryb prywatny i spróbuj ponownie.');
    } else {
      fail('Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera podłogi.');
    }
  }
});

// Light / dark theme: the choice is kept in this browser; without one the system setting decides (see index.html).
const themeKey = 'planer-podlogi:theme';
function applyTheme(theme, save = false) {
  const dark = theme === 'dark';
  const button = $('#theme');
  document.documentElement.dataset.theme = theme;
  button.dataset.icon = dark ? 'sun' : 'moon';
  button.dataset.tip = dark ? 'Przełącz na jasny motyw' : 'Przełącz na ciemny motyw';
  button.setAttribute('aria-label', button.dataset.tip);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#161920' : '#f3f4f7');
  showIcons();
  if (!save) return;
  try { localStorage.setItem(themeKey, theme); } catch { /* storage unavailable: the choice lasts until reload */ }
}
$('#theme').addEventListener('click', () => applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true));

createTooltips();
createCollapsibleCards();
alignTopbarWithSidebar();
showIcons();
applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
syncInputs();
view.fit(project.room);
render();
setMode('inspect');
historyButtons();
// First visit: the guide opens once (unless a shared link was opened); the example hint follows it.
const guideKey = 'planer-podlogi:guide-seen';
// The flag is also kept in IndexedDB: with localStorage full the write fails, and the guide would open on every start (F-43).
async function guideSeen() {
  try { if (localStorage.getItem(guideKey)) return true; } catch { return true; }
  try { return Boolean(await getSetting(guideKey)); } catch { return false; }
}
let firstRun = false;
const guide = createGuide(() => {
  try { localStorage.setItem(guideKey, '1'); } catch { /* ignore */ }
  setSetting(guideKey, true).catch(() => { /* the library may be unavailable: then only localStorage remembers it */ });
  if (firstRun) { firstRun = false; showWelcome(); }
});
$('#openGuide').addEventListener('click', () => guide.open());
const sharedStart = hasShareLink(location.hash);
openSharedLink().then(opened => opened || lastProject().then(last => {
  if (!last) { firstRun = true; return; }
  // "Poddasze" was the old automatic project name; show it as the current default.
  if (savedRevision === 0 && !dirty) return loadProject(last.name === 'Poddasze' ? { ...last, name: 'Pokój' } : last);
})).catch(() => toast('Biblioteka lokalna niedostępna. Możesz nadal eksportować projekty.')).finally(async () => {
  if (!sharedStart && !await guideSeen()) guide.open();
  else if (firstRun && !viewing) { firstRun = false; showWelcome(); }
});
// A link pasted into the address bar of an open tab changes only the fragment: the page is not reloaded (F-25).
window.addEventListener('hashchange', () => { if (hasShareLink(location.hash)) openSharedLink(); });
