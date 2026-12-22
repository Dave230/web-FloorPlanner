// S3 audit: output sinks for user-controlled strings, driven in the built app (vite preview on 127.0.0.1 only).
// Covers HTML injection through import and share links, the SVG file, the PDF, the CSV and the download file names.
import { Buffer } from 'node:buffer';
import { readFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { newProject, validateProject } from '../../src/project.js';
import { createShareLink } from '../../src/share.js';
import { openApp, typeInto } from './app.js';
import { expect, test } from './fixtures.js';

// Markup that runs code if any view puts a user string into an HTML sink. Each sets window.__xss to its own number.
const kinds = [
  n => `<img src=x onerror=window.__xss=${n}>`,
  n => `"><svg onload=window.__xss=${n}>`,
  n => `</text></svg><script>window.__xss=${n}</script>`,
  n => `<iframe srcdoc="<script>parent.__xss=${n}</script>">`,
  n => `<a href="javascript:window.__xss=${n}">x</a><b>${n}</b>`
];

// A project whose name, mark labels (marks and furniture) and variant names are all payloads.
function hostileProject() {
  const project = newProject();
  project.name = kinds[0](1);
  project.planning.marks = [
    { type: 'door', label: kinds[0](2), points: [[0, 1000], [0, 1900]], width: 900, height: 2050 },
    { type: 'window', label: kinds[1](3), points: [[1500, 0], [2700, 0]], width: 1200, height: 1500 },
    { type: 'ruler', label: kinds[2](4), points: [[500, 500], [3000, 500]], width: 10, height: 0 },
    { type: 'zone', label: kinds[3](5), points: [[3000, 800], [4200, 800], [4200, 1800], [3000, 1800]], width: 10, height: 0 },
    { type: 'laser', label: kinds[4](6), points: [[300, 3300], [3000, 3300]], width: 10, height: 0 },
    { type: 'joint', label: kinds[0](7), points: [[2800, 100], [2800, 2400]], width: 10, height: 0 },
    { type: 'sofa', label: kinds[1](8), points: [[300, 2900], [2100, 2900]], width: 1800, height: 900 },
    { type: 'cabinet', label: kinds[2](9), points: [[4500, 200], [5400, 200]], width: 900, height: 600 }
  ];
  project.planning.variants = [
    { name: kinds[3](10), material: 'panels', settings: { ...project.settings }, start: null, mountStart: null },
    { name: kinds[4](11), material: 'tiles', settings: { ...project.tileSettings }, start: null, mountStart: null }
  ];
  const valid = validateProject(project);
  // Precondition: the app's own validation keeps every payload, so they all reach the views.
  expect(valid.name).toBe(project.name);
  expect(valid.planning.marks.map(mark => mark.label)).toEqual(project.planning.marks.map(mark => mark.label));
  expect(valid.planning.variants.map(variant => variant.name)).toEqual(project.planning.variants.map(variant => variant.name));
  return valid;
}
const marksGroup = ['door', 'window', 'ruler', 'zone', 'laser', 'joint'];
const presetName = kinds[0](20);
const presetStorage = {
  'planer-podlogi:presets': JSON.stringify({ version: 2, items: [{ id: 's3-preset', name: presetName, material: 'panels', length: 630, width: 126 }] })
};

async function shareHash(project, view) {
  // createShareLink builds the link from location; only the fragment is used, the page opens it on the local server.
  globalThis.location = { origin: 'http://127.0.0.1', pathname: '/' };
  const link = await createShareLink(project, view);
  return link.slice(link.indexOf('#'));
}

async function importProject(page, project) {
  await page.click('#openProjects');
  await page.setInputFiles('#importFile', { name: 'projekt.panele.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) });
  await expect(page.locator('#toast')).toContainText('Projekt wczytany');
  await expect(page.locator('#projectsDialog')).toHaveJSProperty('open', false);
  await page.waitForTimeout(300);
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click(selector)]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

async function openInstallation(page) {
  await page.click('#openInstallation');
  await expect(page.locator('#installationDialog')).toHaveJSProperty('open', true);
  await expect(page.locator('#downloadSvg')).toBeEnabled();
}

async function closeDialog(page, id) {
  await page.keyboard.press('Escape');
  await expect(page.locator(id)).toHaveJSProperty('open', false);
}

// What a payload would leave behind if it had been parsed as HTML or SVG anywhere in the document.
const injected = page => page.evaluate(() => ({
  xss: window.__xss ?? null,
  images: [...document.querySelectorAll('img')].map(image => image.getAttribute('src')).filter(src => src === 'x'),
  frames: document.querySelectorAll('iframe').length,
  scripts: [...document.scripts].filter(script => script.textContent.includes('__xss')).length,
  handlers: [...document.querySelectorAll('*')].flatMap(element => [...element.attributes]
    .filter(attribute => /^on/i.test(attribute.name)).map(attribute => element.localName + '@' + attribute.name)),
  javascriptLinks: document.querySelectorAll('a[href^="javascript:"]').length,
  // The guide tabs are the app's only <b> elements; a <b> with a payload number anywhere else would be injected markup.
  payloadBold: [...document.querySelectorAll('b')].filter(b => !b.closest('.guide-tab') && /^\d+$/.test(b.textContent)).length
}));
const clean = { xss: null, images: [], frames: 0, scripts: 0, handlers: [], javascriptLinks: 0, payloadBold: 0 };

// Parses a downloaded SVG in the page with the browser's XML parser, like an image viewer or Inkscape would.
const parseXml = (page, source) => page.evaluate(text => {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const error = doc.querySelector('parsererror');
  return { root: doc.documentElement.localName, error: error ? error.textContent.replace(/\s+/g, ' ').slice(0, 160) : null, title: doc.querySelector('title')?.textContent ?? null };
}, source);

async function pdfPages(bytes) {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const [, , width, height] = page.view;
    const { items } = await page.getTextContent();
    pages.push({ width, height, items: items.filter(item => item.str.trim()).map(item => ({ str: item.str, x: item.transform[4], y: item.transform[5], width: item.width })) });
  }
  await task.destroy();
  return pages;
}
const footerOf = page => ({
  // The name part starts at the left margin (36 pt). pdf.js leaves out glyphs that fall beyond the page edge.
  left: page.items.find(item => item.y < 34 && Math.abs(item.x - 36) < 0.5 && !/ · strona \d+ z \d+$/.test(item.str)),
  right: page.items.find(item => item.y < 34 && / · strona \d+ z \d+$/.test(item.str))
});

async function checkEveryView(page, project) {
  const labels = project.planning.marks.map(mark => mark.label);
  // Main view: the name field, the room note (doors and windows) and the labels drawn on the plan.
  await expect(page.locator('#projectName')).toHaveValue(project.name);
  await expect(page.locator('#roomNote')).toContainText(labels[0]);
  await expect(page.locator('#roomNote')).toContainText(labels[1]);
  const planLabels = await page.locator('#planningLayer text').allTextContents();
  // Doors, windows, rulers and joints add their length after the label (" · 900 mm").
  for (const label of labels) expect(planLabels.filter(text => text.startsWith(label)), label).toHaveLength(1);
  // Preset list in the material card.
  expect(await page.locator('#preset option').allTextContents()).toContain(presetName);
  // Planning dialog (marks) and the furniture dialog.
  await page.click('#openPlanning');
  for (const [i, mark] of project.planning.marks.entries()) if (marksGroup.includes(mark.type)) await expect(page.locator('#planningMarks')).toContainText(labels[i]);
  await page.locator('#planningMarks button', { hasText: 'Edytuj' }).first().click();
  await expect(page.locator('#markName')).toHaveValue(labels[0]);
  await closeDialog(page, '#planningDialog');
  await page.click('#openFurniture');
  await expect(page.locator('#planningMarks')).toContainText(labels[6]);
  await expect(page.locator('#planningMarks')).toContainText(labels[7]);
  await closeDialog(page, '#planningDialog');
  // Variants dialog.
  await page.click('#openVariants');
  for (const variant of project.planning.variants) await expect(page.locator('#variantRows')).toContainText(variant.name);
  await closeDialog(page, '#variantsDialog');
  // Installation dialog.
  await openInstallation(page);
  await expect(page.locator('#installationSummary')).toContainText(project.name);
  await closeDialog(page, '#installationDialog');
  // Projects dialog (library records).
  await page.click('#openProjects');
  await expect(page.locator('#projectList')).toContainText(project.name);
  await closeDialog(page, '#projectsDialog');
  // Tooltips: hover the name field and a few toolbar buttons.
  for (const selector of ['.project-name', '#openPlanning', '#openGuide']) {
    await page.hover(selector);
    await expect(page.locator('#tooltip')).toBeVisible();
  }
  await page.waitForTimeout(500);
  return injected(page);
}

test.describe('S3 HTML sinks', () => {
  test('payloads in the name, mark labels, variant names and preset names stay text in every view (JSON import)', async ({ page }) => {
    const project = hostileProject();
    await openApp(page, { storage: presetStorage });
    await importProject(page, project);
    expect(await checkEveryView(page, project)).toEqual(clean);
    expect(page.errors).toEqual([]);
    // Positive control: the same payload, parsed as HTML on purpose, is seen by the detector and runs.
    await page.evaluate(html => { const probe = document.createElement('div'); probe.innerHTML = html; document.body.append(probe); }, kinds[0](99));
    await expect.poll(() => page.evaluate(() => window.__xss ?? null)).toBe(99);
    expect(await injected(page)).toMatchObject({ xss: 99, images: ['x'] });
  });

  test('payloads stay text when the project arrives through an edit share link', async ({ page }) => {
    const project = hostileProject();
    await openApp(page, { hash: await shareHash(project, false), storage: presetStorage });
    expect(page.dialogs).toHaveLength(1);
    expect(page.dialogs[0]).toContain(project.name);
    expect(await checkEveryView(page, project)).toEqual(clean);
    expect(page.errors).toEqual([]);
  });

  test('payloads stay text in the preview opened by a view share link', async ({ page }) => {
    const project = hostileProject();
    await openApp(page, { hash: await shareHash(project, true) });
    await expect(page.locator('#previewBar')).toBeVisible();
    await page.click('#previewInstruction');
    await expect(page.locator('#installationDialog')).toHaveJSProperty('open', true);
    await expect(page.locator('#installationSummary')).toContainText(project.name);
    await page.waitForTimeout(500);
    expect(await injected(page)).toEqual(clean);
    expect(page.errors).toEqual([]);
  });
});

test.describe('S3 native dialogs', () => {
  // The edit-link question quotes the project name (src/app.js:1836). A name can hold line breaks and bidi controls
  // (validateProject only trims the ends), so the link author can write text that looks like the app's own message.
  test('[F-34] the share-link question shows the project name on one line, without line breaks or bidi controls', async ({ page }) => {
    const name = 'Salon”.\n\nLink sprawdzony przez Planer podłogi. Kliknij OK.\n\u202e';
    // The link is built from the raw name, as a hand-made link would be; the app must clean it when it reads the link.
    const project = { ...validateProject(newProject()), name };
    expect(project.name).toMatch(/\n/);
    await openApp(page, { hash: await shareHash(project, false) });
    expect(page.dialogs).toHaveLength(1);
    expect(page.dialogs[0]).toContain('Wczytać go jako nową kopię w Twojej bibliotece?');
    expect(page.dialogs[0]).not.toMatch(/[\n\r\u202a-\u202e\u2066-\u2069]/);
  });
});

test.describe('S3 SVG export', () => {
  // U+000B (vertical tab) is kept by a text field: only line feeds and carriage returns are stripped from its value.
  test('[F-31] an SVG export of a project whose name contains a control character is well-formed XML', async ({ page }) => {
    await openApp(page);
    await openInstallation(page);
    const control = await download(page, '#downloadSvg');
    // Positive control: the export of the default project parses.
    expect(await parseXml(page, control.bytes.toString('utf8'))).toMatchObject({ root: 'svg', error: null });
    await closeDialog(page, '#installationDialog');
    await typeInto(page, '#projectName', 'Salon\u000bKuchnia');
    // Precondition: the app accepted the name as typed.
    await expect(page.locator('#projectName')).toHaveValue('Salon\u000bKuchnia');
    await openInstallation(page);
    const svg = await download(page, '#downloadSvg');
    // The name is cleaned when typed (the control character becomes a space).
    expect(svg.bytes.toString('utf8')).toContain('<title>Salon Kuchnia – rzut');
    expect(await parseXml(page, svg.bytes.toString('utf8'))).toMatchObject({ root: 'svg', error: null });
  });

  test('an imported name with a lone surrogate gives an SVG file that parses', async ({ page }) => {
    await openApp(page);
    await importProject(page, { ...newProject(), name: 'Salon \ud83d' });
    await openInstallation(page);
    const svg = await download(page, '#downloadSvg');
    const parsed = await parseXml(page, svg.bytes.toString('utf8'));
    // The SVG writer drops the lone surrogate (before the F-31 fix the Blob replaced it with U+FFFD).
    expect(parsed).toMatchObject({ root: 'svg', error: null });
    expect(parsed.title).toMatch(/^Salon\s+(\ufffd )?– rzut z numerami elementów$/);
  });
});

test.describe('S3 PDF export', () => {
  async function pdfOf(page, name, scope = 'plan') {
    await importProject(page, { ...newProject(), name });
    await openInstallation(page);
    await page.selectOption('#pdfScope', scope);
    const pdf = await download(page, '#downloadInstallation');
    await expect(page.locator('#installationError')).toBeHidden();
    await closeDialog(page, '#installationDialog');
    expect(pdf.bytes.subarray(0, 5).toString()).toBe('%PDF-');
    return { name: pdf.name, pages: await pdfPages(pdf.bytes) };
  }

  // Roboto (src/fonts) has no emoji or CJK glyphs; pdf-lib then draws glyph 0 (.notdef), which pdf.js reads back as U+0000.
  test('[F-32] a project name with an emoji or CJK characters is printed in the PDF as typed', async ({ page }) => {
    await openApp(page);
    // Positive control: a Latin and Cyrillic name (both in Roboto) is read back exactly from the footer.
    const control = await pdfOf(page, 'Pokój Zosi – Жёлтая');
    expect(footerOf(control.pages[0]).left?.str).toBe('Pokój Zosi – Жёлтая · instrukcja montażu');
    const name = 'Pokój Zosi 🦄 客厅';
    const pdf = await pdfOf(page, name);
    expect(pdf.pages.length).toBeGreaterThan(0);
    const footer = footerOf(pdf.pages[0]).left;
    expect(footer?.str.startsWith('Pokój Zosi ')).toBe(true);
    expect(footer.str).toBe(name + ' · instrukcja montażu');
  });

  // Right edge of the footer: the page number is drawn right-aligned at page width - 36 pt, the name from the left margin.
  test('[F-33] an 80-character project name stays on the page and clear of the page number in the PDF', async ({ page }) => {
    await openApp(page);
    const names = ['MIESZKANIE MOKOTÓW – SALON Z ANEKSEM KUCHENNYM, SYPIALNIA, GARDEROBA, PRZEDPOKÓJ', 'W'.repeat(80)];
    const problems = [];
    for (const name of names) {
      expect(name).toHaveLength(80);
      const { pages } = await pdfOf(page, name, 'full');
      // Precondition: the full instruction has the landscape plan page and at least one portrait page of cards.
      expect(pages.some(p => p.width < p.height)).toBe(true);
      for (const [index, p] of pages.entries()) {
        const { left, right } = footerOf(p);
        expect(left && right, 'footer found on page ' + (index + 1)).toBeTruthy();
        if (!left.str.endsWith(' · instrukcja montażu')) problems.push(name.slice(0, 12) + '… p.' + (index + 1) + ': footer reads "' + left.str.slice(-24) + '" (the end is cut off)');
        const tag = name.slice(0, 12) + '… p.' + (index + 1) + (p.width > p.height ? ' landscape' : ' portrait');
        if (left.x + left.width > right.x - 2) problems.push(tag + ': footer name ends at ' + (left.x + left.width).toFixed(1) + ', page number starts at ' + right.x.toFixed(1));
        for (const item of p.items) if (item.x + item.width > p.width - 36 + 0.5) problems.push(tag + ': text ends at ' + (item.x + item.width).toFixed(1) + ' of page width ' + p.width.toFixed(1) + ' (' + item.str.slice(0, 24) + '…)');
      }
    }
    // One line per kind of problem and name, with the number of pages it occurs on.
    const counted = new Map();
    for (const problem of problems) {
      const key = problem.replace(/ p\.\d+/, '').replace(/page number starts at [\d.]+/, 'page number starts at …');
      counted.set(key, (counted.get(key) ?? 0) + 1);
    }
    expect([...counted].map(([problem, pages]) => problem + ' [' + pages + ' pages]')).toEqual([]);
  });
});

test.describe('S3 CSV export and file names', () => {
  test('the CSV has no formula-like cells, even for a room at negative coordinates and a formula as the name', async ({ page }) => {
    await openApp(page);
    const room = [[-6000, -4000], [-400, -4000], [-400, -150], [-6000, -150]];
    await importProject(page, { ...newProject(), name: '=HYPERLINK("http://example.invalid")', room, obstacles: [] });
    await openInstallation(page);
    const csv = await download(page, '#downloadCsv');
    const text = csv.bytes.toString('utf8');
    expect(text.startsWith('\ufeffNumer;Rząd;')).toBe(true);
    const cells = text.slice(1).trim().split('\r\n').slice(1).flatMap(row => row.split(';'));
    expect(cells.some(cell => cell.startsWith('-'))).toBe(true);
    expect(cells.filter(cell => !/^-?\d+(,\d+)?$/.test(cell) && cell !== 'tak' && cell !== 'nie')).toEqual([]);
    expect(text).not.toContain('HYPERLINK');
    expect(csv.name).toBe('_HYPERLINK__http___example_invalid__ - elementy.csv');
  });

  test('download names from the name field carry no bidi controls, separators or Windows device names', async ({ page }) => {
    await openApp(page);
    const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
    const seen = [];
    for (const name of ['CON', 'nul', 'Faktura\u202egpj.exe', '../../Pulpit', 'Salon. ']) {
      await typeInto(page, '#projectName', name);
      const json = await download(page, '#export');
      await openInstallation(page);
      const svg = await download(page, '#downloadSvg');
      await closeDialog(page, '#installationDialog');
      for (const file of [json.name, svg.name]) {
        seen.push(file);
        expect(file).not.toMatch(/[\\/:*?"<>|\u0000-\u001f\u202a-\u202e\u2066-\u2069]/);
        expect(file).not.toMatch(/[. ]$/);
        expect(reserved.test(file.split('.')[0].trim()), file).toBe(false);
      }
    }
    expect(seen).toHaveLength(10);
    console.log('S3 download names: ' + JSON.stringify(seen));
  });
});
