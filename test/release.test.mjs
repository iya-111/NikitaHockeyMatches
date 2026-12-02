import assert from "node:assert/strict";
import test from "node:test";
import { isNewerVersion } from "../dist/release.js";

test("Version comparison orders major, minor and patch numerically", () => {
  assert.equal(isNewerVersion("1.0.0", "0.99.99"), true);
  assert.equal(isNewerVersion("1.10.0", "1.9.9"), true);
  assert.equal(isNewerVersion("1.9.10", "1.9.9"), true);
  assert.equal(isNewerVersion("1.9.9", "1.10.0"), false);
  assert.equal(isNewerVersion("1.9.9", "1.9.9"), false);
  assert.equal(isNewerVersion("1.09.9", "1.9.0"), false);
  assert.equal(isNewerVersion("1.9.9-beta", "1.9.0"), false);
});
