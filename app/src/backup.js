/* ═══════════════════════════════════════════════
   PAPIREI — Backup Automático
   ═══════════════════════════════════════════════
   
   Dual-layer backup system:
   Layer 1: IndexedDB redundancy (always active, protects against localStorage loss)
   Layer 2: File System Access API (Chrome/Edge) or download fallback (Firefox)
   
   Strategy:
   - Debounced save: 30s after last change (avoids flood during rapid edits)
   - Periodic save: every 5 minutes (catches any missed debounce)
   - beforeunload: attempts final save on tab close
*/

// ── IndexedDB helpers ──
const IDB_NAME = "papirei_backup";
const IDB_VERSION = 1;
const IDB_STORE = "state";
const IDB_HANDLE_STORE = "handles";

function openIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
      if (!db.objectStoreNames.contains(IDB_HANDLE_STORE)) {
        db.createObjectStore(IDB_HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, store, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function idbGet(db, store, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, "readonly");
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ── Feature detection ──
const HAS_FILE_SYSTEM_API = typeof window.showDirectoryPicker === "function";

// ── Backup state ──
let _db = null;
let _dirHandle = null; // FileSystemDirectoryHandle (Chrome/Edge only)
let _debounceTimer = null;
let _periodicTimer = null;
let _hasPendingChanges = false;
let _lastBackupTime = null;
let _backupCount = 0;
let _isConnected = false;
let _getState = null; // function to get current state (injected to avoid circular import)
let _saveState = null; // function to save state to localStorage (injected)
let _onStatusChange = null; // callback when status changes

const DEBOUNCE_MS = 30_000; // 30 seconds after last change
const PERIODIC_MS = 300_000; // 5 minutes periodic check
const REMINDER_MS = 1_800_000; // 30 minutes reminder for Firefox

// ── Public API ──

/**
 * Initialize the backup system.
 * @param {Function} getStateFn - Returns the current app state object
 * @param {Function} [onStatusChangeFn] - Called when backup status changes
 * @param {Function} [saveStateFn] - Saves state to localStorage/persistence
 */
export async function initBackup(getStateFn, onStatusChangeFn, saveStateFn) {
  _getState = getStateFn;
  _onStatusChange = onStatusChangeFn || (() => {});
  _saveState = saveStateFn || (() => {});

  const state = _getState ? _getState() : null;
  if (state?.backupSettings?.lastBackupTime) {
    const d = new Date(state.backupSettings.lastBackupTime);
    if (!isNaN(d.getTime())) {
      _lastBackupTime = d;
    }
  }

  try {
    _db = await openIDB();
  } catch (e) {
    console.warn("[Backup] IndexedDB unavailable:", e);
  }

  // Try to restore saved directory handle (Chrome/Edge)
  if (HAS_FILE_SYSTEM_API && _db) {
    try {
      const savedHandle = await idbGet(_db, IDB_HANDLE_STORE, "dirHandle");
      if (savedHandle) {
        _dirHandle = savedHandle;
        // We can't verify permission here (requires user gesture),
        // but we store the handle for quick reconnect
      }
    } catch (e) {
      console.warn("[Backup] Could not restore directory handle:", e);
    }
  }

  // Start periodic timer
  _periodicTimer = setInterval(() => {
    if (_hasPendingChanges) {
      _performBackup();
    }
  }, PERIODIC_MS);

  // Save on tab close
  window.addEventListener("beforeunload", () => {
    if (_hasPendingChanges) {
      _performBackupSync();
    }
  });

  _emitStatus();
}

/**
 * Notify that state has changed. Starts debounce timer.
 */
export function notifyChange() {
  _hasPendingChanges = true;

  // Always save to IndexedDB immediately (fast, no user interaction)
  _saveToIndexedDB();

  // Debounce file system write
  if (_debounceTimer) clearTimeout(_debounceTimer);
  _debounceTimer = setTimeout(() => {
    _performBackup();
  }, DEBOUNCE_MS);
}

/**
 * Let the user choose a backup folder (File System Access API).
 * Must be called from a user gesture (click).
 */
export async function chooseBackupFolder() {
  if (!HAS_FILE_SYSTEM_API) {
    return { success: false, reason: "unsupported" };
  }

  try {
    _dirHandle = await window.showDirectoryPicker({
      mode: "readwrite",
      startIn: "downloads",
    });

    // Save handle to IndexedDB for future sessions
    if (_db) {
      await idbPut(_db, IDB_HANDLE_STORE, "dirHandle", _dirHandle);
    }

    _isConnected = true;
    _emitStatus();

    // Perform immediate backup
    await _performBackup();

    return { success: true, folderName: _dirHandle.name };
  } catch (e) {
    if (e.name === "AbortError") {
      return { success: false, reason: "cancelled" };
    }
    console.error("[Backup] chooseBackupFolder error:", e);
    return { success: false, reason: "error", message: e.message };
  }
}

/**
 * Reconnect to a previously chosen folder (requires user gesture).
 */
export async function reconnectBackupFolder() {
  if (!_dirHandle) {
    return { success: false, reason: "no_handle" };
  }

  try {
    // Request permission again
    const perm = await _dirHandle.requestPermission({ mode: "readwrite" });
    if (perm === "granted") {
      _isConnected = true;
      _emitStatus();

      // Perform immediate backup if there are pending changes
      if (_hasPendingChanges) {
        await _performBackup();
      }

      return { success: true, folderName: _dirHandle.name };
    }
    return { success: false, reason: "denied" };
  } catch (e) {
    console.error("[Backup] reconnect error:", e);
    return { success: false, reason: "error", message: e.message };
  }
}

/**
 * Disconnect backup (stop auto-saving to folder).
 */
export async function disconnectBackup() {
  _dirHandle = null;
  _isConnected = false;

  if (_db) {
    try {
      const tx = _db.transaction(IDB_HANDLE_STORE, "readwrite");
      tx.objectStore(IDB_HANDLE_STORE).delete("dirHandle");
    } catch (e) {
      // ignore
    }
  }

  _emitStatus();
}

/**
 * Force a manual download of the backup file (works in all browsers).
 */
export function downloadBackup() {
  if (!_getState) return;
  const state = _getState();
  const now = new Date();
  const iso = now.toISOString();

  // Atualiza a data do backup no estado do app
  if (state) {
    if (!state.backupSettings) {
      state.backupSettings = { enabled: true, lastBackupTime: null };
    }
    state.backupSettings.lastBackupTime = iso;
  }

  // Persiste no localStorage e no IndexedDB
  if (_saveState && state) {
    _saveState(state);
  }
  _saveToIndexedDB();

  const data = JSON.stringify(state, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}-${String(now.getMinutes()).padStart(2, "0")}-${String(now.getSeconds()).padStart(2, "0")}`;
  a.download = `papirei_backup_${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  _lastBackupTime = now;
  _hasPendingChanges = false;
  _backupCount++;
  _emitStatus();
}

/**
 * Get current backup status.
 */
export function getBackupStatus() {
  let effectiveLastTime = _lastBackupTime;
  if (!effectiveLastTime && _getState) {
    const state = _getState();
    if (state?.backupSettings?.lastBackupTime) {
      const d = new Date(state.backupSettings.lastBackupTime);
      if (!isNaN(d.getTime())) {
        effectiveLastTime = d;
      }
    }
  }

  return {
    hasFileSystemAPI: HAS_FILE_SYSTEM_API,
    isConnected: _isConnected,
    hasSavedHandle: !!_dirHandle,
    folderName: _dirHandle?.name || null,
    lastBackupTime: effectiveLastTime,
    hasPendingChanges: _hasPendingChanges,
    backupCount: _backupCount,
  };
}

/**
 * Restore state from IndexedDB (used when localStorage is lost).
 */
export async function restoreFromIndexedDB() {
  if (!_db) return null;
  try {
    const data = await idbGet(_db, IDB_STORE, "state");
    return data || null;
  } catch (e) {
    console.warn("[Backup] Failed to restore from IndexedDB:", e);
    return null;
  }
}

// ── Internal helpers ──

async function _saveToIndexedDB() {
  if (!_db || !_getState) return;
  try {
    const state = _getState();
    await idbPut(_db, IDB_STORE, "state", JSON.parse(JSON.stringify(state)));
  } catch (e) {
    console.warn("[Backup] IndexedDB save failed:", e);
  }
}

async function _performBackup() {
  if (!_hasPendingChanges || !_getState) return;

  // Try File System Access API first
  if (_isConnected && _dirHandle) {
    try {
      const now = new Date();
      const iso = now.toISOString();
      const state = _getState();
      if (state) {
        if (!state.backupSettings) {
          state.backupSettings = { enabled: true, lastBackupTime: null };
        }
        state.backupSettings.lastBackupTime = iso;
      }

      if (_saveState && state) {
        _saveState(state);
      }
      _saveToIndexedDB();

      await _writeToFileSystem();
      _hasPendingChanges = false;
      _lastBackupTime = now;
      _backupCount++;
      _emitStatus();
      console.log(`[Backup] Saved to ${_dirHandle.name}/papirei_backup.json`);
      return;
    } catch (e) {
      console.warn("[Backup] File system write failed:", e);
      // Permission may have been revoked
      _isConnected = false;
      _emitStatus();
    }
  }

  // IndexedDB is always saved via notifyChange, so we're covered there
}

function _performBackupSync() {
  // Synchronous-ish save for beforeunload (best effort)
  _saveToIndexedDB();
}

async function _writeToFileSystem() {
  if (!_dirHandle || !_getState) return;

  const state = _getState();
  const data = JSON.stringify(state, null, 2);

  // Verify we still have permission
  const perm = await _dirHandle.queryPermission({ mode: "readwrite" });
  if (perm !== "granted") {
    _isConnected = false;
    throw new Error("Permission revoked");
  }

  const fileHandle = await _dirHandle.getFileHandle("papirei_backup.json", {
    create: true,
  });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  await writable.close();
}

function _emitStatus() {
  if (_onStatusChange) {
    _onStatusChange(getBackupStatus());
  }
}
