// Pictures and models of the open project in the browser. They are too large for
// the local storage, where the rest of the autosave is.

const [NAME, STORE, KEY] = ["jamlong", "assets", "autosave"];
type Assets = Record<string, string>;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const asked = indexedDB.open(NAME, 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(STORE);
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });
}

async function use<T>(
  mode: IDBTransactionMode,
  what: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const base = await open();
  try {
    return await new Promise((resolve, reject) => {
      const change = base.transaction(STORE, mode);
      const asked = what(change.objectStore(STORE));
      change.oncomplete = () => resolve(asked.result);
      change.onerror = () => reject(change.error);
      change.onabort = () => reject(change.error);
    });
  } finally {
    base.close();
  }
}

export const saveAssets = (assets: Assets) =>
  use("readwrite", (store) => store.put(assets, KEY));

export const loadAssets = async (): Promise<Assets> =>
  (await use("readonly", (store) => store.get(KEY))) ?? {};
