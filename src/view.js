import { bounds } from './geometry.js';
import { furniture, jointPolygon } from './planning.js';
import { grainDefs, grainFor } from './procedural.js';

const svgNS = 'http://www.w3.org/2000/svg';
const wood = ['#d3aa7c', '#dabb95', '#cda278', '#e3c39c', '#d4b28b', '#d1a878', '#dfb88a', '#cda983', '#e3c5a5'];
const ceramic = ['#e6dcc8', '#ebe2d0', '#e0d4bd', '#e4d9c4', '#e8dfcb', '#ddd0b8', '#e3d8c2', '#eee6d5', '#dfd3bb'];
const integers = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 });
const WALL_THICKNESS = 100; // mm (10 cm)
export const rounded = number => integers.format(number);
export const measured = number => decimal.format(number);

function node(tag, attributes = {}) {
  const element = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
}

// Clip region covering everything outside the room, so a stroke centred on a wall edge shows only its outer half.
function outsideClip(id, room) {
  const { left, top, right, bottom } = bounds(room);
  const margin = WALL_THICKNESS * 4;
  const frame = 'M' + [left - margin, top - margin] + 'H' + (right + margin) + 'V' + (bottom + margin) + 'H' + (left - margin) + 'Z';
  const clip = node('clipPath', { id });
  clip.append(node('path', { d: frame + pathFor([room]), 'clip-rule': 'evenodd' }));
  return clip;
}

function pathFor(rings) {
  return rings.map(ring => 'M' + ring.map(([x, y]) => x.toFixed(3) + ',' + y.toFixed(3)).join('L') + 'Z').join('');
}

export function createPlanView(svg) {
  const layer = name => svg.querySelector('#' + name + 'Layer');
  const grid = svg.querySelector('#gridSurface');
  const scale = document.querySelector('#scale');
  const zoomTools = document.querySelector('#zoomTools');
  let box, zoom = 1, translate = [0, 0], unit = 1;
  let project, pieces = [], active = null, selectedSlope, planning;
  let measurement = { points: [], cursor: null };

  function drawPlanning() {
    if (!planning) return;
    const [marks, start, pending, symmetry, guide, mountStart] = planning;
    const overlay = document.createDocumentFragment();
    const text = ([x, y], label) => {
      const element = node('text', { x, y, 'font-size': 12 * unit, 'stroke-width': 3 * unit, class: 'planning-label' });
      element.textContent = label;
      overlay.append(element);
    };
    let rulers = 0;
    for (const mark of marks) {
      const [a, b] = mark.points;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Measurement lines often meet at one corner, so their labels sit at different points along each line.
      const at = mark.type === 'ruler' ? .3 + (rulers++ % 5) * .1 : .5;
      const midpoint = [a[0] + (b[0] - a[0]) * at, a[1] + (b[1] - a[1]) * at - 7 * unit];
      if (mark.type === 'zone') {
        overlay.append(node('path', { d: pathFor([mark.points]), class: 'planning-zone' }));
        text([a[0] + 8 * unit, a[1] + 14 * unit], mark.label);
      } else if (mark.type === 'joint' || furniture.includes(mark.type)) {
        overlay.append(node('path', { d: pathFor([jointPolygon(mark)]), class: 'planning-' + (mark.type === 'joint' ? 'joint' : 'furniture') }));
        text(midpoint, mark.label + (mark.type === 'joint' ? ' · ' + mark.width + ' mm' : ''));
      } else {
        overlay.append(node('path', { d: 'M' + a + 'L' + b, class: 'planning-line planning-' + mark.type }));
        if (mark.type === 'door') {
          const end = [a[0] - (b[1] - a[1]), a[1] + b[0] - a[0]];
          overlay.append(node('path', { d: 'M' + a + 'L' + end + 'A' + length + ',' + length + ' 0 0 0 ' + b, class: 'planning-line planning-swing' }));
        }
        text(midpoint, mark.label + (mark.type === 'laser' ? '' : ' · ' + measured(length) + ' mm'));
      }
    }
    if (pending) {
      overlay.append(node('polyline', { points: pending.map(point => point.join(',')).join(' '), class: 'draft-line' }));
      pending.forEach(([x, y]) => overlay.append(node('circle', { cx: x, cy: y, r: 4 * unit, class: 'draft-point' })));
    }
    if (guide) {
      const { wall, point, footprint } = guide;
      overlay.append(node('path', { d: 'M' + wall.start + 'L' + wall.end, class: 'planning-line planning-opening-wall' }));
      if (footprint) overlay.append(node('path', { d: 'M' + footprint[0] + 'L' + footprint[1], class: 'planning-line planning-opening-ghost' }));
      overlay.append(node('circle', { cx: point[0], cy: point[1], r: 5 * unit, class: 'draft-point' }));
    }
    if (start) {
      overlay.append(node('circle', { cx: start[0], cy: start[1], r: 5 * unit, class: 'draft-point' }));
      text([start[0] + 9 * unit, start[1] - 8 * unit], 'Start');
    }
    if (mountStart) {
      overlay.append(node('circle', { cx: mountStart[0], cy: mountStart[1], r: 7 * unit, class: 'mount-start-marker' }));
      text([mountStart[0] + 11 * unit, mountStart[1] - 10 * unit], 'Start montażu');
    }
    for (const i of symmetry) {
      const a = project.room[i], b = project.room[(i + 1) % project.room.length];
      if (a) overlay.append(node('path', { d: 'M' + a + 'L' + b, class: 'planning-line planning-symmetry' }));
    }
    layer('planning').replaceChildren(overlay);
  }

  // "Skos 1", "Skos 2"... in the middle of each slope; the numbering matches the slope editor.
  function drawSlopeLabels() {
    const group = layer('slope').querySelector('.slope-labels');
    if (!group || !project) return;
    group.replaceChildren(...project.slopes.map((ring, i) => {
      const { left, top, right, bottom } = bounds(ring);
      const label = node('text', {
        x: (left + right) / 2, y: (top + bottom) / 2, 'font-size': 12 * unit, 'stroke-width': 3 * unit,
        'text-anchor': 'middle', 'dominant-baseline': 'central', class: 'planning-label slope-label'
      });
      label.textContent = 'Skos ' + (i + 1);
      return label;
    }));
  }

  function drawSlopeSelection() {
    const overlay = layer('slopeEdit');
    if (!selectedSlope) { overlay.replaceChildren(); return; }
    overlay.replaceChildren(
      node('path', { d: pathFor([selectedSlope]), class: 'slope-selection', 'clip-path': 'url(#roomClip)' }),
      ...selectedSlope.map(([x, y], i) => node('circle', {
        cx: x, cy: y, r: 7 * unit, class: 'slope-handle', 'data-slope-vertex': i
      }))
    );
  }

  function drawDimensions(room = project?.room, activeVertex = null, activeWall) {
    if (!project || !box) return;
    const dimensions = document.createDocumentFragment();
    const orientation = room.reduce((sum, p, i) => {
      const q = room[(i + 1) % room.length];
      return sum + p[0] * q[1] - p[1] * q[0];
    }, 0) > 0 ? 1 : -1;
    for (let i = 0; i < room.length; i++) {
      const [x, y] = room[i];
      const [x2, y2] = room[(i + 1) % room.length];
      const length = Math.hypot(x2 - x, y2 - y);
      const active = i === activeWall || i === activeVertex || (i + 1) % room.length === activeVertex;
      if (!length || (!active && length < unit * 52)) continue;
      const ox = (y2 - y) * orientation / length * unit;
      const oy = (x - x2) * orientation / length * unit;
      const ax = x + ox * 17, ay = y + oy * 17, bx = x2 + ox * 17, by = y2 + oy * 17;
      const lines = 'M' + [x + ox * 5, y + oy * 5] + 'L' + [ax + ox * 4, ay + oy * 4]
        + 'M' + [x2 + ox * 5, y2 + oy * 5] + 'L' + [bx + ox * 4, by + oy * 4]
        + 'M' + [ax, ay] + 'L' + [bx, by];
      dimensions.append(node('path', { d: lines, class: active ? 'dimension-line dimension-active' : 'dimension-line' }));
      const cx = (ax + bx) / 2 + ox * 10, cy = (ay + by) / 2 + oy * 10;
      let angle = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      const label = node('text', { x: cx, y: cy, 'font-size': 11 * unit, class: active ? 'dimension-active' : '', transform: 'rotate(' + angle + ' ' + cx + ' ' + cy + ')' });
      label.textContent = measured(length) + ' mm';
      dimensions.append(label);
    }
    layer('dimension').replaceChildren(dimensions);
  }

  function updateView() {
    if (!box || !svg.clientWidth || !svg.clientHeight) return;
    const spanX = Math.max(box.right - box.left, 400), spanY = Math.max(box.bottom - box.top, 400);
    const availableX = Math.max(100, svg.clientWidth - Math.min(150, svg.clientWidth * 0.26));
    // The floating zoom buttons sit over the bottom edge of the plan. The room is centred, so the margin at the bottom
    // must be as tall as the buttons, or a wide room puts its corner under them (F-74).
    const tools = zoomTools?.getBoundingClientRect(), frame = svg.getBoundingClientRect();
    const toolsHeight = tools?.height > 0 ? Math.max(0, frame.bottom - tools.top) + 8 : 0;
    const reserveY = Math.max(Math.min(120, svg.clientHeight * 0.25), Math.min(2 * toolsHeight, svg.clientHeight * 0.5));
    const availableY = Math.max(100, svg.clientHeight - reserveY);
    const base = Math.max(spanX / availableX, spanY / availableY);
    unit = base / zoom;
    const w = svg.clientWidth * unit, h = svg.clientHeight * unit;
    const x = (box.left + box.right - w) / 2 + translate[0];
    const y = (box.top + box.bottom - h) / 2 + translate[1];
    svg.setAttribute('viewBox', [x, y, w, h].join(' '));
    for (const [key, value] of Object.entries({ x, y, width: w, height: h })) grid.setAttribute(key, value);
    const bar = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].find(size => size >= 48 * unit) ?? 50000;
    scale.style.setProperty('--scale-width', bar / unit + 'px');
    scale.textContent = rounded(bar) + ' mm';
    drawDimensions();
    drawSlopeSelection();
    drawSlopeLabels();
    drawPlanning();
    renderMeasure();
  }

  // The ruler tool: a line between two points with its length and the horizontal and vertical parts. Never part of the project.
  function renderMeasure() {
    const { points, cursor } = measurement;
    const a = points[0], b = points[1] ?? (points.length === 1 ? cursor : null);
    const marks = [];
    if (a) marks.push(node('circle', { cx: a[0], cy: a[1], r: 5 * unit, class: 'measure-point' }));
    if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
      const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
      marks.push(node('path', { d: 'M' + a + 'L' + [b[0], a[1]] + 'L' + b, class: 'measure-axis' }));
      marks.push(node('path', { d: 'M' + a + 'L' + b, class: 'measure-line' }));
      marks.push(node('circle', { cx: b[0], cy: b[1], r: 5 * unit, class: 'measure-point' }));
      const text = (x, y, size, value, name, anchor) => {
        const label = node('text', { x, y, 'font-size': size * unit, 'stroke-width': 4 * unit, class: name });
        if (anchor) label.style.textAnchor = anchor;
        label.textContent = value;
        marks.push(label);
      };
      text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 12 * unit, 14, measured(Math.hypot(dx, dy)) + ' mm', 'measure-label');
      if (dx > 40 * unit && dy > 40 * unit) {
        text((a[0] + b[0]) / 2, a[1] + (b[1] > a[1] ? -8 : 18) * unit, 11, measured(dx) + ' mm', 'measure-axis-label');
        text(b[0] + (b[0] > a[0] ? 8 : -8) * unit, (a[1] + b[1]) / 2, 11, measured(dy) + ' mm', 'measure-axis-label', b[0] > a[0] ? 'start' : 'end');
      }
    }
    layer('measure').replaceChildren(...marks);
  }

  new ResizeObserver(updateView).observe(svg);

  return {
    get unit() { return unit; },
    drawPlanning(marks, start, pending, symmetry, guide, mountStart) {
      planning = [marks, start, pending, symmetry, guide, mountStart];
      drawPlanning();
    },
    drawPriorities(room, priorities) {
      // Highlight covers the full wall thickness, outside the floor outline (same area as the wall body).
      layer('priority').replaceChildren(
        outsideClip('priorityOutsideClip', room),
        ...priorities.map(i => node('path', {
          d: 'M' + room[i] + 'L' + room[(i + 1) % room.length], class: 'priority-edge',
          'stroke-width': WALL_THICKNESS * 2, 'clip-path': 'url(#priorityOutsideClip)'
        }))
      );
    },
    selectSlope(ring) {
      selectedSlope = ring;
      drawSlopeSelection();
    },
    fit(room) {
      box = bounds(room);
      zoom = 1;
      translate = [0, 0];
      updateView();
    },
    zoom(factor) {
      zoom = Math.max(0.35, Math.min(12, zoom * factor));
      updateView();
    },
    pan(dx, dy) {
      translate = [translate[0] - dx * unit, translate[1] - dy * unit];
      updateView();
    },
    drawMeasure(points = [], cursor = null) {
      measurement = { points, cursor };
      renderMeasure();
    },
    point(event) {
      return new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    },
    drawRoom(nextProject) {
      project = nextProject;
      const room = pathFor([project.room]);
      layer('room').replaceChildren(node('path', { d: room, class: 'subfloor' }));
      // Walls are WALL_THICKNESS thick and sit outside the floor outline, so the floor area stays unchanged.
      const walls = [
        outsideClip('wallOutsideClip', project.room),
        node('path', {
          d: room, class: 'wall-body', 'stroke-width': WALL_THICKNESS * 2, 'clip-path': 'url(#wallOutsideClip)'
        }),
        node('path', { d: room, class: 'wall-outline' })
      ];
      const clip = node('clipPath', { id: 'roomClip' });
      clip.append(node('path', { d: room }));
      const slopes = node('g', { 'clip-path': 'url(#roomClip)' });
      project.slopes.forEach((ring, i) => slopes.append(node('path', { d: pathFor([ring]), class: 'slope-shape', 'data-slope': i })));
      layer('slope').replaceChildren(clip, slopes, node('g', { class: 'slope-labels' }));
      drawSlopeLabels();
      const obstaclePaths = project.obstacles.map((ring, i) => node('path', { d: pathFor([ring]), class: 'obstacle-shape', 'data-obstacle': i }));
      layer('wall').replaceChildren(...walls, ...obstaclePaths);
      drawDimensions();
    },
    drawObstaclePreview(index, obstacle, measure, invalid = false) {
      const obstaclePath = layer('wall').querySelector('[data-obstacle="' + index + '"]');
      if (!obstaclePath) return;
      obstaclePath.setAttribute('d', pathFor([obstacle]));
      obstaclePath.classList.toggle('obstacle-invalid', invalid);
      if (!measure?.from || measure.distance < unit * 7) {
        layer('clearance').replaceChildren();
        return;
      }
      const [x1, y1] = measure.from, [x2, y2] = measure.to;
      const line = node('path', { d: 'M' + [x1, y1] + 'L' + [x2, y2], class: 'clearance-line' });
      const label = node('text', {
        x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 7 * unit,
        'font-size': 12 * unit, 'stroke-width': 3 * unit, class: 'draft-measure'
      });
      label.textContent = measured(measure.distance) + ' mm';
      layer('clearance').replaceChildren(line, label);
    },
    clearObstacleMeasure() {
      layer('clearance').replaceChildren();
    },
    drawPanels(layout, tiles = false, { flat = false } = {}) {
      pieces = layout.pieces;
      active = null;
      const mirror = layout.mirrorX == null ? '' : 'translate(' + 2 * layout.mirrorX + ' 0) scale(-1 1) ';
      const group = node('g', { transform: mirror + 'rotate(' + layout.rotation + ')' });
      // Drawn wood and ceramic: every piece gets a clipped drawing under its (transparent) outline.
      // Pieces with a warning keep the flat warning colour. While the layout is dragged (lat) nothing is drawn, to stay smooth.
      const clips = node('defs');
      pieces.forEach((piece, i) => {
        const d = pathFor(piece.polygon);
        const grain = !flat && !piece.reasons.length && grainFor(piece, tiles, 'clip' + i);
        if (grain) {
          const clip = node('clipPath', { id: 'clip' + i });
          clip.append(node('path', { d, 'fill-rule': 'evenodd' }));
          clips.append(clip);
          group.append(grain);
        }
        group.append(node('path', {
          d, 'fill-rule': 'evenodd',
          class: 'board' + (tiles ? ' tile' : '') + (grain ? ' textured' : '') + (piece.reasons.length ? ' board-warning' : piece.cut ? ' board-cut' : ''),
          fill: (tiles ? ceramic : wood)[piece.shade], 'data-piece': i
        }));
      });
      group.prepend(grainDefs(), clips);
      layer('panel').replaceChildren(group);
    },
    drawEditing(mode, draft, cursor, editedShapes, activeVertex = null, activeWall) {
      const marks = [];
      drawDimensions(editedShapes?.[0], activeVertex, activeWall);
      if (draft) {
        const points = cursor ? [...draft.points, cursor] : draft.points;
        if (points.length) marks.push(node('polyline', { points: points.map(point => point.join(',')).join(' '), class: 'draft-line' }));
        for (const [x, y] of draft.points) marks.push(node('circle', { cx: x, cy: y, r: 4 * unit, class: 'draft-point' }));
        const last = draft.points.at(-1);
        if (last && cursor) {
          const length = Math.hypot(cursor[0] - last[0], cursor[1] - last[1]);
          if (length) {
            const label = node('text', {
              x: (cursor[0] + last[0]) / 2,
              y: (cursor[1] + last[1]) / 2 - 12 * unit,
              'font-size': 12 * unit, 'stroke-width': 3 * unit, class: 'draft-measure'
            });
            label.textContent = measured(length) + ' mm';
            marks.push(label);
          }
        }
      } else if (mode === 'edit') {
        const shapes = editedShapes ?? [project.room, ...project.obstacles];
        shapes.forEach((ring, shape) => {
          marks.push(node('path', { d: pathFor([ring]), class: 'draft-line' }));
          ring.forEach(([x, y], i) => marks.push(node('circle', {
            cx: x, cy: y, r: 6 * unit, class: 'vertex', 'data-shape': shape, 'data-vertex': i
          })));
        });
      }
      layer('edit').replaceChildren(...marks);
    },
    inspect(target) {
      active?.classList.remove('inspected');
      active = target?.matches('[data-piece]') ? target : null;
      active?.classList.add('inspected');
      return active ? pieces[Number(active.dataset.piece)] : null;
    }
  };
}
