// Keeps the RepairDesk token encrypted at rest. The key is generated in this
// browser and marked non-extractable, so neither it nor the token can be read
// out of the stored files as text. Anyone who can use this browser profile can
// still use the extension, which is why the token should have few permissions.
import { api } from './platform.js';

const DB = 'vault';
const STORE = 'keys';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, run) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function getKey(create) {
  const existing = await withStore('readonly', (s) => s.get('token'));
  if (existing || !create) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await withStore('readwrite', (s) => s.put(key, 'token'));
  return key;
}

const toText = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function saveToken(token) {
  const key = await getKey(true);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  await api.storage.local.set({ token: { iv: toText(iv), data: toText(data) } });
}

export async function readToken() {
  const { token } = await api.storage.local.get('token');
  if (!token) return null;
  try {
    const key = await getKey(false);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(token.iv) }, key, toBytes(token.data));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export async function clearToken() {
  await api.storage.local.remove('token');
  await withStore('readwrite', (s) => s.delete('token'));
}
