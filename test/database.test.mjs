import assert from "node:assert/strict";
import test from "node:test";
import initSqlJs from "sql.js";
import { initializeDatabase } from "../dist/database.js";

test("First launch persists a SQLite file and reopening preserves it", async (context) => {
  const sqlite = await initSqlJs();
  let saved;
  let writes = 0;
  let closes = 0;
  const indexedDB = {
    open() {
      const request = {
        result: {
          createObjectStore() {},
          transaction() {
            const transaction = {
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
                  add(data) {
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
    assert.deepEqual(reopened.exec("PRAGMA user_version")[0].values, [[1]]);
  } finally {
    reopened.close();
  }
});
