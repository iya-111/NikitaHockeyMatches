import { tournaments } from "./tournaments/catalog.js";
import type { TournamentProgress } from "./tournaments/next-match.js";

const storageName = "nikita-hockey-matches";
const storeName = "sqlite";
const databaseKey = "main";
const schemaVersion = 2;

function loadSQLite() {
  return initSqlJs({
    locateFile: (filename) => new URL(`./vendor/${filename}`, import.meta.url).href,
  });
}

function openStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(storageName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function createProgressSchema(database: SQLiteDatabase): void {
  database.run(`CREATE TABLE tournament_progress (
    tournament_id TEXT PRIMARY KEY NOT NULL,
    progress TEXT NOT NULL
  )`);
  database.run(`PRAGMA user_version = ${schemaVersion}`);
}

async function useDatabase<T>(operation: (database: SQLiteDatabase) => T, write: boolean): Promise<T> {
  const sqlite = await loadSQLite();
  const storage = await openStorage();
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
            if (version < schemaVersion) createProgressSchema(database);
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

export function exportDatabase(): Promise<Uint8Array> {
  return useDatabase((database) => database.export(), false);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isTeams(value: unknown): boolean {
  return Array.isArray(value) && value.length === 2 &&
    value.every((team) => team === null || isId(team)) &&
    (value[0] === null || value[0] !== value[1]);
}

function isProgress(value: unknown): value is TournamentProgress {
  if (!isRecord(value) || !Array.isArray(value.results)) return false;
  const matchIds = new Set<string>();
  for (const result of value.results) {
    if (!isRecord(result) || !isId(result.matchId) || !isTeams(result.teams) || matchIds.has(result.matchId)) return false;
    matchIds.add(result.matchId);
    if (result.goals !== undefined) {
      if (result.outcome !== undefined || !Array.isArray(result.goals) || result.goals.length !== 2 ||
        !result.goals.every((goals) => isNumber(goals, 0, 999)) ||
        (result.nikitaGoals !== undefined && !isNumber(result.nikitaGoals, 0, Math.max(...result.goals)))) return false;
    } else if (result.nikitaGoals !== undefined ||
      (result.outcome !== "draw" && !isNumber(result.outcome, 0, 1))) return false;
  }

  const choice = value.choice;
  if (choice !== null && (!isRecord(choice) || !isId(choice.matchId) || !isNumber(choice.side, 0, 1) ||
    (choice.opponentId !== undefined && !isId(choice.opponentId)))) return false;
  if (value.lineups !== undefined && (!isRecord(value.lineups) ||
    !Object.entries(value.lineups).every(([id, teams]) => isId(id) && isTeams(teams)))) return false;
  if (value.assignedPlaces !== undefined && (!isRecord(value.assignedPlaces) ||
    !Object.entries(value.assignedPlaces).every(([id, place]) => isId(id) && isNumber(place, 1, Number.MAX_SAFE_INTEGER)))) return false;
  return value.bestPlayerOfTournament === undefined || typeof value.bestPlayerOfTournament === "boolean";
}

function matchesCatalog(tournamentId: string, progress: TournamentProgress): boolean {
  const tournament = tournaments.find((item) => item.id === tournamentId);
  if (!tournament) return true;
  const teams = new Set(tournament.groups.flatMap((group) => group.teams.map((team) => team.id)));
  const matches = new Set(tournament.matches.map((match) => match.id));
  const knownTeams = (values: readonly (string | null)[]) => values.every((id) => id === null || teams.has(id));
  return progress.results.every(({ matchId, teams: values }) => matches.has(matchId) && knownTeams(values)) &&
    (!progress.choice || (matches.has(progress.choice.matchId) &&
      (!progress.choice.opponentId || teams.has(progress.choice.opponentId)))) &&
    Object.entries(progress.lineups ?? {}).every(([id, values]) => matches.has(id) && knownTeams(values)) &&
    Object.entries(progress.assignedPlaces ?? {}).every(([id, place]) => teams.has(id) && place <= teams.size);
}

async function readBackup(bytes: Uint8Array): Promise<[string, string][]> {
  const invalid = "Файл не является совместимой резервной копией приложения.";
  if (new TextDecoder().decode(bytes.subarray(0, 16)) !== "SQLite format 3\0") throw new Error(invalid);
  const sqlite = await loadSQLite();
  const backup = new sqlite.Database(bytes);
  try {
    const version = backup.exec("PRAGMA user_version")[0]?.values[0]?.[0];
    if (typeof version === "number" && version > schemaVersion) {
      throw new Error("Для импорта этой базы нужна более новая версия приложения.");
    }
    if (version !== schemaVersion ||
      backup.exec("PRAGMA integrity_check(1)")[0]?.values[0]?.[0] !== "ok" ||
      backup.exec("SELECT type FROM sqlite_schema WHERE name = 'tournament_progress'")[0]?.values[0]?.[0] !== "table") {
      throw new Error(invalid);
    }

    const columns = backup.exec("PRAGMA table_info(tournament_progress)")[0]?.values;
    const expectedColumns = [
      [0, "tournament_id", "TEXT", 1, null, 1],
      [1, "progress", "TEXT", 1, null, 0],
    ];
    if (JSON.stringify(columns) !== JSON.stringify(expectedColumns)) throw new Error(invalid);

    const rows: [string, string][] = [];
    const ids = new Set<string>();
    const records = backup.exec("SELECT tournament_id, progress FROM tournament_progress")[0]?.values ?? [];
    for (const [id, progress] of records) {
      if (!isId(id) || typeof progress !== "string" || ids.has(id)) throw new Error(invalid);
      try {
        const value: unknown = JSON.parse(progress);
        if (!isProgress(value) || !matchesCatalog(id, value)) throw new Error(invalid);
      } catch {
        throw new Error(invalid);
      }
      ids.add(id);
      rows.push([id, progress]);
    }
    return rows;
  } finally {
    backup.close();
  }
}

export async function importDatabase(bytes: Uint8Array, confirmReplacement: () => boolean): Promise<boolean> {
  const rows = await readBackup(bytes);
  if (!confirmReplacement()) return false;
  const sqlite = await loadSQLite();
  const database = new sqlite.Database();
  let replacement: Uint8Array;
  try {
    createProgressSchema(database);
    for (const [id, progress] of rows) {
      database.run("INSERT INTO tournament_progress (tournament_id, progress) VALUES (?, ?)", [id, progress]);
    }
    replacement = database.export();
  } finally {
    database.close();
  }

  const storage = await openStorage();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = storage.transaction(storeName, "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new Error("Запись в локальную базу отменена"));
      transaction.objectStore(storeName).put(replacement, databaseKey);
    });
  } finally {
    storage.close();
  }
  return true;
}
