import {
  PDFDocument, clip, closePath, endPath, fill, fillAndStroke, lineTo, LineJoinStyle, moveTo, popGraphicsState,
  pushGraphicsState, rectangle, rgb, setDashPattern, setFillingColor, setLineJoin, setLineWidth, setStrokingColor, stroke, degrees
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import regularUrl from './fonts/Roboto-Regular.ttf?url';
import boldUrl from './fonts/Roboto-Bold.ttf?url';
import { bounds } from './geometry.js';
import { cutFigure, fmt } from './mounting.js';

const A4 = [595.28, 841.89];
const PORTRAIT = A4, LANDSCAPE = [A4[1], A4[0]];
const MARGIN = 36, FOOTER = 34, HEADER = 50;
const hex = value => rgb(...[1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255));
const color = {
  ink: hex('#172436'), muted: hex('#5d6878'), line: hex('#526074'), faint: hex('#c9d0da'),
  floor: hex('#eef0f4'), piece: hex('#e9cda6'), cut: hex('#f0a35e'), done: hex('#9fd3b8'),
  figure: hex('#dce5ef'), removed: hex('#f7dada'), mark: hex('#d64545')
};

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Nie udało się pobrać czcionki do PDF.');
  return new Uint8Array(await response.arrayBuffer());
}

// Maps world millimetres (y down) onto a page rectangle (PDF points, y up), centred and scaled to fit.
function viewport(box, area) {
  const width = box.right - box.left, height = box.bottom - box.top;
  const scale = Math.min(area.w / width, area.h / height);
  const x0 = area.x + (area.w - width * scale) / 2, y0 = area.y + area.h - (area.h - height * scale) / 2;
  const map = (x, y) => [x0 + (x - box.left) * scale, y0 - (y - box.top) * scale];
  map.scale = scale;
  return map;
}

function polygon(page, rings, map, { fillColor, strokeColor, width = .5, dash = [] }) {
  const operations = [pushGraphicsState()];
  if (fillColor) operations.push(setFillingColor(fillColor));
  if (strokeColor) operations.push(setStrokingColor(strokeColor), setLineWidth(width), setLineJoin(LineJoinStyle.Round));
  operations.push(setDashPattern(dash, 0));
  for (const ring of rings) {
    ring.forEach(([x, y], i) => {
      const [px, py] = map(x, y);
      operations.push(i ? lineTo(px, py) : moveTo(px, py));
    });
    operations.push(closePath());
  }
  operations.push(fillColor && strokeColor ? fillAndStroke() : fillColor ? fill() : stroke(), popGraphicsState());
  page.pushOperators(...operations);
}

function withClip(page, area, draw) {
  page.pushOperators(pushGraphicsState(), rectangle(area.x, area.y, area.w, area.h), clip(), endPath());
  draw();
  page.pushOperators(popGraphicsState());
}

function shrink(font, text, size, maxWidth, min = 6) {
  const width = font.widthOfTextAtSize(text, size);
  return width <= maxWidth ? size : Math.max(min, size * maxWidth / width);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 1;
}

// scope 'full': plan, zoomed fragments and the cut cards. scope 'plan': only the plan pages (no cards).
export async function buildInstructionPdf({ project, items, visible, done, start, grout, mode, scope = 'full' }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const [regular, bold] = await Promise.all([load(regularUrl), load(boldUrl)]).then(([r, b]) =>
    Promise.all([pdf.embedFont(r, { subset: true }), pdf.embedFont(b, { subset: true })]));
  const date = new Date().toLocaleDateString('pl-PL');
  const room = project.room;
  const roomBox = bounds(room);
  const cuts = items.filter(piece => piece.cut);
  const doneCount = items.filter(piece => done.has(piece.number)).length;
  pdf.setTitle('Instrukcja montażu · ' + project.name);
  pdf.setCreator('Planer podłogi');
  pdf.setProducer('Planer podłogi');
  pdf.setCreationDate(new Date());

  const text = (page, value, x, y, { font = regular, size = 9, fill: textColor = color.ink, anchor = 'start', rotate } = {}) => {
    const width = font.widthOfTextAtSize(value, size);
    const shift = anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0;
    page.drawText(value, { x: rotate ? x : x - shift, y: rotate ? y - shift : y, size, font, color: textColor, rotate });
  };
  const addPage = size => pdf.addPage(size);

  function heading(page, title, subtitle) {
    const [width, height] = [page.getWidth(), page.getHeight()];
    text(page, title, MARGIN, height - MARGIN - 14, { font: bold, size: 18 });
    if (subtitle) text(page, subtitle, MARGIN, height - MARGIN - 32, { size: 9, fill: color.muted });
    return { width, height };
  }

  function drawNumber(page, piece, map, window) {
    const [a, b] = [map(piece.worldBox.left, piece.worldBox.top), map(piece.worldBox.right, piece.worldBox.bottom)];
    let x1 = Math.min(a[0], b[0]), x2 = Math.max(a[0], b[0]), y1 = Math.min(a[1], b[1]), y2 = Math.max(a[1], b[1]);
    const full = (x2 - x1) * (y2 - y1);
    if (window) {
      x1 = Math.max(x1, window.x); x2 = Math.min(x2, window.x + window.w);
      y1 = Math.max(y1, window.y); y2 = Math.min(y2, window.y + window.h);
      if (x2 <= x1 || y2 <= y1 || (x2 - x1) * (y2 - y1) < full * .3) return;
    }
    const label = String(piece.number);
    const size = Math.min((y2 - y1) * .62, (x2 - x1) * .92 / (label.length * .58), 9);
    if (size < 3.2) return;
    text(page, label, (x1 + x2) / 2, (y1 + y2) / 2 - size * .35, { size, anchor: 'middle' });
  }

  function drawFloor(page, map, window) {
    const draw = () => {
      polygon(page, [room], map, { fillColor: color.floor, strokeColor: color.line, width: 1.2 });
      for (const piece of items) {
        if (window && !intersects(piece.worldBox, window.world)) continue;
        polygon(page, piece.world, map, {
          fillColor: done.has(piece.number) ? color.done : piece.cut ? color.cut : color.piece,
          strokeColor: color.line, width: .3
        });
      }
    };
    if (window) withClip(page, window.page, draw);
    else draw();
  }

  const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

  // Page 1: the whole floor plan on a landscape A4 page.
  const overview = addPage(LANDSCAPE);
  const { width: lw, height: lh } = heading(overview, scope === 'plan' ? 'Rzut z numeracją elementów' : 'Instrukcja montażu', [
    project.name, items.length + ' elementów', 'docinki: ' + cuts.length, 'zamontowano: ' + doneCount
  ].join(' · '));
  const planArea = { x: MARGIN + 16, y: FOOTER + 36, w: lw - 2 * MARGIN - 16, h: lh - MARGIN - HEADER - FOOTER - 40 };
  const overviewMap = viewport(roomBox, planArea);
  drawFloor(overview, overviewMap);
  for (const piece of items) drawNumber(overview, piece, overviewMap);
  const [startX, startY] = overviewMap(...start);
  overview.drawCircle({ x: startX, y: startY, size: 4, borderColor: color.mark, borderWidth: 1.5, color: rgb(1, 1, 1) });
  text(overview, 'Start', startX + 7, startY - 3, { font: bold, size: 8, fill: color.mark });
  const [planLeft, planTop] = overviewMap(roomBox.left, roomBox.top), [planRight, planBottom] = overviewMap(roomBox.right, roomBox.bottom);
  text(overview, fmt(roomBox.right - roomBox.left) + ' mm', (planLeft + planRight) / 2, planBottom - 14, { size: 8, anchor: 'middle', fill: color.muted });
  text(overview, fmt(roomBox.bottom - roomBox.top) + ' mm', planLeft - 8, (planTop + planBottom) / 2, { size: 8, anchor: 'middle', fill: color.muted, rotate: degrees(90) });
  let legendX = MARGIN;
  const legendY = FOOTER + 6;
  for (const [fillColor, label] of [[color.piece, 'element'], [color.cut, 'docinek'], ...(doneCount ? [[color.done, 'zamontowany']] : [])]) {
    overview.drawRectangle({ x: legendX, y: legendY, width: 10, height: 7, color: fillColor, borderColor: color.line, borderWidth: .4 });
    text(overview, label, legendX + 14, legendY, { size: 8 });
    legendX += 22 + regular.widthOfTextAtSize(label, 8);
  }
  text(overview, 'Numeracja: rzędami od punktu startowego. Kolejność zatrzaskiwania sprawdź w instrukcji producenta.', legendX + 10, legendY, { size: 8, fill: color.muted });

  // Detail pages: zoomed parts of the plan when numbers on page 1 would be too small.
  const shortSides = items.map(piece => Math.min(piece.worldBox.right - piece.worldBox.left, piece.worldBox.bottom - piece.worldBox.top));
  const typical = median(shortSides);
  const roomWidth = roomBox.right - roomBox.left, roomHeight = roomBox.bottom - roomBox.top;
  const detailArea = { x: MARGIN, y: FOOTER + 6, w: lw - 2 * MARGIN, h: lh - MARGIN - HEADER - FOOTER - 10 };
  let grid = null;
  if (overviewMap.scale * typical < 14) {
    let target = 18 / typical;
    for (;;) {
      const cols = Math.max(1, Math.ceil(roomWidth * target / detailArea.w - 1e-6));
      const rows = Math.max(1, Math.ceil(roomHeight * target / detailArea.h - 1e-6));
      if (cols * rows <= 20 || target < overviewMap.scale * 1.05) { grid = { cols, rows }; break; }
      target *= .9;
    }
    if (grid.cols * grid.rows === 1) grid = null;
  }
  if (grid) {
    const sections = [];
    for (let row = 0; row < grid.rows; row++) for (let col = 0; col < grid.cols; col++) {
      const world = {
        left: roomBox.left + roomWidth * col / grid.cols, right: roomBox.left + roomWidth * (col + 1) / grid.cols,
        top: roomBox.top + roomHeight * row / grid.rows, bottom: roomBox.top + roomHeight * (row + 1) / grid.rows
      };
      if (items.some(piece => intersects(piece.worldBox, world))) sections.push({ col, row, world });
    }
    sections.forEach(({ col, row, world }, index) => {
      const page = addPage(LANDSCAPE);
      heading(page, 'Fragment rzutu ' + (index + 1) + ' z ' + sections.length,
        'kolumna ' + (col + 1) + ' z ' + grid.cols + ' · rząd ' + (row + 1) + ' z ' + grid.rows
        + ' · numery elementów przy krawędzi fragmentu mogą powtarzać się na sąsiednim fragmencie');
      const map = viewport(world, detailArea);
      const [x1, y1] = map(world.left, world.top), [x2, y2] = map(world.right, world.bottom);
      const window = { page: { x: x1, y: y2, w: x2 - x1, h: y1 - y2 }, world };
      drawFloor(page, map, window);
      for (const piece of items) if (intersects(piece.worldBox, world)) drawNumber(page, piece, map, window.page);
      // Locator: where this fragment sits in the whole room.
      const locator = { x: lw - MARGIN - 96, y: lh - MARGIN - 44, w: 96, h: 44 };
      const small = viewport(roomBox, locator);
      polygon(page, [room], small, { fillColor: color.floor, strokeColor: color.line, width: .6 });
      const [sx1, sy1] = small(world.left, world.top), [sx2, sy2] = small(world.right, world.bottom);
      page.drawRectangle({ x: sx1, y: sy2, width: sx2 - sx1, height: sy1 - sy2, borderColor: color.mark, borderWidth: 1.2 });
    });
  }

  // Cards: one per piece with dimensions, the removed part and its location in the room.
  if (scope === 'full' && visible.length) {
    const columns = 3, gap = 10, cardHeight = 168;
    const cardWidth = (PORTRAIT[0] - 2 * MARGIN - gap * (columns - 1)) / columns;
    const title = mode === 'cuts' ? 'Docinki do wykonania' : mode === 'remaining' ? 'Pozostałe elementy' : 'Wszystkie elementy';
    let page, top, column = 0, first = true;
    const newPage = () => {
      page = addPage(PORTRAIT);
      if (first) {
        heading(page, title, visible.length + ' szt. · wymiary w mm · różowy kontur: odcinana część · mapka: położenie w pomieszczeniu');
        top = PORTRAIT[1] - MARGIN - HEADER;
      } else {
        text(page, title + ' (ciąg dalszy)', MARGIN, PORTRAIT[1] - MARGIN - 8, { font: bold, size: 11 });
        top = PORTRAIT[1] - MARGIN - 24;
      }
      first = false;
      column = 0;
    };
    newPage();
    for (const piece of visible) {
      if (top - cardHeight < FOOTER + 6) newPage();
      const left = MARGIN + column * (cardWidth + gap);
      const figure = cutFigure(piece, grout);
      page.drawRectangle({ x: left, y: top - cardHeight, width: cardWidth, height: cardHeight, borderColor: color.faint, borderWidth: .8 });
      const heading1 = '#' + piece.number + ' · ' + fmt(piece.length) + ' × ' + fmt(piece.width) + ' mm';
      text(page, heading1, left + 8, top - 17, { font: bold, size: shrink(bold, heading1, 10.5, cardWidth - 36) });
      text(page, 'rząd ' + piece.rowNumber, left + 8, top - 29, { size: 8, fill: color.muted });
      if (figure.note) text(page, figure.note, left + 8, top - 40, { size: shrink(regular, figure.note, 7.5, cardWidth - 16, 5.5), fill: color.muted });
      // Tick box for marking the piece as mounted on paper or on screen.
      const box = { x: left + cardWidth - 20, y: top - 18, size: 11 };
      page.drawRectangle({ x: box.x, y: box.y, width: box.size, height: box.size, borderColor: color.line, borderWidth: .8, color: done.has(piece.number) ? color.done : undefined });
      if (done.has(piece.number)) {
        page.drawLine({ start: { x: box.x + 2, y: box.y + 5.5 }, end: { x: box.x + 4.6, y: box.y + 2.6 }, thickness: 1.2, color: color.ink });
        page.drawLine({ start: { x: box.x + 4.6, y: box.y + 2.6 }, end: { x: box.x + 9.2, y: box.y + 8.6 }, thickness: 1.2, color: color.ink });
      }
      // Cut drawing.
      // Leave room beside the drawing for the widest label on each side, so no label crosses the card border.
      const sideWidth = ax => Math.max(0, ...figure.labels.filter(label => label.ax === ax).map(label => regular.widthOfTextAtSize(label.text, 7))) + 3.5;
      const leftMargin = Math.max(22, sideWidth('end')), rightMargin = Math.max(22, sideWidth('start'));
      const map = viewport(figure.box, { x: left + 8 + leftMargin, y: top - 111, w: cardWidth - 16 - leftMargin - rightMargin, h: 54 });
      if (piece.cut) polygon(page, [figure.ghost], map, { fillColor: color.removed, strokeColor: color.muted, width: .6, dash: [2.5, 2] });
      polygon(page, figure.outline, map, { fillColor: color.figure, strokeColor: color.ink, width: .9 });
      for (const label of figure.labels) {
        const [px, py] = map(label.x, label.y);
        const size = 7, offset = 3.5, width = regular.widthOfTextAtSize(label.text, size);
        const x = label.ax === 'start' ? px + offset : label.ax === 'end' ? px - offset - width : px - width / 2;
        const y = label.ay === 'above' ? py + offset : label.ay === 'below' ? py - offset - size * .72 : py - size * .35;
        text(page, label.text, x, y, { size });
      }
      // Location in the room.
      const locator = { x: left + 8, y: top - cardHeight + 8, w: 64, h: 36 };
      const small = viewport(roomBox, locator);
      polygon(page, [room], small, { fillColor: color.floor, strokeColor: color.line, width: .6 });
      polygon(page, piece.world, small, { fillColor: color.mark });
      const [cx, cy] = small((piece.worldBox.left + piece.worldBox.right) / 2, (piece.worldBox.top + piece.worldBox.bottom) / 2);
      page.drawCircle({ x: cx, y: cy, size: 3.2, borderColor: color.mark, borderWidth: 1 });
      text(page, 'Położenie', left + 80, top - cardHeight + 30, { size: 7, fill: color.muted });
      text(page, 'w pomieszczeniu', left + 80, top - cardHeight + 21, { size: 7, fill: color.muted });

      column++;
      if (column === columns) { column = 0; top -= cardHeight + gap; }
    }
  }

  // Footer with page numbers on every page.
  const pages = pdf.getPages();
  pages.forEach((page, index) => {
    const width = page.getWidth();
    page.drawLine({ start: { x: MARGIN, y: FOOTER - 6 }, end: { x: width - MARGIN, y: FOOTER - 6 }, thickness: .5, color: color.faint });
    text(page, project.name + ' · instrukcja montażu', MARGIN, FOOTER - 18, { size: 8, fill: color.muted });
    text(page, date + ' · strona ' + (index + 1) + ' z ' + pages.length, width - MARGIN, FOOTER - 18, { size: 8, fill: color.muted, anchor: 'end' });
  });

  return pdf.save();
}
