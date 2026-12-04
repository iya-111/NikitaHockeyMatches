import assert from "node:assert/strict";
import test from "node:test";
import initSqlJs from "sql.js";
import { initializeDatabase, loadTournamentProgress, saveTournamentProgress } from "../dist/database.js";

test("The SQLite migration preserves the file and tournament progress survives reopening", async (context) => {
  const sqlite = await initSqlJs();
  const legacy = new sqlite.Database();
  legacy.run("PRAGMA user_version = 1");
  let saved = legacy.export();
  legacy.close();
  let writes = 0;
  let closes = 0;
  const indexedDB = {
    open() {
      const request = {
        result: {
          createObjectStore() {},
          transaction() {
            const transaction = {
              abort() {},
              objectStore() {
                return {
                  get() {
                    const read = { result: saved };
                    queueMicrotask(() => {
                      read.onsuccess();
                      transaction.oncomplete();
                    });
                    return read;
                  },
                  add(data) { this.put(data); },
                  put(data) {
                    saved = data.slice();
                    writes++;
                  },
                };
              },
            };
            return transaction;
          },
          close() {
            closes++;
          },
        },
      };
      queueMicrotask(() => {
        if (saved === undefined) request.onupgradeneeded();
        request.onsuccess();
      });
      return request;
    },
  };
  const originalIndexedDB = Object.getOwnPropertyDescriptor(globalThis, "indexedDB");
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: indexedDB });
  globalThis.initSqlJs = async () => sqlite;
  context.after(() => {
    if (originalIndexedDB) {
      Object.defineProperty(globalThis, "indexedDB", originalIndexedDB);
    } else {
      delete globalThis.indexedDB;
    }
    delete globalThis.initSqlJs;
  });

  await initializeDatabase();
  const firstFile = saved;
  await initializeDatabase();

  assert.equal(writes, 1);
  assert.equal(closes, 2);
  assert.equal(saved, firstFile);
  const reopened = new sqlite.Database(saved);
  try {
    assert.deepEqual(reopened.exec("PRAGMA user_version")[0].values, [[2]]);
  } finally {
    reopened.close();
  }

  const empty = await loadTournamentProgress("example");
  assert.deepEqual(empty, { results: [], choice: null });
  const progress = {
    results: [
      { matchId: "first", goals: [3, 3], teams: ["our-team", null], nikitaGoals: 0 },
      { matchId: "other-teams", teams: ["a", "b"], outcome: 0 },
    ],
    choice: { matchId: "second", side: 0, opponentId: "b" },
    lineups: { later: ["a", "b"], future: ["c", null] },
    assignedPlaces: { a: 2 },
    bestPlayerOfTournament: true,
  };
  await saveTournamentProgress("example", empty, progress);
  assert.deepEqual(await loadTournamentProgress("example"), progress);
  assert.deepEqual(await loadTournamentProgress("other"), empty);
  await assert.rejects(saveTournamentProgress("example", empty, empty), /другой вкладке/);
  assert.deepEqual(await loadTournamentProgress("example"), progress);

  saved = undefined;
  await initializeDatabase();
  assert.deepEqual(await loadTournamentProgress("example"), empty);
});
