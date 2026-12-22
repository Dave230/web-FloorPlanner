import { validateProject } from './project.js';

const database = 'web-floorplanner-library';
const legacyKey = 'planer-paneli:projects:v1';
let connection;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function complete(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    // Always a DOMException, so callers can tell a storage failure from an invalid file (app.js import).
    transaction.onabort = () => reject(transaction.error ?? new DOMException('Zapis został przerwany.', 'AbortError'));
  });
}

function open() {
  connection ??= (async () => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects', { keyPath: 'id' });
      request.result.createObjectStore('settings');
    };
    const db = await requestResult(request);
    db.onversionchange = () => { db.close(); connection = undefined; };
    const tx = db.transaction(['projects', 'settings'], 'readwrite');
    const finished = complete(tx);
    const settings = tx.objectStore('settings');
    // Projects of the older "Planer paneli" (localStorage) are copied into the library once. The "migrated" flag is set
    // only after they were really read: a start with localStorage blocked tries again next time (F-44). Starts that
    // set the flag without reading them (older versions) are repaired: legacy projects missing from the library are
    // still added. The legacy key is never deleted.
    // The repair runs once ("legacyChecked"), so a project the user deletes later does not come back.
    const projects = tx.objectStore('projects');
    const migrated = settings.get('migrated');
    const checked = settings.get('legacyChecked');
    const stored = projects.getAllKeys();
    stored.onsuccess = () => {
      if (migrated.result && checked.result) return;
      let legacy;
      try { legacy = JSON.parse(localStorage.getItem(legacyKey) ?? '[]'); }
      catch { return; /* localStorage unavailable or unreadable: try again on the next start */ }
      const known = new Set(stored.result);
      if (Array.isArray(legacy)) {
        for (const [i, record] of legacy.entries()) {
          try {
            const project = validateProject(record);
            if (known.has(project.id)) continue;
            projects.put({ ...project, saved: record.saved ?? '' });
            if (!i && !migrated.result) settings.put(project.id, 'active');
          } catch { /* Leave unreadable entries in the original storage. */ }
        }
      }
      if (!migrated.result) settings.put(true, 'migrated');
      settings.put(true, 'legacyChecked');
    };
    await finished;
    return db;
  })().catch(error => { connection = undefined; throw error; });
  return connection;
}

// Tabs of the app share one library. After every save a tab tells the others on this channel, so a tab with the
// same project open can load the newer version instead of overwriting it later (see app.js).
const tabId = crypto.randomUUID();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('floorplanner-library') : null;

export function onLibraryChange(callback) {
  channel?.addEventListener('message', event => {
    if (event.data?.from !== tabId) callback(event.data);
  });
}

// Every stored record carries a random `revision`, new on each save. A tab that knows which revision it loaded can
// ask saveToLibrary to refuse the write when another tab has stored a newer one in the meantime.
const withMeta = record => ({ ...validateProject(record), saved: record.saved, revision: record.revision ?? '' });

export async function listProjects() {
  const db = await open();
  const records = await requestResult(db.transaction('projects').objectStore('projects').getAll());
  return records.flatMap(record => {
    try { return [withMeta(record)]; }
    catch { return []; }
  }).sort((a, b) => String(b.saved).localeCompare(String(a.saved)));
}

export async function getProject(id) {
  const db = await open();
  const record = await requestResult(db.transaction('projects').objectStore('projects').get(id));
  return record ? withMeta(record) : null;
}

export async function lastProject() {
  const db = await open();
  const id = await requestResult(db.transaction('settings').objectStore('settings').get('active'));
  if (!id) return (await listProjects())[0];
  const record = await requestResult(db.transaction('projects').objectStore('projects').get(id));
  return record ? withMeta(record) : (await listProjects())[0];
}

// Small flags that must survive when localStorage is full or blocked (the guide was shown, F-43).
export async function getSetting(key) {
  const db = await open();
  return requestResult(db.transaction('settings').objectStore('settings').get(key));
}

export async function setSetting(key, value) {
  const db = await open();
  const tx = db.transaction('settings', 'readwrite');
  const finished = complete(tx);
  tx.objectStore('settings').put(value, key);
  await finished;
}

export async function setActive(id) {
  const db = await open();
  const tx = db.transaction('settings', 'readwrite');
  const finished = complete(tx);
  tx.objectStore('settings').put(id, 'active');
  await finished;
}

// Saves a project. With `expected` (the revision this tab loaded or last saved) the write is refused when the stored
// record has another revision: another tab saved in between. Then nothing is written and a ConflictError is thrown.
// Without `expected` (a new project, a copy, an import) the record is written as it is.
export async function saveToLibrary(source, { expected } = {}) {
  const project = validateProject(structuredClone(source));
  const record = { ...project, saved: new Date().toISOString(), revision: crypto.randomUUID() };
  const db = await open();
  const tx = db.transaction(['projects', 'settings'], 'readwrite');
  const finished = complete(tx);
  const store = tx.objectStore('projects');
  let conflict = false, failure;
  const current = store.get(project.id);
  current.onsuccess = () => {
    if (typeof expected === 'string' && current.result && (current.result.revision ?? '') !== expected) {
      conflict = true;
      tx.abort();
      return;
    }
    // An exception inside a request callback does not reach the caller, so a failing put (for example a full
    // quota) is kept and the transaction aborted; otherwise it would complete as if the project were saved.
    try {
      store.put(record);
      tx.objectStore('settings').put(project.id, 'active');
    } catch (error) {
      failure = error;
      tx.abort();
    }
  };
  try {
    await finished;
  } catch (error) {
    if (conflict) throw Object.assign(new Error('Projekt zapisano w innej karcie.'), { name: 'ConflictError' });
    throw failure ?? error;
  }
  if (failure) throw failure;
  channel?.postMessage({ id: project.id, revision: record.revision, from: tabId });
  return record.revision;
}

export async function removeFromLibrary(id) {
  const db = await open();
  const tx = db.transaction('projects', 'readwrite');
  const finished = complete(tx);
  tx.objectStore('projects').delete(id);
  await finished;
}

export async function importLibrary(records) {
  if (!Array.isArray(records)) throw new Error('Nieprawidłowa kopia biblioteki.');
  // Validate the entire backup before opening a write transaction.
  const projects = records.map(record => ({ ...validateProject(record), id: crypto.randomUUID(), saved: new Date().toISOString() }));
  const db = await open();
  const tx = db.transaction('projects', 'readwrite');
  const finished = complete(tx);
  for (const record of projects) tx.objectStore('projects').put(record);
  await finished;
  return projects.length;
}
