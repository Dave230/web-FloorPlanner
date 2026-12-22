// S4 audit: browser storage (IndexedDB library, localStorage) and how the app handles its failures.
// Failures are simulated inside the page with init scripts installed before the app loads; nothing on the machine is
// disabled. Tests named "[F-4x] ..." are defect proofs: they assert the correct behaviour and fail while the defect exists.
import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures.js';
import { openApp, savedProjects, typeInto } from './app.js';

const database = 'web-floorplanner-library';
const legacyKey = 'planer-paneli:projects:v1';
const autosaveFailed = 'Autozapis niedostępny. Wyeksportuj projekt do pliku JSON.';
const libraryUnavailable = 'Biblioteka lokalna niedostępna. Możesz nadal eksportować projekty.';
const wrongFile = 'Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera podłogi.';

// --- Failure injection (runs in the page before any app code) ---------------------------------------------------------

// Writes to the "projects" store fail while window.__s4.mode is not 'off'. 'abort' accepts the put and then aborts the
// transaction with QuotaExceededError, which is how Chromium reports a full quota at commit time (the write is rolled
// back). 'throw' makes put() itself throw QuotaExceededError.
function failingProjectWrites() {
  const state = { mode: 'off', hits: 0 };
  window.__s4 = state;
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (state.mode === 'off' || this.name !== 'projects') return put.apply(this, args);
    state.hits += 1;
    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    if (state.mode === 'throw') throw quota;
    const request = put.apply(this, args);
    const transaction = this.transaction;
    request.addEventListener('success', () => {
      Object.defineProperty(transaction, 'error', { configurable: true, get: () => quota });
      try { transaction.abort(); } catch { /* an earlier put of the same transaction already aborted it */ }
    });
    return request;
  };
}

// IndexedDB cannot be opened at all, like Firefox private windows before version 115 (the open request fails).
function noIndexedDB() {
  IDBFactory.prototype.open = function () {
    const request = {
      result: undefined, readyState: 'pending', onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null,
      error: new DOMException('A mutation operation was attempted on a database that did not allow mutations.', 'InvalidStateError')
    };
    setTimeout(() => { request.readyState = 'done'; request.onerror?.(new Event('error')); });
    return request;
  };
}

// localStorage.setItem throws QuotaExceededError for the app. The test helper writes its defaults while the document is
// still loading, so those writes go through; every write after that (the app's own) fails.
function failingLocalStorageWrites() {
  window.__s4ls = [];
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    if (this === window.localStorage && document.readyState !== 'loading') {
      window.__s4ls.push(key);
      throw new DOMException("Failed to execute 'setItem' on 'Storage': Setting the value of '" + key + "' exceeded the quota.", 'QuotaExceededError');
    }
    return setItem.call(this, key, value);
  };
}

// Any access to window.localStorage throws SecurityError (site data blocked for localStorage only).
function blockedLocalStorage() {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); }
  });
}

// Records every message the app puts into #toast, in order (a toast replaces the previous one after a moment).
function recordToasts() {
  window.__toasts = [];
  const text = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  Object.defineProperty(Node.prototype, 'textContent', {
    ...text,
    set(value) {
      if (this.id === 'toast') window.__toasts.push(String(value));
      text.set.call(this, value);
    }
  });
}

const toasts = page => page.evaluate(() => window.__toasts);
const setFailure = (page, mode) => page.evaluate(value => { window.__s4.mode = value; }, mode);
const hits = page => page.evaluate(() => window.__s4.hits);
const saveState = page => page.locator('#saveState');

// Reads one key of the "settings" store straight from IndexedDB.
const setting = (page, key) => page.evaluate(([name, id]) => new Promise((resolve, reject) => {
  const request = indexedDB.open(name, 1);
  request.onerror = () => reject(request.error);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('projects', { keyPath: 'id' });
    request.result.createObjectStore('settings');
  };
  request.onsuccess = () => {
    const get = request.result.transaction('settings').objectStore('settings').get(id);
    get.onsuccess = () => { resolve(get.result ?? null); request.result.close(); };
    get.onerror = () => reject(get.error);
  };
}), [database, key]);

// Opens the app with a stored baseline project named `name`, so later checks can see whether a write reached the library.
async function openWithBaseline(page, name, inits = []) {
  for (const init of [recordToasts, ...inits]) await page.addInitScript(init);
  await openApp(page);
  await typeInto(page, '#projectName', name);
  await expect(saveState(page)).toHaveText('zapisano');
  await expect.poll(async () => (await savedProjects(page)).map(record => record.name)).toEqual([name]);
}

const download = (page, selector) => Promise.all([page.waitForEvent('download'), page.click(selector)]).then(([file]) => file);
const downloadText = async file => readFile(await file.path(), 'utf8');

// --- Lead 1: autosave failure -------------------------------------------------------------------------------------------

for (const mode of ['abort', 'throw']) {
  test(`a failing autosave (${mode === 'abort' ? 'quota at commit' : 'put throws'}) keeps "niezapisano", warns, and recovers`, async ({ page }) => {
    await openWithBaseline(page, 'Bazowy', [failingProjectWrites]);
    await setFailure(page, mode);

    await typeInto(page, '#projectName', 'Po awarii');
    await expect(saveState(page)).toHaveText('niezapisano');
    await expect(page.locator('.project-line')).toHaveClass(/is-unsaved/);
    await expect.poll(() => toasts(page)).toContain(autosaveFailed);
    expect(await hits(page)).toBeGreaterThan(0);
    // The write really did not land: the library still holds the baseline.
    expect((await savedProjects(page)).map(record => record.name)).toEqual(['Bazowy']);

    // The state does not flip back to "zapisano" by itself, nor after more edits or Undo/Redo.
    await page.waitForTimeout(1500);
    await expect(saveState(page)).toHaveText('niezapisano');
    await typeInto(page, '[data-key="length"]', 1000);
    await expect(saveState(page)).toHaveText('niezapisano');
    await page.click('#undo');
    await page.waitForTimeout(300);
    await expect(saveState(page)).toHaveText('niezapisano');
    await page.click('#redo');
    await page.waitForTimeout(300);
    await expect(saveState(page)).toHaveText('niezapisano');
    expect((await toasts(page)).filter(message => /zapisan/i.test(message) && !/niezapisan|Nie udało/.test(message))).toEqual([]);

    // Once storage works again, the next edit stores everything and the state says so.
    await setFailure(page, 'off');
    await typeInto(page, '#projectName', 'Po naprawie');
    await expect(saveState(page)).toHaveText('zapisano');
    const [stored] = await savedProjects(page);
    expect([stored.name, stored.settings.length]).toEqual(['Po naprawie', 1000]);
    expect(page.errors).toEqual([]);
  });
}

// --- Lead 2: "Zapisz projekt" with a failing write ----------------------------------------------------------------------

test('"Zapisz projekt" with a failing write reports the failure and never claims the project is saved', async ({ page }) => {
  await openWithBaseline(page, 'Bazowy', [failingProjectWrites]);
  await setFailure(page, 'abort');
  await typeInto(page, '#projectName', 'Niezapisana zmiana');
  await expect(saveState(page)).toHaveText('niezapisano');
  const before = (await toasts(page)).length;

  await page.click('#save');
  await expect.poll(async () => (await toasts(page)).length).toBeGreaterThan(before);
  await page.waitForTimeout(300);
  const after = (await toasts(page)).slice(before);
  // Both handlers report: the button's own message first, then the autosave queue's message replaces it.
  expect(after).toEqual(['Nie udało się zapisać lokalnie. Użyj Eksportuj, aby zachować plik.', autosaveFailed]);
  expect(after).not.toContain('Projekt zapisany w tej przeglądarce.');
  await expect(saveState(page)).toHaveText('niezapisano');
  expect((await savedProjects(page)).map(record => record.name)).toEqual(['Bazowy']);

  // Positive control: the same button with working storage.
  await setFailure(page, 'off');
  await page.click('#save');
  await expect.poll(() => toasts(page)).toContain('Projekt zapisany w tej przeglądarce.');
  await expect(saveState(page)).toHaveText('zapisano');
  expect((await savedProjects(page)).map(record => record.name)).toEqual(['Niezapisana zmiana']);
  expect(page.errors).toEqual([]);
});

// --- Lead 3: backup import with a full quota ----------------------------------------------------------------------------

test('[F-42] a valid backup that cannot be stored (quota full or no IndexedDB) is not reported as a wrong file', async ({ context, page }) => {
  await openWithBaseline(page, 'Do kopii', [failingProjectWrites]);
  await page.click('#openProjects');
  const backup = Buffer.from(await downloadText(await download(page, '#exportLibrary')));
  expect(JSON.parse(backup.toString()).type).toBe('floorplanner-backup');
  const file = { name: 'floorplanner-kopia.json', mimeType: 'application/json', buffer: backup };

  // Positive control: the same file imports with working storage.
  await page.setInputFiles('#importFile', file);
  await expect.poll(() => toasts(page)).toContain('Dodano projekty z kopii: 1.');
  expect(await savedProjects(page)).toHaveLength(2);

  await setFailure(page, 'abort');
  await page.setInputFiles('#importFile', file);
  await expect(page.locator('#projectError')).not.toHaveText('');
  expect(await hits(page)).toBeGreaterThan(0);
  expect(await savedProjects(page)).toHaveLength(2);
  const quotaMessage = await page.locator('#projectError').textContent();

  // The same file in a tab where IndexedDB cannot be opened; the dialog itself says JSON files can still be imported.
  const noDb = await context.newPage();
  await noDb.addInitScript(noIndexedDB);
  await openApp(noDb);
  await noDb.click('#openProjects');
  const cannotRead = 'Nie można odczytać zapisu lokalnego. Nadal możesz importować pliki JSON.';
  await expect(noDb.locator('#projectError')).toHaveText(cannotRead);
  await noDb.setInputFiles('#importFile', file);
  await expect(noDb.locator('#projectError')).not.toHaveText(cannotRead);
  const noDbMessage = await noDb.locator('#projectError').textContent();

  // The file is the app's own backup; the failure is in browser storage. Telling the user to pick another file sends
  // them after the wrong cause, so the message must not blame the file.
  expect.soft(quotaMessage, 'quota full').not.toBe(wrongFile);
  expect.soft(noDbMessage, 'IndexedDB unavailable').not.toBe(wrongFile);
});

test('a single project JSON imported while storage is full ends as "niezapisano" with the autosave warning', async ({ page }) => {
  await openWithBaseline(page, 'Bazowy', [failingProjectWrites]);
  const projectFile = await downloadText(await download(page, '#export'));
  await setFailure(page, 'abort');
  await page.click('#openProjects');
  await page.setInputFiles('#importFile', { name: 'pokoj.panele.json', mimeType: 'application/json', buffer: Buffer.from(projectFile) });
  await expect.poll(() => toasts(page)).toContain(autosaveFailed);
  const shown = await toasts(page);
  // The import toast comes first; the failed autosave replaces it, and the state stays "niezapisano".
  expect(shown.indexOf('Projekt wczytany do bieżącej biblioteki.')).toBeLessThan(shown.lastIndexOf(autosaveFailed));
  await expect(saveState(page)).toHaveText('niezapisano');
  expect(await savedProjects(page)).toHaveLength(1);
  expect(page.errors).toEqual([]);
});

// --- Lead 4: IndexedDB unavailable at startup ---------------------------------------------------------------------------

test('without IndexedDB the app still draws, calculates and exports JSON, and an edit stays "niezapisano"', async ({ page }, testInfo) => {
  const touch = Boolean(testInfo.project.use.hasTouch);
  await page.addInitScript(recordToasts);
  await page.addInitScript(noIndexedDB);
  await openApp(page);
  await expect.poll(() => toasts(page)).toContain(libraryUnavailable);
  const areaBefore = await page.locator('#area').textContent();

  // Draw a new 2000 x 1500 mm outline.
  await page.click('#drawRoom');
  // On the tablet layout the plan sits above the side cards; bring it back into view before clicking points.
  await page.evaluate(() => document.querySelector('#plan').scrollIntoView({ block: 'start' }));
  for (const [x, y] of [[500, 500], [2500, 500], [2500, 2000], [500, 2000]]) {
    const point = await page.evaluate(([px, py]) => {
      const screen = new DOMPoint(px, py).matrixTransform(document.querySelector('#plan').getScreenCTM());
      return { x: screen.x, y: screen.y };
    }, [x, y]);
    if (touch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  }
  await expect(page.locator('#finishShape')).toBeEnabled();
  await page.click('#finishShape');
  await expect(page.locator('#area')).not.toHaveText(areaBefore);
  await expect(page.locator('#area')).toContainText('3');
  await expect(saveState(page)).toHaveText('niezapisano');
  await expect.poll(() => toasts(page)).toContain(autosaveFailed);

  const exported = JSON.parse(await downloadText(await download(page, '#export')));
  expect(exported.room).toEqual([[500, 500], [2500, 500], [2500, 2000], [500, 2000]]);

  await page.click('#openProjects');
  await expect(page.locator('#projectError')).toHaveText('Nie można odczytać zapisu lokalnego. Nadal możesz importować pliki JSON.');
  await page.click('#exportLibrary');
  await expect(page.locator('#projectError')).toHaveText('Nie udało się wyeksportować biblioteki.');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);
  await expect(saveState(page)).toHaveText('niezapisano');
  expect(page.errors).toEqual([]);
});

// Not a finding (former F-46 candidate): without IndexedDB the untouched start project shows "zapisano". With working
// storage the untouched start project of a first visit is not stored either and shows the same word (index.html:23,
// app.js:37 and 2003), and the first edit switches to "niezapisano" (test above), so no work is ever reported as saved.

// --- Lead 5: localStorage failures --------------------------------------------------------------------------------------

test('with localStorage writes failing, theme, cards and presets still work and nothing throws', async ({ page }) => {
  await page.addInitScript(recordToasts);
  await page.addInitScript(failingLocalStorageWrites);
  await openApp(page);

  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  await page.click('#theme');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme === 'dark' ? 'light' : 'dark');

  const card = page.locator('.settings-card').first();
  await expect(card).not.toHaveClass(/is-collapsed/);
  await card.locator('.card-toggle').click();
  await expect(card).toHaveClass(/is-collapsed/);
  await card.locator('.card-toggle').click();
  await expect(card).not.toHaveClass(/is-collapsed/);

  // Changing the size of the selected preset offers "Zapisz zmiany"; storing it fails and the app says so.
  await typeInto(page, '[data-key="length"]', 777);
  await expect(page.locator('#presetUpdate')).toBeVisible();
  await page.click('#presetUpdate');
  await expect.poll(() => toasts(page)).toContain('Nie udało się zapisać gotowych rozmiarów w tej przeglądarce.');

  const failedKeys = await page.evaluate(() => window.__s4ls);
  expect(failedKeys).toEqual(expect.arrayContaining(['planer-podlogi:theme', 'planer-podlogi:cards-open', 'planer-podlogi:presets']));
  // The project itself still autosaves to IndexedDB.
  await expect(saveState(page)).toHaveText('zapisano');
  expect(page.errors).toEqual([]);
});

test('with localStorage blocked entirely the app starts, renders and autosaves without errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(blockedLocalStorage);
  await page.goto('/');
  await page.locator('#panelLayer .board').first().waitFor();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => { try { localStorage; return 'readable'; } catch (error) { return error.name; } })).toBe('SecurityError');
  await expect(page.locator('#guideDialog')).not.toHaveAttribute('open', '');
  await page.locator('#projectName').fill('Bez localStorage');
  await expect(saveState(page)).toHaveText('zapisano');
  expect((await savedProjects(page)).map(record => record.name)).toEqual(['Bez localStorage']);
  expect(errors).toEqual([]);
});

test('a closed guide stays closed after a reload (control with working storage)', async ({ page }) => {
  await openApp(page, { guide: false });
  await expect(page.locator('#guideDialog')).toHaveAttribute('open', '');
  await page.click('#guideSkip');
  await expect(page.locator('#guideDialog')).not.toHaveAttribute('open', '');
  await page.reload();
  await page.locator('#panelLayer .board').first().waitFor();
  await page.waitForTimeout(1000);
  expect(await page.locator('#guideDialog').evaluate(dialog => dialog.open)).toBe(false);
});

test('[F-43] when the guide-seen flag cannot be stored, the closed guide does not reopen on every reload', async ({ page }) => {
  await page.addInitScript(failingLocalStorageWrites);
  await openApp(page, { guide: false });
  // Precondition: first start shows the guide, and closing it tried (and failed) to store the flag.
  await expect(page.locator('#guideDialog')).toHaveAttribute('open', '');
  await page.click('#guideSkip');
  await expect(page.locator('#guideDialog')).not.toHaveAttribute('open', '');
  expect(await page.evaluate(() => window.__s4ls)).toContain('planer-podlogi:guide-seen');

  await page.reload();
  await page.locator('#panelLayer .board').first().waitFor();
  await page.waitForTimeout(1000);
  // guideSeen() already treats an unreadable flag as "seen" so the guide does not nag; an unwritable flag should not
  // make it nag either (the app has the IndexedDB settings store as a fallback).
  expect(await page.locator('#guideDialog').evaluate(dialog => dialog.open)).toBe(false);
});

// --- Legacy migration from localStorage (library.js open) -------------------------------------------------------------

// Stores one project, then empties IndexedDB and puts that project under the legacy localStorage key, as the older
// "Planer paneli" kept it. Returns the legacy project's name.
async function prepareLegacyProject(page) {
  await openWithBaseline(page, 'Projekt z dawnej wersji');
  const [record] = await savedProjects(page);
  await page.evaluate(([name, key, legacy]) => new Promise((resolve, reject) => {
    localStorage.setItem(key, JSON.stringify([legacy]));
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
  }), [database, legacyKey, { ...record, saved: '2024-05-01T10:00:00.000Z' }]);
  await page.close();
  return record.name;
}

test('a legacy localStorage project is migrated into the library (control)', async ({ context, page }) => {
  const name = await prepareLegacyProject(page);
  const next = await context.newPage();
  await openApp(next);
  await expect.poll(() => setting(next, 'migrated')).toBe(true);
  expect((await savedProjects(next)).map(record => record.name)).toEqual([name]);
  await expect(next.locator('#projectName')).toHaveValue(name);
});

test('[F-44] a legacy project is still migrated after one start with localStorage blocked', async ({ context, page }) => {
  const name = await prepareLegacyProject(page);

  // One start while localStorage is blocked (IndexedDB works).
  const blocked = await context.newPage();
  await blocked.addInitScript(blockedLocalStorage);
  await blocked.goto('/');
  await blocked.locator('#panelLayer .board').first().waitFor();
  // The library opened (the start project is drawn); the legacy projects could not be read, so the start must not
  // mark them as migrated (before the F-44 fix it did).
  await blocked.waitForTimeout(500);
  expect(await setting(blocked, 'migrated')).not.toBe(true);
  await blocked.close();

  // Next start with localStorage readable again; the legacy data is still there.
  const next = await context.newPage();
  await openApp(next);
  expect(await next.evaluate(key => JSON.parse(localStorage.getItem(key)).length, legacyKey)).toBe(1);
  await next.waitForTimeout(500);
  // The blocked start could not read the legacy projects, so it must not have marked them as migrated.
  expect((await savedProjects(next)).map(record => record.name)).toEqual([name]);
});

// --- Lead 6: two tabs ---------------------------------------------------------------------------------------------------

test('[F-41] an edit in a second tab does not silently discard work saved in the first tab', async ({ context, page }) => {
  await openWithBaseline(page, 'Wspólny projekt');
  const tabB = await context.newPage();
  await tabB.addInitScript(recordToasts);
  await openApp(tabB);
  await expect(tabB.locator('#projectName')).toHaveValue('Wspólny projekt');

  // Tab A keeps working; its work is stored and tab A says "zapisano".
  await typeInto(page, '#projectName', 'Praca z karty A');
  await expect(saveState(page)).toHaveText('zapisano');
  expect((await savedProjects(page)).map(record => record.name)).toEqual(['Praca z karty A']);

  // Tab B, still showing the older state, gets one unrelated edit.
  await typeInto(tabB, '[data-key="length"]', 1000);
  await expect(saveState(tabB)).toHaveText('zapisano');
  await expect.poll(async () => (await savedProjects(page))[0].settings.length).toBe(1000);

  await expect(saveState(page)).toHaveText('zapisano');
  const records = (await savedProjects(page)).map(record => ({ name: record.name, length: record.settings.length }));
  const evidence = JSON.stringify({ records, dialogsB: tabB.dialogs, toastsA: await toasts(page), toastsB: await toasts(tabB) });
  // Correct: tab A's stored work survives somewhere in the library (merged, kept as a copy, or tab B is stopped).
  expect(records.map(record => record.name), evidence).toContain('Praca z karty A');
});

// --- Leaving the page with unsaved work ---------------------------------------------------------------------------------

test('[F-45] closing the tab after a failed autosave asks before the unsaved work is lost', async ({ context, page }) => {
  // Harness control: the same close does report a page that guards against leaving.
  const control = await context.newPage();
  await control.setContent('<button>x</button>');
  await control.evaluate(() => addEventListener('beforeunload', event => { event.preventDefault(); event.returnValue = ''; }));
  await control.click('button');
  const controlDialog = control.waitForEvent('dialog', { timeout: 3000 }).catch(() => null);
  await control.close({ runBeforeUnload: true });
  const shownControl = await controlDialog;
  expect(shownControl?.type()).toBe('beforeunload');
  await shownControl.accept().catch(() => {});

  await openWithBaseline(page, 'Bazowy', [failingProjectWrites]);
  await setFailure(page, 'abort');
  await page.click('#projectName');
  await typeInto(page, '#projectName', 'Praca, której nie ma w bibliotece');
  await expect(saveState(page)).toHaveText('niezapisano');
  expect((await savedProjects(page)).map(record => record.name)).toEqual(['Bazowy']);

  const dialog = page.waitForEvent('dialog', { timeout: 3000 }).catch(() => null);
  await page.close({ runBeforeUnload: true });
  expect((await dialog)?.type()).toBe('beforeunload');
});
