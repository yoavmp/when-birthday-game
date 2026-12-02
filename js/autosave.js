// Editor autosave: persists the in-progress game (including embedded photo
// data, which can easily be tens of MB) across accidental page reloads, so
// the 38 preloaded rounds aren't re-fetched/duplicated and in-progress
// answers aren't lost. Uses IndexedDB rather than localStorage because
// localStorage's ~5-10MB per-origin quota is far too small for a game full
// of embedded photos; IndexedDB has no such practical limit.
//
// This is a convenience safety net only -- it is NOT the game's save
// mechanism. The exported .json file remains the only real, portable save.
'use strict';

const AUTOSAVE_DB_NAME = 'WhenBirthdayEditorDB';
const AUTOSAVE_STORE = 'autosave';
const AUTOSAVE_KEY = 'currentGame';

function openAutosaveDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('IndexedDB not available')); return; }
    const req = indexedDB.open(AUTOSAVE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(AUTOSAVE_STORE)) {
        req.result.createObjectStore(AUTOSAVE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open autosave database'));
  });
}

async function autosaveGame(game) {
  try {
    const db = await openAutosaveDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE, 'readwrite');
      tx.objectStore(AUTOSAVE_STORE).put(game, AUTOSAVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('Autosave failed (your work is still in memory; export to save it):', err);
  }
}

async function loadAutosavedGame() {
  try {
    const db = await openAutosaveDB();
    const result = await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE, 'readonly');
      const req = tx.objectStore(AUTOSAVE_STORE).get(AUTOSAVE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result || null;
  } catch (err) {
    console.warn('Could not read autosave:', err);
    return null;
  }
}

async function clearAutosavedGame() {
  try {
    const db = await openAutosaveDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE, 'readwrite');
      tx.objectStore(AUTOSAVE_STORE).delete(AUTOSAVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    // Not fatal -- worst case a stale draft lingers until overwritten.
  }
}
