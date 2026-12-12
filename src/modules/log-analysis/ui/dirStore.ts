/** 把用户选过的 Gamelogs 文件夹句柄存在 IndexedDB 里，下次点一下就能继续（浏览器会重新确认读取权限）。 */
const DB = 'eve-multitool-log';
const STORE = 'handles';
const KEY = 'gamelogs';

const open = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T | undefined>((resolve) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

export const saveDirHandle = async (handle: unknown): Promise<void> => void (await run('readwrite', (s) => s.put(handle, KEY)));
export const loadDirHandle = async <T>(): Promise<T | undefined> => (await run<T>('readonly', (s) => s.get(KEY) as IDBRequest<T>)) ?? undefined;
