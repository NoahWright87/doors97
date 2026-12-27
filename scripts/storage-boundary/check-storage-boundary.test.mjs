// Fixture tests for scripts/check-storage-boundary.mjs (#253).
// Run with: node --test scripts/storage-boundary/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scanTree, scanSource, compareToBaseline } from "../check-storage-boundary.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CHECK = join(HERE, "..", "check-storage-boundary.mjs");
const BAD = join(HERE, "fixtures", "bad");
const GOOD = join(HERE, "fixtures", "good");
const NO_BASELINE = join(HERE, "fixtures", "no-such-baseline.json");

const apisIn = (hits, file) => hits.filter((h) => h.file === file).map((h) => h.api).sort();

test("GUI app code that bypasses the filesystem fails, every way it tries", () => {
  const hits = scanTree(BAD);
  assert.deepEqual(apisIn(hits, "src/experiences/Solitaire/Solitaire.tsx"), [
    "indexedDB",       // indexedDB.open
    "localStorage",    // bare global
    "localStorage",    // globalThis["localStorage"]
    "localStorage",    // const { localStorage: ls } = window
    "localStorage",    // w.localStorage (alias)
    "sessionStorage",  // window.sessionStorage
  ]);
});

test("OS shell code that uses backend internals, OPFS or CacheStorage fails", () => {
  const hits = scanTree(BAD);
  assert.deepEqual(apisIn(hits, "src/experiences/NsDoors97/shellSettings.ts"), [
    "LocalStorageAdapter",            // import
    "LocalStorageAdapter",            // new LocalStorageAdapter()
    "Storage",                        // Storage.prototype
    "caches",                         // self.caches
    "navigator.storage.getDirectory", // OPFS
  ]);
});

test("separately built game code that reads the shared blob fails", () => {
  const hits = scanTree(BAD);
  assert.deepEqual(apisIn(hits, "games/demo/src/save.ts"), [
    "\"ns97_fs_v1\" (filesystem blob key)",
    "localStorage",
  ]);
});

test("code that uses the filesystem, plus the approved backend, passes", () => {
  assert.deepEqual(scanTree(GOOD), []);
});

test("comments, strings, type names and unrelated properties are not reported", () => {
  const src = [
    "// localStorage in a comment",
    "/** sessionStorage in a doc comment */",
    "const msg = 'saved to localStorage';",
    "function f(s: Storage, t: typeof localStorage): IDBDatabase | null { return null; }",
    "const o = { caches: 1 }; o.caches += 1;",
    "interface X { indexedDB: string }",
  ].join("\n");
  assert.deepEqual(scanSource("src/x.ts", src), []);
});

test("the CLI exits non-zero with path, line and API on a violation", () => {
  const r = spawnSync(process.execPath, [CHECK, "--root", BAD, "--baseline", NO_BASELINE], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /src\/experiences\/Solitaire\/Solitaire\.tsx:4:\d+ {2}localStorage/);
  assert.match(r.stderr, /Persist through the virtual filesystem/);
});

test("the CLI passes on clean code, even in strict mode", () => {
  const r = spawnSync(process.execPath, [CHECK, "--root", GOOD, "--strict"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("the baseline allows known debt but not growth", () => {
  const hits = scanTree(BAD).filter((h) => h.file === "games/demo/src/save.ts");
  const exact = { "games/demo/src/save.ts": { localStorage: 1, "\"ns97_fs_v1\" (filesystem blob key)": 1 } };
  assert.equal(compareToBaseline(hits, exact).violations.length, 0);

  const tooSmall = { "games/demo/src/save.ts": { localStorage: 0, "\"ns97_fs_v1\" (filesystem blob key)": 1 } };
  assert.equal(compareToBaseline(hits, tooSmall).violations.length, 1);

  const stale = { ...exact, "src/gone.ts": { localStorage: 2 } };
  const { violations, shrinkable } = compareToBaseline(hits, stale);
  assert.equal(violations.length, 0);
  assert.deepEqual(shrinkable, [{ file: "src/gone.ts", api: "localStorage", allowed: 2, now: 0 }]);
});
