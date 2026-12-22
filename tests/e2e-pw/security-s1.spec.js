import { expect, test } from './fixtures.js';
import { openApp, savedProjects } from './app.js';
import { newProject } from '../../src/project.js';

// Security audit S1: JSON project import through the real file input (#importFile in #projectsDialog).
// The files are built from the product's own newProject(), so they look like files the app exports.

const wrongFile = 'Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera podłogi.';
const storageUnreadable = 'Nie można odczytać zapisu lokalnego. Nadal możesz importować pliki JSON.';
const loaded = 'Projekt wczytany do bieżącej biblioteki.';
const projectFile = (name, change = project => project) => change(JSON.parse(JSON.stringify({ ...newProject(), name })));
const jsonFile = (name, text) => ({ name, mimeType: 'application/json', buffer: Buffer.isBuffer(text) ? text : Buffer.from(text) });
const backup = projects => JSON.stringify({ type: 'floorplanner-backup', version: 1, projects });

// Opens "Projekty" and waits until the list (or its error) has been rendered, so the reset of #projectError in
// renderProjectList cannot race the import.
async function openProjects(page) {
  await page.click('#openProjects');
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector('#projectList').textContent
    || document.querySelector('#projectError').textContent))).toBe(true);
}

// Simulates a browser that refuses IndexedDB (storage blocked by the user or a policy). Only the browser API is replaced.
const blockIndexedDB = page => page.addInitScript(() => {
  IDBFactory.prototype.open = function () { throw new DOMException('The operation is insecure.', 'SecurityError'); };
});

test('a valid backup adds every project, a backup with one invalid record adds none', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const before = (await savedProjects(page)).length;
  await page.setInputFiles('#importFile', jsonFile('kopia.json', backup([projectFile('Kopia A'), projectFile('Kopia B')])));
  await expect(page.locator('#toast')).toHaveText('Dodano projekty z kopii: 2.');
  const afterGood = await savedProjects(page);
  expect(afterGood.map(record => record.name)).toEqual(expect.arrayContaining(['Kopia A', 'Kopia B']));
  expect(afterGood).toHaveLength(before + 2);

  const broken = projectFile('Zepsuty', project => ({ ...project, room: [[0, 0], [1000, 0]] }));
  await page.setInputFiles('#importFile', jsonFile('kopia-2.json', backup([projectFile('Kopia C'), broken, projectFile('Kopia D')])));
  // All or nothing (library.js validates the whole backup before the write); the message names no project.
  await expect(page.locator('#projectError')).toHaveText(wrongFile);
  const afterBroken = await savedProjects(page);
  expect(afterBroken).toHaveLength(afterGood.length);
  expect(afterBroken.map(record => record.name)).not.toContain('Kopia C');
  expect(page.errors).toEqual([]);
});

test('[F-15] a backup import that fails in storage is not reported as a wrong file', async ({ page }) => {
  await blockIndexedDB(page);
  await openApp(page);
  await openProjects(page);
  // Precondition: the app knows the library cannot be read and tells the user that importing JSON still works.
  await expect(page.locator('#projectError')).toHaveText(storageUnreadable);
  // Positive control: the file input works in this state, a single project still loads.
  await page.setInputFiles('#importFile', jsonFile('projekt.json', JSON.stringify(projectFile('Pojedynczy'))));
  await expect(page.locator('#projectName')).toHaveValue('Pojedynczy');

  await openProjects(page);
  await expect(page.locator('#projectError')).toHaveText(storageUnreadable);
  // A backup the app itself would export (one valid project).
  await page.setInputFiles('#importFile', jsonFile('kopia.json', backup([projectFile('Kopia A')])));
  await expect(page.locator('#projectError')).not.toHaveText(storageUnreadable);
  // Expected: the message says the projects could not be stored; actual: it blames the file.
  expect(await page.locator('#projectError').textContent()).not.toBe(wrongFile);
});

test('[F-15] a backup import whose write is aborted (as on a full disk) is not reported as a wrong file', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const before = (await savedProjects(page)).length;
  // Simulates the browser aborting the write transaction (QuotaExceededError aborts it the same way).
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === 'projects') this.transaction.abort();
      return request;
    };
  });
  await page.setInputFiles('#importFile', jsonFile('kopia.json', backup([projectFile('Kopia A')])));
  await expect(page.locator('#projectError')).not.toBeEmpty();
  // Precondition: nothing was written, so the failure really was in storage.
  expect(await savedProjects(page)).toHaveLength(before);
  expect(await page.locator('#projectError').textContent()).not.toBe(wrongFile);
});

test('a single project import with storage blocked ends on the autosave warning, not on "loaded into the library"', async ({ page }) => {
  await blockIndexedDB(page);
  await openApp(page);
  await openProjects(page);
  await expect(page.locator('#projectError')).toHaveText(storageUnreadable);
  await page.setInputFiles('#importFile', jsonFile('projekt.json', JSON.stringify(projectFile('Pojedynczy'))));
  // Precondition: the project is open.
  await expect(page.locator('#projectName')).toHaveValue('Pojedynczy');
  await page.waitForTimeout(500);
  // The last message tells the user that the project is not stored.
  await expect(page.locator('#toast')).toHaveText('Autozapis niedostępny. Wyeksportuj projekt do pliku JSON.');
});

test('[F-16] a project file over 20 MB is reported as too large, not as a wrong file', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const text = Buffer.from(JSON.stringify(projectFile('Duży')));
  // Positive control at the limit: the same project padded with whitespace to exactly 20 MiB loads.
  const atLimit = Buffer.alloc(20 * 1024 * 1024, 0x20);
  text.copy(atLimit);
  await page.setInputFiles('#importFile', jsonFile('limit.json', atLimit));
  await expect(page.locator('#toast')).toHaveText(loaded);
  await expect(page.locator('#projectName')).toHaveValue('Duży');

  await openProjects(page);
  const overLimit = Buffer.alloc(20 * 1024 * 1024 + 1, 0x20);
  text.copy(overLimit);
  await page.setInputFiles('#importFile', jsonFile('za-duzy.json', overLimit));
  await expect(page.locator('#projectError')).not.toBeEmpty();
  // The handler throws 'Plik projektu jest za duży.' (app.js) and the catch block replaces it.
  expect(await page.locator('#projectError').textContent()).toContain('za duży');
});

test('[F-12] the variants table shows the same count for an imported panel variant with grout as for the current layout', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const file = projectFile('Warianty', project => {
    project.planning.variants = [
      { name: 'Bez fugi', material: 'panels', settings: { ...project.settings }, start: null, mountStart: null },
      { name: 'Fuga 50', material: 'panels', settings: { ...project.settings, grout: 50 }, start: null, mountStart: null }
    ];
    return project;
  });
  await page.setInputFiles('#importFile', jsonFile('warianty.json', JSON.stringify(file)));
  await expect(page.locator('#toast')).toHaveText(loaded);
  await page.click('#openVariants');
  const rows = page.locator('#variantRows tr');
  await expect(rows).toHaveCount(3);
  const cells = await rows.evaluateAll(list => list.map(row => [row.cells[0].textContent, row.cells[1].textContent]));
  // Precondition and positive control: the current layout has a count, and the variant with the same settings matches it.
  expect(cells[0][1]).toMatch(/szt\./);
  expect(cells[1]).toEqual([expect.stringContaining('Bez fugi'), cells[0][1]]);
  // Panels have no grout, so the variant with grout 50 in the file should show the same count.
  expect(cells[2]).toEqual([expect.stringContaining('Fuga 50'), cells[0][1]]);
});

test('[F-11] an imported project does not carry unknown settings keys into the library', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const file = projectFile('Z ładunkiem', project => ({ ...project, settings: { ...project.settings, notes: 'x'.repeat(5 * 1024 * 1024) } }));
  await page.setInputFiles('#importFile', jsonFile('ladunek.json', JSON.stringify(file)));
  await expect(page.locator('#toast')).toHaveText(loaded);
  // Precondition: the import was autosaved.
  await expect.poll(async () => (await savedProjects(page)).some(record => record.name === 'Z ładunkiem')).toBe(true);
  const record = (await savedProjects(page)).find(item => item.name === 'Z ładunkiem');
  expect(record.settings.length).toBe(630);
  expect({ keys: Object.keys(record.settings).filter(key => key === 'notes'), size: JSON.stringify(record).length < 100_000 })
    .toEqual({ keys: [], size: true });
});

// Not an import path: shows that the skirting defect of F-14 is reachable through the documented "Współrzędne" dialog.
test('[F-14] skirting for two overlapping pillars entered in "Współrzędne" runs once around their outline', async ({ page }) => {
  await openApp(page);
  await page.selectOption('#template', 'rectangle');
  await page.click('#geometry');
  for (const x of [1000, 1225]) {
    for (const [name, value] of Object.entries({ x, y: 1000, w: 450, h: 450 })) await page.fill(`#rectangleForm [name="${name}"]`, String(value));
    await page.click('#rectangleForm button[value="add"]');
  }
  await page.click('#applyGeometry');
  await expect(page.locator('#geometryDialog')).not.toBeVisible();
  // Precondition: the 5.6 x 3.85 m room with both 45 x 45 cm pillars.
  await expect(page.locator('#roomNote')).toContainText('Przeszkody: 45 × 45 cm, 45 × 45 cm.');
  await expect(page.locator('#skResult')).toContainText('Ściany 18,90 + przeszkody ');
  // The two pillars form one 67.5 x 45 cm block: 2.25 m of skirting around it, not 2 x 1.80 m.
  expect(await page.locator('#skResult').textContent()).toContain('przeszkody 2,25 ');
});

test('a file with __proto__, constructor and prototype keys loads without polluting Object.prototype', async ({ page }) => {
  await openApp(page);
  await openProjects(page);
  const evil = () => JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"prototype":{"polluted":"yes"}}');
  const file = projectFile('Prototyp', project => ({
    ...project, ...evil(),
    settings: { ...project.settings, ...evil() },
    tileSettings: { ...project.tileSettings, ...evil() },
    costs: { ...project.costs, ...evil(), skirting: { ...project.costs.skirting, ...evil() } },
    planning: { ...project.planning, ...evil(), progress: { key: '', done: [], ...evil() } }
  }));
  const text = JSON.stringify(file);
  expect(text.match(/"__proto__"/g).length).toBeGreaterThanOrEqual(6);
  await page.setInputFiles('#importFile', jsonFile('prototyp.json', text));
  await expect(page.locator('#toast')).toHaveText(loaded);
  await expect.poll(async () => (await savedProjects(page)).some(record => record.name === 'Prototyp')).toBe(true);
  // An edit and Undo run the JSON history (JSON.stringify / JSON.parse of the whole project) and autosave again.
  await page.locator('#projectName').fill('Prototyp 2');
  await page.locator('#projectName').press('Tab');
  await expect(page.locator('#undo')).toBeEnabled();
  await page.click('#undo');
  await expect(page.locator('#projectName')).toHaveValue('Prototyp');
  const polluted = await page.evaluate(() => [({}).polluted, Object.prototype.polluted, Object.getPrototypeOf({}) === Object.prototype]);
  expect(polluted).toEqual([undefined, undefined, true]);
  expect(page.errors).toEqual([]);
});
