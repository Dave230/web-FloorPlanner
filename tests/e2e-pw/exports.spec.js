// P5a audit: the file exports of the installation dialog (PDF, CSV, SVG), driven in the built app (desktop-1440x900).
// PDFs are read back on the Node side with pdf.js. Downloaded files and rendered PDF pages are written to
// floorplanner-audit/artifacts/exports/ (git-ignored) for the report. Name injection is covered by security-s3.spec.js.
import { Buffer } from 'node:buffer';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openApp, typeInto } from './app.js';
import { expect, test } from './fixtures.js';

const artifacts = fileURLToPath(new URL('../../floorplanner-audit/artifacts/exports/', import.meta.url));
const robotoPath = fileURLToPath(new URL('../../src/fonts/Roboto-Regular.ttf', import.meta.url));

// The floors of the audit brief. The panel size is typed into the material card, the room is set in "Współrzędne".
const floors = {
  small: { tag: 'room-3x3-straight-1285x192', width: 3000, depth: 3000, pattern: 'straight', length: 1285, plank: 192, area: '9,00 m²' },
  h630: { tag: 'room-12x12-herringbone-630x126', width: 12000, depth: 12000, pattern: 'herringbone', length: 630, plank: 126, area: '144,00 m²' },
  h300: { tag: 'room-12x12-herringbone-300x60', width: 12000, depth: 12000, pattern: 'herringbone', length: 300, plank: 60, area: '144,00 m²' }
};
const csvHeader = 'Numer;Rz\u0105d;D\u0142ugo\u015b\u0107 [mm];Szeroko\u015b\u0107 [mm];Docinek;\u015arodek X [mm];\u015arodek Y [mm];Zamontowany';

function note(type, value) {
  const description = typeof value === 'string' ? value : JSON.stringify(value);
  test.info().annotations.push({ type, description });
  console.log(type + ': ' + description);
}

async function save(name, bytes) {
  await mkdir(artifacts, { recursive: true });
  await writeFile(artifacts + name, bytes);
}

// ---------- driving the app ----------

async function setRoom(page, width, depth) {
  await page.selectOption('#template', 'rectangle');
  await page.waitForTimeout(200);
  await page.click('#geometry');
  await expect(page.locator('#geometryDialog')).toHaveJSProperty('open', true);
  for (const [name, value] of Object.entries({ x: 0, y: 0, w: width, h: depth })) await page.fill(`#rectangleForm [name="${name}"]`, String(value));
  await page.click('#rectangleForm button[value="replace"]');
  await page.click('#applyGeometry');
  await expect(page.locator('#geometryDialog')).toHaveJSProperty('open', false);
  await expect(page.locator('#roomInfo')).toHaveText('4 narożników · przeszkody: 0');
}

// Waits until the material count stops changing, so a large layout is finished before the dialog opens.
async function settled(page) {
  let last = '';
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(300);
    const now = await page.locator('#needed').textContent();
    if (now === last) return;
    last = now;
  }
}

async function setMaterial(page, pattern, length, width) {
  await page.click(`[data-pattern=${pattern}]`);
  await typeInto(page, '[data-key=length]', length);
  await typeInto(page, '[data-key=width]', width);
  await settled(page);
}

async function openInstallation(page) {
  await page.click('#openInstallation');
  await expect(page.locator('#installationDialog')).toHaveJSProperty('open', true);
  await expect(page.locator('#downloadInstallation')).toBeEnabled();
}

async function dialogCounts(page) {
  const text = await page.locator('#installationSummary').textContent();
  return {
    elements: Number(text.match(/(\d+) elementów/)?.[1]),
    mounted: Number(text.match(/zamontowano (\d+)/)?.[1]),
    cuts: Number(text.match(/pozostałe docinki: (\d+)/)?.[1])
  };
}

// Opens the app with one of the floors above and returns the counts the installation dialog shows.
async function prepare(page, floor) {
  await openApp(page);
  await setRoom(page, floor.width, floor.depth);
  await setMaterial(page, floor.pattern, floor.length, floor.plank);
  // Precondition: the room and the panels are what the test asked for, and the plan has a layout.
  await expect(page.locator('#area')).toHaveText(floor.area);
  await expect(page.locator('#layoutMessage')).toBeHidden();
  await expect(page.locator('[data-key=length]')).toHaveValue(String(floor.length));
  await expect(page.locator('[data-key=width]')).toHaveValue(String(floor.plank));
  await openInstallation(page);
  const counts = await dialogCounts(page);
  expect(counts.elements).toBeGreaterThan(counts.cuts);
  expect(counts.cuts).toBeGreaterThan(0);
  return counts;
}

async function download(page, selector, saveAs) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.click(selector)]);
  const bytes = await readFile(await file.path());
  if (saveAs) await save(saveAs, bytes);
  return { name: file.suggestedFilename(), bytes };
}

// ---------- reading a PDF ----------

async function readPdf(bytes) {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { width, height } = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push({
      n, width, height,
      items: items.filter(item => item.str.trim()).map(item => ({
        str: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width, height: item.height, transform: item.transform
      }))
    });
  }
  return { doc, pages, close: () => task.destroy() };
}

async function exportPdf(page, scope, saveAs) {
  await page.selectOption('#pdfScope', scope);
  const started = Date.now();
  const file = await download(page, '#downloadInstallation', saveAs);
  const ms = Date.now() - started;
  await expect(page.locator('#installationError')).toBeHidden();
  expect(file.bytes.subarray(0, 5).toString()).toBe('%PDF-');
  return { ...(await readPdf(file.bytes)), name: file.name, ms, bytes: file.bytes.length };
}

// Renders one page to PNG with @napi-rs/canvas (a pdfjs-dist dependency). Returns false when it cannot be loaded.
async function renderPng(doc, number, name) {
  let createCanvas;
  try { ({ createCanvas } = await import('@napi-rs/canvas')); } catch { return false; }
  const page = await doc.getPage(number);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport, canvas }).promise;
  await save(name, canvas.toBuffer('image/png'));
  return true;
}

const isA4 = (page, orientation) => {
  const [w, h] = orientation === 'landscape' ? [841.89, 595.28] : [595.28, 841.89];
  return Math.abs(page.width - w) < 0.5 && Math.abs(page.height - h) < 0.5;
};
const landscape = pages => pages.filter(page => page.width > page.height);
const portrait = pages => pages.filter(page => page.width < page.height);
const digits = page => page.items.filter(item => /^\d+$/.test(item.str)).map(item => Number(item.str));
// A cut card starts with "#<number> · <length> × <width> mm".
const cardNumbers = pages => portrait(pages).flatMap(page => page.items.filter(item => /^#\d+ · /.test(item.str)).map(item => Number(item.str.slice(1).split(' ')[0])));

// Boxes of the digit-only text items (the element numbers on plan pages) and the pairs that overlap by more than
// 30% of the smaller box.
function numberOverlaps(page) {
  const boxes = page.items.filter(item => /^\d+$/.test(item.str))
    .map(item => ({ str: item.str, x1: item.x, x2: item.x + item.width, y1: item.y, y2: item.y + item.height }))
    .sort((a, b) => a.x1 - b.x1);
  const pairs = [];
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].x1 < a.x2; j++) {
      const b = boxes[j];
      const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1), h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
      if (w <= 0 || h <= 0) continue;
      const smaller = Math.min((a.x2 - a.x1) * (a.y2 - a.y1), (b.x2 - b.x1) * (b.y2 - b.y1));
      if (w * h > smaller * 0.3) pairs.push([a.str, b.str]);
    }
  }
  const sizes = boxes.map(box => box.y2 - box.y1).sort((a, b) => a - b);
  return { numbers: boxes.length, pairs, minSize: sizes[0] ?? null };
}

// pdf.js leaves out glyphs that fall beyond the page box, so a cut-off text ends just inside the edge. A text item
// is reported when any corner of its box lies within `band` points of the page edge or beyond it. The app keeps
// 36 pt margins and puts the footer 16 pt above the bottom edge, so 10 pt never touches correct text.
function nearEdge(page, band = 10) {
  return page.items.filter(item => {
    const [a, b] = item.transform;
    const scale = Math.hypot(a, b) || 1, ux = a / scale, uy = b / scale;
    const corners = [[0, 0], [item.width, 0], [0, item.height], [item.width, item.height]]
      .map(([u, v]) => [item.x + ux * u - uy * v, item.y + uy * u + ux * v]);
    return corners.some(([x, y]) => x < band || y < band || x > page.width - band || y > page.height - band);
  }).map(item => 'p.' + page.n + ' "' + item.str.slice(0, 40) + '" at ' + item.x.toFixed(1) + ',' + item.y.toFixed(1));
}

function measure(pdf) {
  const plan = landscape(pdf.pages), cards = portrait(pdf.pages);
  const perPage = plan.map(page => ({ page: page.n, ...numberOverlaps(page) }));
  return {
    pages: pdf.pages.length, planPages: plan.length, cardPages: cards.length,
    planFirst: pdf.pages.slice(0, plan.length).every(page => page.width > page.height),
    planA4: plan.every(page => isA4(page, 'landscape')), cardsA4: cards.every(page => isA4(page, 'portrait')),
    perPage, overlaps: perPage.reduce((sum, page) => sum + page.pairs.length, 0),
    edge: pdf.pages.flatMap(page => nearEdge(page)),
    numbers: new Set(plan.flatMap(digits)), cards: cardNumbers(pdf.pages),
    ms: pdf.ms, bytes: pdf.bytes
  };
}
const pageTable = m => m.perPage.map(page => 'p' + page.page + ' ' + page.numbers + ' numbers/' + page.pairs.length + ' overlapping'
  + (page.minSize === null ? '' : ' (min ' + page.minSize.toFixed(2) + ' pt)')).join('; ');
const missingNumbers = (m, elements) => Array.from({ length: elements }, (_, i) => i + 1).filter(n => !m.numbers.has(n));

function parseCsv(bytes) {
  const text = bytes.toString('utf8').replace(/^\ufeff/, '');
  const lines = text.split('\r\n');
  return { text, lines, rows: lines.slice(1, -1).map(line => line.split(';')) };
}

// ---------- positive control for the PDF measurements ----------

test('the PDF checks of this file see overlapping numbers and text cut off at the page edge (positive control)', async () => {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(await readFile(robotoPath), { subset: true });
  const sheet = pdf.addPage([841.89, 595.28]);
  const draw = (text, x, y, size = 9) => sheet.drawText(text, { x, y, size, font });
  draw('1204', 300, 300); draw('1205', 302, 302); // overlap almost completely
  draw('17', 400, 300); draw('18', 430, 300); // apart
  draw('Tytuł obcięty przy prawej krawędzi', 760, 200, 12);
  draw('Ponad górną krawędzią', 300, 590, 12);
  draw('Lewa 999', -15, 100, 10);
  draw('Środek strony', 300, 150, 10);
  const { pages, close } = await readPdf(await pdf.save());
  const overlap = numberOverlaps(pages[0]);
  expect(overlap.numbers).toBe(4);
  expect(overlap.pairs).toEqual([['1204', '1205']]);
  const edge = nearEdge(pages[0]);
  expect(edge).toHaveLength(3);
  expect(edge.join()).not.toContain('Środek');
  await close();
});

// ---------- 1. plan pages: size, page count, overlapping numbers, text on the page ----------

test.describe('P5a PDF plan pages', () => {
  test('3 × 3 m room, straight 1285 × 192: one A4 landscape plan page, numbers apart and on the page, cards fill the pages', async ({ page }) => {
    const floor = floors.small;
    const counts = await prepare(page, floor);
    const planPdf = await exportPdf(page, 'plan', floor.tag + '-rzut.pdf');
    const fullPdf = await exportPdf(page, 'full', floor.tag + '-instrukcja.pdf');
    const png = await renderPng(planPdf.doc, 1, floor.tag + '-p1.png');
    const plan = measure(planPdf), full = measure(fullPdf);
    await planPdf.close(); await fullPdf.close();
    note('measured', { counts, planPages: plan.pages, fullPages: full.pages, cards: full.cards.length, perPage: pageTable(plan), edge: full.edge, ms: [plan.ms, full.ms], png });
    // Panels 192 mm wide are 28 pt wide on the overview, so the numbers fit there and no detail page is needed.
    expect({ pages: plan.pages, planA4: plan.planA4, cards: plan.cards.length }).toEqual({ pages: 1, planA4: true, cards: 0 });
    // Full instruction: the same plan page first, then A4 portrait pages of cut cards ("Pozostałe docinki" is the default).
    expect({ planPages: full.planPages, planFirst: full.planFirst, cardsA4: full.cardsA4, cards: full.cards.length })
      .toEqual({ planPages: 1, planFirst: true, cardsA4: true, cards: counts.cuts });
    // Three columns of four cards fit a portrait page; a user expects no half-empty pages between full ones.
    expect(full.cardPages).toBe(Math.ceil(counts.cuts / 12));
    expect(plan.overlaps).toBe(0);
    expect(missingNumbers(plan, counts.elements)).toEqual([]);
    expect(full.edge).toEqual([]);
  });

  for (const key of ['h630', 'h300']) {
    const floor = floors[key];
    test(`12 × 12 m room, herringbone ${floor.length} × ${floor.plank}: A4 landscape overview and detail pages, numbers apart and on the page`, async ({ page }) => {
      test.setTimeout(180_000);
      const counts = await prepare(page, floor);
      const planPdf = await exportPdf(page, 'plan', floor.tag + '-rzut.pdf');
      const fullPdf = await exportPdf(page, 'full', floor.tag + '-instrukcja.pdf');
      const png = [await renderPng(planPdf.doc, 1, floor.tag + '-p1.png'), await renderPng(planPdf.doc, 2, floor.tag + '-p2.png')];
      const plan = measure(planPdf), full = measure(fullPdf);
      await planPdf.close(); await fullPdf.close();
      note('measured', {
        counts, planPages: plan.pages, fullPages: full.pages, cardPages: full.cardPages, cards: full.cards.length,
        perPage: pageTable(plan), numbersFound: plan.numbers.size, edge: full.edge, ms: [plan.ms, full.ms], bytes: [plan.bytes, full.bytes], png
      });
      // Planks of 126 mm or 60 mm are under 5 pt wide on the overview, so the plan is split into detail pages,
      // at most 20 of them (src/pdf.js), every one an A4 landscape page.
      expect(plan.pages).toBeGreaterThan(1);
      expect(plan.pages).toBeLessThanOrEqual(21);
      expect({ planA4: plan.planA4, cards: plan.cards.length, cardPages: plan.cardPages }).toEqual({ planA4: true, cards: 0, cardPages: 0 });
      expect({ planPages: full.planPages, planFirst: full.planFirst, cardsA4: full.cardsA4, cards: full.cards.length })
        .toEqual({ planPages: plan.pages, planFirst: true, cardsA4: true, cards: counts.cuts });
      expect(full.cardPages).toBe(Math.ceil(counts.cuts / 12));
      // Each detail page carries a few hundred numbers; none may cover another.
      expect(plan.perPage.slice(1).every(entry => entry.numbers > 100)).toBe(true);
      expect(plan.overlaps).toBe(0);
      expect(full.edge).toEqual([]);
    });
  }

  // Detail pages cut the room into a grid. A plank that crosses a grid line is clipped to each fragment and its
  // number is drawn only where the clipped part is at least 30% of the plank AND still wide enough for the label.
  // A 60 mm plank split 40 mm / 20 mm fails the width test on one side and the 30% test or width test on the other,
  // so the uncut plank gets no number on any page. A user installing by number expects every plank on the plan.
  test('[F-91] every uncut plank of a 12 × 12 m herringbone 300 × 60 floor has its number on a plan page of the PDF', async ({ page }) => {
    test.setTimeout(180_000);
    const floor = floors.h300;
    const counts = await prepare(page, floor);
    const planPdf = await exportPdf(page, 'plan');
    await renderPng(planPdf.doc, 2, 'F-91-' + floor.tag + '-p2.png');
    await renderPng(planPdf.doc, 3, 'F-91-' + floor.tag + '-p3.png');
    const plan = measure(planPdf);
    await planPdf.close();
    const csv = parseCsv((await download(page, '#downloadCsv', 'F-91-' + floor.tag + '.csv')).bytes);
    // Precondition: 15 detail pages plus the overview, the CSV lists every element, and nearly all numbers are found.
    expect(plan.pages).toBe(16);
    expect(csv.rows).toHaveLength(counts.elements);
    expect(plan.numbers.size).toBeGreaterThan(counts.elements * 0.99);
    const byNumber = new Map(csv.rows.map(row => [Number(row[0]), row]));
    const missing = missingNumbers(plan, counts.elements);
    const uncut = missing.filter(n => byNumber.get(n)[4] === 'nie');
    note('measured', {
      elements: counts.elements, numbersFound: plan.numbers.size, missing: missing.length, missingUncut: uncut.length,
      examples: uncut.slice(0, 6).map(n => byNumber.get(n).join(';'))
    });
    expect(uncut).toEqual([]);
  });

  // Cut strips 18 mm wide along two walls are under 3 pt wide even on the detail pages, so drawNumber skips them
  // (label under 3.2 pt) on every page, while each of them has its own cut card ("#1045 · 18 × 114 mm"). A user
  // holding the card expects to find that number on the plan, e.g. beside the strip with a leader line.
  test('[F-92] every cut piece with a card in the 12 × 12 m herringbone 630 × 126 PDF has its number on a plan page', async ({ page }) => {
    test.setTimeout(180_000);
    const floor = floors.h630;
    const counts = await prepare(page, floor);
    const fullPdf = await exportPdf(page, 'full');
    await renderPng(fullPdf.doc, 4, 'F-92-' + floor.tag + '-p4.png');
    const full = measure(fullPdf);
    await fullPdf.close();
    const csv = parseCsv((await download(page, '#downloadCsv', 'F-92-' + floor.tag + '.csv')).bytes);
    // Precondition: the plan has detail pages, every cut has a card, and nearly all numbers are found on the plan.
    expect(full.planPages).toBeGreaterThan(1);
    expect(full.cards).toHaveLength(counts.cuts);
    expect(full.numbers.size).toBeGreaterThan(counts.elements * 0.97);
    const byNumber = new Map(csv.rows.map(row => [Number(row[0]), row]));
    const unlabelled = full.cards.filter(n => !full.numbers.has(n));
    note('measured', {
      elements: counts.elements, cards: full.cards.length, numbersFound: full.numbers.size, cardsWithoutNumber: unlabelled.length,
      narrowest: Math.min(...unlabelled.map(n => Math.min(...byNumber.get(n).slice(2, 4).map(Number)))),
      widest: Math.max(...unlabelled.map(n => Math.min(...byNumber.get(n).slice(2, 4).map(Number)))),
      examples: unlabelled.slice(0, 6).map(n => byNumber.get(n).join(';'))
    });
    expect(unlabelled).toEqual([]);
  });
});

// ---------- 2. scope and filter ----------

test.describe('P5a PDF scope and filter', () => {
  test('"Tylko rzut" has no cards, the filter sets the cards, and a mounted piece leaves "Pozostałe docinki"', async ({ page }) => {
    test.setTimeout(120_000);
    const counts = await prepare(page, floors.small);
    const run = async (filter, scope) => {
      await page.selectOption('#installationFilter', filter);
      const pdf = await exportPdf(page, scope);
      const result = {
        pages: pdf.pages.length, planPages: landscape(pdf.pages).length, cards: cardNumbers(pdf.pages),
        title: portrait(pdf.pages)[0]?.items[0]?.str ?? null, overview: pdf.pages[0].items.map(item => item.str)
      };
      await pdf.close();
      return result;
    };
    const before = {};
    for (const filter of ['cuts', 'remaining', 'all']) for (const scope of ['plan', 'full']) before[filter + '/' + scope] = await run(filter, scope);
    note('before', Object.fromEntries(Object.entries(before).map(([key, value]) => [key, value.pages + ' pages, ' + value.cards.length + ' cards'])));
    for (const filter of ['cuts', 'remaining', 'all']) {
      expect(before[filter + '/plan'].pages, filter).toBe(1);
      expect(before[filter + '/plan'].cards, filter).toEqual([]);
    }
    const sorted = list => [...list].sort((a, b) => a - b);
    expect(sorted(before['cuts/full'].cards)).toHaveLength(counts.cuts);
    expect(before['remaining/full'].cards).toHaveLength(counts.elements);
    expect(sorted(before['all/full'].cards)).toEqual(Array.from({ length: counts.elements }, (_, i) => i + 1));
    for (const [filter, title] of [['cuts', 'Docinki do wykonania'], ['remaining', 'Pozostałe elementy'], ['all', 'Wszystkie elementy']]) {
      expect(before[filter + '/full'].title).toBe(title);
      expect(before[filter + '/full'].pages).toBe(1 + Math.ceil(before[filter + '/full'].cards.length / 12));
    }
    expect(before['all/full'].pages).toBeGreaterThan(before['cuts/full'].pages);
    // The dialog pages its own list by 12 cards as well.
    await page.selectOption('#installationFilter', 'cuts');
    await expect(page.locator('#cutPage')).toHaveText('1 / ' + Math.ceil(counts.cuts / 12));

    // Mark the first remaining cut as mounted in the dialog. The card leaves the list on change, so the checkbox is
    // clicked once through a locator bound to that card's heading (check() would retry on the next card).
    const heading = await page.locator('#installationRows .cut-card h3').first().textContent();
    const number = Number(heading.match(/^#(\d+) ·/)[1]);
    const card = page.locator('#installationRows .cut-card', { has: page.locator('h3', { hasText: heading }) });
    await expect(card.locator('input[type=checkbox]')).not.toBeChecked();
    await card.locator('input[type=checkbox]').click();
    await expect(page.locator('#installationSummary')).toContainText('zamontowano 1 · pozostałe docinki: ' + (counts.cuts - 1));
    await expect(page.locator('#installationRows h3', { hasText: new RegExp('^#' + number + ' ·') })).toHaveCount(0);
    const after = {};
    for (const filter of ['cuts', 'remaining', 'all']) after[filter] = await run(filter, 'full');
    note('after mounting #' + number, Object.fromEntries(Object.entries(after).map(([key, value]) => [key, value.pages + ' pages, ' + value.cards.length + ' cards'])));
    expect(after.cuts.cards).toHaveLength(counts.cuts - 1);
    expect(after.cuts.cards).not.toContain(number);
    expect(after.remaining.cards).toHaveLength(counts.elements - 1);
    expect(after.remaining.cards).not.toContain(number);
    expect(after.all.cards).toHaveLength(counts.elements);
    expect(after.all.cards).toContain(number);
    expect(after.all.overview).toContain('zamontowany');
    expect(after.all.overview.some(text => text.endsWith('zamontowano: 1'))).toBe(true);
    // The CSV export carries the same mark.
    const csv = parseCsv((await download(page, '#downloadCsv')).bytes);
    expect(csv.rows.filter(row => row[7] === 'tak').map(row => Number(row[0]))).toEqual([number]);
  });
});

// ---------- 3. CSV ----------

test.describe('P5a CSV', () => {
  test('CSV: UTF-8 BOM, semicolons, CRLF, the exact Polish header, decimal commas and one row per element', async ({ page }) => {
    test.setTimeout(120_000);
    const counts = await prepare(page, floors.small);
    const straight = await download(page, '#downloadCsv', floors.small.tag + '.csv');
    await page.keyboard.press('Escape');
    await expect(page.locator('#installationDialog')).toHaveJSProperty('open', false);
    // Herringbone at 45° cuts the planks at an angle, so some lengths have a fraction.
    await setMaterial(page, 'herringbone', 630, 126);
    await page.selectOption('#angle', '45');
    await settled(page);
    await expect(page.locator('#layoutMessage')).toBeHidden();
    await openInstallation(page);
    const diagonalCounts = await dialogCounts(page);
    const diagonal = await download(page, '#downloadCsv', 'room-3x3-herringbone-45-630x126.csv');
    expect(straight.name).toBe('Pokój - elementy.csv');

    const header = Buffer.from(csvHeader, 'utf8');
    // The header bytes for ą, ł, ś and Ś: C4 85, C5 82, C5 9B, C5 9A.
    expect(header.includes(Buffer.from([0x52, 0x7a, 0xc4, 0x85, 0x64]))).toBe(true);
    expect(header.includes(Buffer.from([0x44, 0xc5, 0x82, 0x75, 0x67, 0x6f, 0xc5, 0x9b, 0xc4, 0x87]))).toBe(true);
    expect(header.includes(Buffer.from([0xc5, 0x9a, 0x72, 0x6f, 0x64, 0x65, 0x6b]))).toBe(true);
    const results = [];
    for (const [file, count] of [[straight, counts], [diagonal, diagonalCounts]]) {
      const { bytes } = file;
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      expect(bytes.subarray(3, 3 + header.length).equals(header)).toBe(true);
      expect([...bytes.subarray(3 + header.length, 5 + header.length)]).toEqual([0x0d, 0x0a]);
      const csv = parseCsv(bytes);
      expect(csv.lines[0]).toBe(csvHeader);
      // Every line ends with CRLF: no bare LF or CR anywhere, and the file ends with one CRLF.
      expect(csv.text.match(/\r(?!\n)|(?<!\r)\n/g)).toBeNull();
      expect(csv.lines.at(-1)).toBe('');
      expect(csv.rows.every(row => row.length === 8)).toBe(true);
      // One row per element, numbered 1..N, and as many cuts as the dialog counts.
      expect(csv.rows.map(row => Number(row[0]))).toEqual(Array.from({ length: count.elements }, (_, i) => i + 1));
      expect(csv.rows.filter(row => row[4] === 'tak')).toHaveLength(count.cuts);
      const sizes = csv.rows.flatMap(row => row.slice(2, 4));
      expect(sizes.filter(cell => !/^\d+(,\d)?$/.test(cell))).toEqual([]);
      expect(csv.rows.flatMap(row => row.slice(5, 7)).filter(cell => !/^-?\d+$/.test(cell))).toEqual([]);
      results.push({ rows: csv.rows.length, elements: count.elements, decimals: sizes.filter(cell => cell.includes(',')).length, sample: csv.lines.slice(1, 3) });
    }
    note('measured', results);
    // Positive control for the decimal comma: the diagonal layout has fractional lengths, written with a comma.
    expect(results[1].decimals).toBeGreaterThan(0);
  });
});

// ---------- 4. SVG ----------

// Parses the SVG in the page with the browser's XML parser and checks the geometry against the viewBox there.
const svgFacts = (page, source) => page.evaluate(text => {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const error = doc.querySelector('parsererror');
  const root = doc.documentElement;
  const [vx, vy, vw, vh] = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const inside = (x, y) => x >= vx && x <= vx + vw && y >= vy && y <= vy + vh;
  const number = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
  const outside = [], malformed = [];
  let points = 0;
  const paths = [...doc.querySelectorAll('path')];
  for (const path of paths) {
    const d = path.getAttribute('d') ?? '';
    if (!/^(M[-\d.e]+,[-\d.e]+(L[-\d.e]+,[-\d.e]+)*Z)+$/i.test(d)) malformed.push(d.slice(0, 40));
    const values = (d.match(number) ?? []).map(Number);
    for (let i = 0; i + 1 < values.length; i += 2) {
      points++;
      if (!inside(values[i], values[i + 1])) outside.push((path.id || 'element') + ' ' + values[i] + ',' + values[i + 1]);
    }
  }
  const texts = [...doc.querySelectorAll('text')];
  const room = doc.getElementById('pomieszczenie');
  return {
    error: error ? error.textContent.slice(0, 160) : null, root: root.localName, namespace: root.namespaceURI,
    viewBox: [vx, vy, vw, vh], width: root.getAttribute('width'), height: root.getAttribute('height'),
    paths: paths.length, piecePaths: doc.querySelectorAll('#elementy > path').length, points, outside: outside.slice(0, 10), outsideCount: outside.length,
    malformed: malformed.slice(0, 5), texts: texts.length, numberTexts: doc.querySelectorAll('#numery > text').length,
    numbers: texts.map(node => node.textContent),
    textsOutside: texts.filter(node => !inside(Number(node.getAttribute('x')), Number(node.getAttribute('y')))).map(node => node.textContent),
    room: room ? { tag: room.localName, points: (room.getAttribute('d').match(number) ?? []).map(Number) } : null
  };
}, source);

test.describe('P5a SVG', () => {
  for (const key of ['small', 'h300']) {
    const floor = floors[key];
    test(`SVG of the ${floor.width / 1000} × ${floor.depth / 1000} m room (${floor.pattern} ${floor.length} × ${floor.plank}): XML, mm size = viewBox, nothing outside, one number per element`, async ({ page }) => {
      test.setTimeout(180_000);
      const counts = await prepare(page, floor);
      const file = await download(page, '#downloadSvg', floor.tag + '.svg');
      expect(file.name).toBe('Pokój - rzut.svg');
      const source = file.bytes.toString('utf8');
      expect(source.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      const facts = await svgFacts(page, source);
      note('measured', { ...facts, numbers: facts.numbers.length, bytes: file.bytes.length, elements: counts.elements });
      expect({ error: facts.error, root: facts.root, namespace: facts.namespace })
        .toEqual({ error: null, root: 'svg', namespace: 'http://www.w3.org/2000/svg' });
      const [vx, vy, vw, vh] = facts.viewBox;
      expect(facts.viewBox.every(Number.isFinite)).toBe(true);
      // Real size in millimetres equal to the viewBox, so 1 user unit is 1 mm when the file is placed in a CAD tool.
      expect(facts.width).toMatch(/^\d+(\.\d+)?mm$/);
      expect(facts.height).toMatch(/^\d+(\.\d+)?mm$/);
      expect([parseFloat(facts.width), parseFloat(facts.height)]).toEqual([vw, vh]);
      // The viewBox holds the whole room.
      expect(vx <= 0 && vy <= 0 && vx + vw >= floor.width && vy + vh >= floor.depth).toBe(true);
      // The room outline is the 4 corners of the rectangle.
      expect(facts.room?.tag).toBe('path');
      const corners = [];
      for (let i = 0; i < facts.room.points.length; i += 2) corners.push(facts.room.points[i] + ',' + facts.room.points[i + 1]);
      expect(corners.sort()).toEqual(['0,0', `0,${floor.depth}`, `${floor.width},0`, `${floor.width},${floor.depth}`].sort());
      // One path and one number per element, numbers 1..N, every coordinate inside the viewBox.
      expect(facts.malformed).toEqual([]);
      expect(facts.piecePaths).toBe(counts.elements);
      expect(facts.paths).toBe(counts.elements + 1);
      expect({ texts: facts.texts, numberTexts: facts.numberTexts }).toEqual({ texts: counts.elements, numberTexts: counts.elements });
      expect(facts.numbers.map(Number).sort((a, b) => a - b)).toEqual(Array.from({ length: counts.elements }, (_, i) => i + 1));
      expect(facts.points).toBeGreaterThan(counts.elements * 4);
      expect(facts.outside).toEqual([]);
      expect(facts.textsOutside).toEqual([]);
    });
  }
});
