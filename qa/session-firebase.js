// Local-only cross-tab QA backend. A Web Lock alone cannot ensure that
// another renderer's localStorage cache has received the last write.
import * as memory from '../src/test/firebase-mock';
const key = 'poker-session-qa-database';
const shared = location.pathname.endsWith('/session-eviction.html') || new URLSearchParams(location.search).has('shared');
const channel = shared && new BroadcastChannel(key);
const database = shared && await new Promise((resolve, reject) => {
  const request = indexedDB.open(key, 1);
  request.onupgradeneeded = () => request.result.createObjectStore('fixture');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => resolve(request.result);
});

// Each operation sees the latest committed fixture. Use a single IndexedDB
// transaction for read, mutation and write across all browser processes.
function transact(fn, write = false) {
  if (!shared) return fn();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('fixture', write ? 'readwrite' : 'readonly');
    const store = tx.objectStore('fixture');
    const request = store.get(key);
    let result, changed = false;
    request.onsuccess = () => {
      const saved = request.result;
      if (saved && saved !== JSON.stringify(memory.__mock.getStore())) {
        memory.__mock.setStore(JSON.parse(saved));
      }
      // The mock mutates synchronously and returns an already settled
      // promise. Queue the put before leaving this IDB callback.
      result = fn?.();
      if (!write) return;
      const next = JSON.stringify(memory.__mock.getStore());
      changed = next !== saved;
      if (changed) store.put(next, key);
    };
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => {
      if (changed) channel.postMessage('refresh');
      resolve(result);
    };
  });
}
if (shared) {
  channel.onmessage = () => transact();
  await transact();
}
const write = fn => transact(fn, true);
export const { db, ref, onValue, onDisconnect, push, serverTimestamp } = memory;
export const get = (...args) => transact(() => memory.get(...args));
export const set = (...args) => write(() => memory.set(...args));
export const update = (...args) => write(() => memory.update(...args));
export const remove = (...args) => write(() => memory.remove(...args));
export const runTransaction = (...args) => write(() => memory.runTransaction(...args));
