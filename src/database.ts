import type { TournamentProgress } from "./tournaments/next-match.js";

const storageName = "nikita-hockey-matches";
const storeName = "sqlite";
const databaseKey = "main";
const schemaVersion = 2;

async function useDatabase<T>(operation: (database: SQLiteDatabase) => T, write: boolean): Promise<T> {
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
    return await new Promise<T>((resolve, reject) => {
      // Чтение и запись одного файла в одной транзакции защищают изменения из разных вкладок.
      const transaction = storage.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const read = store.get(databaseKey);
      let value: T;
      transaction.oncomplete = () => resolve(value);
      transaction.onabort = () => reject(transaction.error ?? new Error("Запись в локальную базу отменена"));

      read.onsuccess = () => {
        try {
          const saved: Uint8Array | undefined = read.result;
          const database = new sqlite.Database(saved);
          try {
            const version = Number(database.exec("PRAGMA user_version")[0].values[0][0]);
            if (version > schemaVersion) throw new Error("Требуется более новая версия приложения");
            if (version < schemaVersion) {
              database.run(`CREATE TABLE tournament_progress (
                tournament_id TEXT PRIMARY KEY NOT NULL,
                progress TEXT NOT NULL
              )`);
              database.run(`PRAGMA user_version = ${schemaVersion}`);
            }
            value = operation(database);
            if (saved === undefined) store.add(database.export(), databaseKey);
            else if (write || version < schemaVersion) store.put(database.export(), databaseKey);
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

export async function initializeDatabase(): Promise<void> {
  await useDatabase(() => undefined, false);
}

function readProgress(database: SQLiteDatabase, tournamentId: string): TournamentProgress {
  const record = database.exec("SELECT progress FROM tournament_progress WHERE tournament_id = ?", [tournamentId]);
  const value = record[0]?.values[0]?.[0];
  return typeof value === "string" ? JSON.parse(value) as TournamentProgress : { results: [], choice: null };
}

export function loadTournamentProgress(tournamentId: string): Promise<TournamentProgress> {
  return useDatabase((database) => readProgress(database, tournamentId), false);
}

export function saveTournamentProgress(
  tournamentId: string, previous: TournamentProgress, next: TournamentProgress,
): Promise<void> {
  return useDatabase((database) => {
    if (JSON.stringify(readProgress(database, tournamentId)) !== JSON.stringify(previous)) {
      throw new Error("Результаты изменились в другой вкладке. Откройте расписание заново.");
    }
    database.run(`INSERT INTO tournament_progress (tournament_id, progress) VALUES (?, ?)
      ON CONFLICT(tournament_id) DO UPDATE SET progress = excluded.progress`,
    [tournamentId, JSON.stringify(next)]);
  }, true);
}
