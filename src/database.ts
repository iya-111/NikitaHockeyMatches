const storageName = "nikita-hockey-matches";
const storeName = "sqlite";
const databaseKey = "main";

export async function initializeDatabase(): Promise<void> {
  const sqlite = await initSqlJs({
    locateFile: (filename) => new URL(`./vendor/${filename}`, import.meta.url).href,
  });

  const storage = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(storageName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  try {
    await new Promise<void>((resolve, reject) => {
      // Одна транзакция защищает первый запуск от одновременного создания двух файлов.
      const transaction = storage.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const read = store.get(databaseKey);
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);

      read.onsuccess = () => {
        try {
          const saved: Uint8Array | undefined = read.result;
          const database = new sqlite.Database(saved);
          try {
            if (saved === undefined) {
              // Версия создаёт заголовок SQLite до появления предметных таблиц.
              database.run("PRAGMA user_version = 1");
              store.add(database.export(), databaseKey);
            } else {
              database.run("PRAGMA user_version");
            }
          } finally {
            database.close();
          }
        } catch (error) {
          reject(error);
          transaction.abort();
        }
      };
    });
  } finally {
    storage.close();
  }
}
