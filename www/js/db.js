const MRDB = (() => {
  const DB_NAME = 'mr-manager-new-db';
  const DB_VERSION = 1;
  const STORES = ['media', 'divisions', 'doctors', 'buyers', 'parcels', 'payments'];
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
          const db = request.result;
          STORES.forEach(store => {
            if (!db.objectStoreNames.contains(store)) {
              db.createObjectStore(store, { keyPath: 'id' });
            }
          });
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return dbPromise;
  }

  async function request(storeName, mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      const req = action(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      transaction.onerror = () => reject(transaction.error);
    });
  }

  async function replaceAll(data) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORES, 'readwrite');
      STORES.forEach(storeName => {
        const store = transaction.objectStore(storeName);
        store.clear();
        (data[storeName] || []).forEach(item => store.put(item));
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  return {
    stores: STORES.slice(),
    getAll: store => request(store, 'readonly', objectStore => objectStore.getAll()),
    put: (store, item) => request(store, 'readwrite', objectStore => objectStore.put(item)),
    delete: (store, id) => request(store, 'readwrite', objectStore => objectStore.delete(id)),
    replaceAll
  };
})();
