// Pictures and models of the open projects in the browser. They are too large
// for the local storage, where the rest of the autosave is.

const [NAME, STORE] = ["jamlong", "assets"];
type Assets = Record<string, string>;
/** The ID of an open model. Before there could be several, it was "autosave". */
type Key = number | "autosave";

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

export const saveAssets = (key: Key, assets: Assets) =>
  use("readwrite", (store) => store.put(assets, key));

export const loadAssets = async (key: Key): Promise<Assets> =>
  (await use("readonly", (store) => store.get(key))) ?? {};

export const dropAssets = (key: Key) =>
  use("readwrite", (store) => store.delete(key));
