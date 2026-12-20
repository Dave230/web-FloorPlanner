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
    transaction.onabort = () => reject(transaction.error ?? new Error('Zapis został przerwany.'));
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
    const migrated = settings.get('migrated');
    migrated.onsuccess = () => {
      if (migrated.result) return;
      try {
        const legacy = JSON.parse(localStorage.getItem(legacyKey) ?? '[]');
        const projects = tx.objectStore('projects');
        if (Array.isArray(legacy)) {
          for (const [i, record] of legacy.entries()) {
            try {
              const project = validateProject(record);
              projects.put({ ...project, saved: record.saved ?? '' });
              if (!i) settings.put(project.id, 'active');
            } catch { /* Leave unreadable entries in the original storage. */ }
          }
        }
      } catch { /* IndexedDB is still usable if legacy storage is unavailable. */ }
      settings.put(true, 'migrated');
    };
    await finished;
    return db;
  })().catch(error => { connection = undefined; throw error; });
  return connection;
}

export async function listProjects() {
  const db = await open();
  const records = await requestResult(db.transaction('projects').objectStore('projects').getAll());
  return records.flatMap(record => {
    try { return [{ ...validateProject(record), saved: record.saved }]; }
    catch { return []; }
  }).sort((a, b) => String(b.saved).localeCompare(String(a.saved)));
}

export async function lastProject() {
  const db = await open();
  const id = await requestResult(db.transaction('settings').objectStore('settings').get('active'));
  if (!id) return (await listProjects())[0];
  const record = await requestResult(db.transaction('projects').objectStore('projects').get(id));
  return record ? validateProject(record) : (await listProjects())[0];
}

export async function setActive(id) {
  const db = await open();
  const tx = db.transaction('settings', 'readwrite');
  const finished = complete(tx);
  tx.objectStore('settings').put(id, 'active');
  await finished;
}

export async function saveToLibrary(source) {
  const project = validateProject(structuredClone(source));
  const db = await open();
  const tx = db.transaction(['projects', 'settings'], 'readwrite');
  const finished = complete(tx);
  tx.objectStore('projects').put({ ...project, saved: new Date().toISOString() });
  tx.objectStore('settings').put(project.id, 'active');
  await finished;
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
