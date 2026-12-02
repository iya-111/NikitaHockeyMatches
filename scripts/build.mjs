import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const output = "dist";
const workerFile = "service-worker.js";
const packageInfo = JSON.parse(await readFile("package.json", "utf8"));
const version = process.env.APP_VERSION ?? packageInfo.version;
if (!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(version) || version.trim() !== version) {
  throw new Error("APP_VERSION must use the X.Y.Z format, for example 0.1.1");
}

await rm(output, { recursive: true, force: true });
await cp("public", output, { recursive: true });

for (const config of ["tsconfig.json", "tsconfig.worker.json"]) {
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", config], { stdio: "inherit" });
}

const vendor = join(output, "vendor");
await mkdir(vendor);
for (const asset of ["sql-wasm.js", "sql-wasm.wasm"]) {
  await cp(join("node_modules/sql.js/dist", asset), join(vendor, asset));
}
await cp("node_modules/sql.js/LICENSE", join(vendor, "LICENSE"));

const releasePath = join(output, "release.js");
await writeFile(releasePath, (await readFile(releasePath, "utf8")).replace("__APP_VERSION__", version));

const workerPath = join(output, workerFile);
const worker = await readFile(workerPath, "utf8");
const revision = createHash("sha256").update(worker);
const assets = (await readdir(output, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(output.length + 1).replaceAll("\\", "/"))
  .filter((path) => path !== workerFile && path !== "vendor/LICENSE")
  .sort();

for (const path of assets) {
  revision.update(path).update(await readFile(join(output, path)));
}

await writeFile(workerPath, worker
  .replace("__BUILD_REVISION__", revision.digest("hex"))
  .replace("__APP_VERSION__", version)
  .replace('["__BUILD_ASSETS__"]', JSON.stringify(assets)));
