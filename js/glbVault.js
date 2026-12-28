// IndexedDB Persistent Vault for MapStudio Pro (.GLB / .GLTF / .PNG assets)
// Keeps uploaded Vehicle, Happy Kids, and 3D Flag models saved permanently across page reloads.

const DB_NAME = 'mapstudio_glb_vault_v1';
const STORE_NAME = 'assets';
const DB_VERSION = 1;

function openVaultDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open GLB Vault'));
  });
}

export async function saveVaultAsset(key, file) {
  if (!key || !file) return false;
  try {
    const db = await openVaultDB();
    const record = {
      name: file.name || `${key}.glb`,
      type: file.type || 'application/octet-stream',
      blob: file,
      savedAt: Date.now()
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadVaultAsset(key) {
  if (!key) return null;
  try {
    const db = await openVaultDB();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record || !record.blob) return null;
    return new File([record.blob], record.name || `${key}.glb`, {
      type: record.type || record.blob.type || 'application/octet-stream',
      lastModified: record.savedAt || Date.now()
    });
  } catch {
    return null;
  }
}

export async function deleteVaultAsset(key) {
  if (!key) return false;
  try {
    const db = await openVaultDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}
