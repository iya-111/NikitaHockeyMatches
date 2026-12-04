import assert from "node:assert/strict";
import test from "node:test";
import initSqlJs from "sql.js";
import { exportDatabase, importDatabase, initializeDatabase, loadTournamentProgress, saveTournamentProgress } from "../dist/database.js";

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
            let readRequested = false;
            const transaction = {
              abort() {},
              objectStore() {
                return {
                  get() {
                    readRequested = true;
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
                    if (!readRequested) queueMicrotask(() => transaction.oncomplete());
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

  await context.test("Import validates archives before confirmation and replaces saved data only when confirmed", async () => {
    const backup = await exportDatabase();
    const extra = { ...empty, bestPlayerOfTournament: true };
    await saveTournamentProgress("other", empty, extra);
    const before = saved;
    assert.equal(await importDatabase(backup, () => false), false);
    assert.equal(saved, before);

    const incompatible = new sqlite.Database();
    incompatible.run("PRAGMA user_version = 2");
    incompatible.run("CREATE TABLE tournament_progress (tournament_id, progress)");
    const malformedSchema = incompatible.export();
    incompatible.close();

    const damagedProgress = new sqlite.Database(backup.slice());
    damagedProgress.run("UPDATE tournament_progress SET progress = 'not-json'");
    const invalidPayload = damagedProgress.export();
    damagedProgress.close();

    for (const invalid of [new Uint8Array([0, 1]), malformedSchema, invalidPayload]) {
      await assert.rejects(importDatabase(invalid, () => assert.fail("Invalid file reached confirmation")), /копией/);
      assert.equal(saved, before);
    }

    assert.equal(await importDatabase(backup, () => true), true);
    assert.deepEqual(await loadTournamentProgress("example"), progress);
    assert.deepEqual(await loadTournamentProgress("other"), empty);

    saved = new Uint8Array([0, 1]);
    assert.equal(await importDatabase(backup, () => true), true);
    assert.deepEqual(await loadTournamentProgress("example"), progress);
  });

  saved = undefined;
  await initializeDatabase();
  assert.deepEqual(await loadTournamentProgress("example"), empty);
});
