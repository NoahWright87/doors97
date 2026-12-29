#!/usr/bin/env node
// Storage boundary check (#253).
//
// All persisted app and OS data goes through the Doors 97 virtual filesystem.
// Raw browser storage APIs may only be touched inside the filesystem backend
// (APPROVED_PATHS below). This script parses every production source file
// with the TypeScript compiler (already a devDependency — no new packages)
// and reports any raw storage access outside that backend.
//
// Usage:
//   node scripts/check-storage-boundary.mjs              check against the debt baseline
//   node scripts/check-storage-boundary.mjs --strict     ignore the baseline (final, zero-debt mode)
//   node scripts/check-storage-boundary.mjs --update     rewrite the baseline to the current state
//   node scripts/check-storage-boundary.mjs --root DIR   scan another tree (used by the fixture tests)
//   node scripts/check-storage-boundary.mjs --ceiling FILE
//        also fail if the baseline raises any count above FILE (CI passes the
//        base branch's baseline here, so a PR can't grow the debt list)
//
// Exit status is non-zero whenever a violation is not covered by the baseline.
// There is deliberately no inline "disable" comment: the only ways to allow
// access are APPROVED_PATHS and the baseline, both of which show up in review.

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

// ── Policy ───────────────────────────────────────────────────────────────────

/** Directories scanned for production source. */
export const SCAN_ROOTS = ["src", "games"];

/** The only places raw storage access is allowed. Keep this list short and explicit. */
export const APPROVED_PATHS = ["src/experiences/NsDoors97/filesystem/"];

const SOURCE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "public", "coverage"]);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

/** Always a storage API, whatever object it is read from. */
const STRONG_NAMES = new Set(["localStorage", "sessionStorage", "indexedDB"]);
/** Storage APIs whose names are also ordinary words; flagged as bare globals or on a global object. */
const WEAK_NAMES = new Set(["caches", "showDirectoryPicker", "showOpenFilePicker", "showSaveFilePicker"]);
/** Constructors/interfaces flagged only when used as values (not as type annotations). */
const VALUE_ONLY_NAMES = new Set([
  "Storage", "CacheStorage", "IDBFactory", "IDBDatabase", "IDBKeyRange", "IDBObjectStore",
  "IDBTransaction", "IDBRequest", "IDBOpenDBRequest", "IDBCursor", "IDBCursorWithValue", "IDBIndex",
  "IDBVersionChangeEvent",
]);
const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self", "top", "parent", "frames"]);
/** Backend internals that only the filesystem layer may import or name. */
const BACKEND_INTERNALS = new Set(["LocalStorageAdapter"]);
/** The serialized filesystem blob's storage key. */
const FS_BLOB_KEYS = new Set(["ns97_fs_v1"]);

const REMEDIATION =
  "Persist through the virtual filesystem (fsStore / the filesystem facade) instead. " +
  "Legacy-key imports belong in src/experiences/NsDoors97/filesystem/.";

// ── Scanning ─────────────────────────────────────────────────────────────────

function toPosix(p) { return p.split(sep).join("/"); }

function listSourceFiles(root) {
  const out = [];
  for (const scanRoot of SCAN_ROOTS) {
    const start = join(root, scanRoot);
    if (!existsSync(start)) continue;
    const stack = [start];
    while (stack.length) {
      const dir = stack.pop();
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (!SKIP_DIRS.has(name)) stack.push(path);
        } else if (SOURCE_EXTS.some((ext) => name.endsWith(ext)) && !TEST_FILE.test(name) && !name.endsWith(".d.ts")) {
          out.push(path);
        }
      }
    }
  }
  return out.sort();
}

function isApproved(relPath) {
  return APPROVED_PATHS.some((p) => relPath.startsWith(p));
}

function isInTypePosition(node) {
  for (let n = node.parent; n; n = n.parent) {
    if (ts.isTypeNode(n) || ts.isHeritageClause(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return true;
    if (ts.isExpression(n) && !ts.isExpressionWithTypeArguments(n)) return false;
    if (ts.isStatement(n) || ts.isSourceFile(n)) return false;
  }
  return false;
}

function isGlobalObject(expr) {
  return ts.isIdentifier(expr) && GLOBAL_OBJECTS.has(expr.text);
}

/** Identifier positions that name something rather than read a variable. */
function isNonReferenceName(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isMethodDeclaration(p) ||
       ts.isPropertySignature(p) || ts.isMethodSignature(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p) ||
       ts.isEnumMember(p)) && p.name === node) return true;
  if (ts.isBindingElement(p) && (p.propertyName === node || (p.name === node && !p.propertyName))) return true;
  if ((ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) && (p.propertyName === node || p.name === node)) return true;
  if (ts.isQualifiedName(p)) return true;
  if (ts.isJsxAttribute(p)) return true;
  if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return true;
  return false;
}

export function scanSource(relPath, text) {
  const kind = relPath.endsWith("x") ? ts.ScriptKind.TSX : (relPath.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const sf = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, kind);
  const hits = [];
  const add = (node, api) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    hits.push({ file: relPath, line: line + 1, col: character + 1, api });
  };

  const visit = (node) => {
    // Bare global reference: localStorage.getItem(...), caches.open(...)
    if (ts.isIdentifier(node) && !isNonReferenceName(node) && !isInTypePosition(node)) {
      const name = node.text;
      if (STRONG_NAMES.has(name) || WEAK_NAMES.has(name) || VALUE_ONLY_NAMES.has(name) || BACKEND_INTERNALS.has(name)) {
        add(node, name);
      }
    }

    // window.localStorage, foo.sessionStorage, globalThis.caches, navigator.storage.getDirectory
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      if (STRONG_NAMES.has(name)) add(node.name, name);
      else if ((WEAK_NAMES.has(name) || VALUE_ONLY_NAMES.has(name)) && isGlobalObject(node.expression)) add(node.name, name);
      else if (name === "getDirectory" && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "storage") {
        add(node.name, "navigator.storage.getDirectory");
      }
    }

    // window["localStorage"], self['indexedDB']
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
      const name = node.argumentExpression.text;
      if (STRONG_NAMES.has(name)) add(node.argumentExpression, name);
      else if ((WEAK_NAMES.has(name) || VALUE_ONLY_NAMES.has(name)) && isGlobalObject(node.expression)) add(node.argumentExpression, name);
      else if (name === "getDirectory") add(node.argumentExpression, "navigator.storage.getDirectory");
    }

    // const { localStorage } = window;  const { localStorage: ls } = globalThis;
    if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const key = node.propertyName ?? node.name;
      const name = ts.isIdentifier(key) || ts.isStringLiteralLike(key) ? key.text : undefined;
      if (name && (STRONG_NAMES.has(name) || WEAK_NAMES.has(name) || VALUE_ONLY_NAMES.has(name))) add(key, name);
    }

    // import { LocalStorageAdapter } from "...filesystem"
    if (ts.isImportSpecifier(node)) {
      const name = (node.propertyName ?? node.name).text;
      if (BACKEND_INTERNALS.has(name)) add(node, name);
    }

    // The serialized filesystem blob's key
    if (ts.isStringLiteralLike(node) && FS_BLOB_KEYS.has(node.text)) add(node, `"${node.text}" (filesystem blob key)`);

    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

export function scanTree(root) {
  const hits = [];
  for (const file of listSourceFiles(root)) {
    const rel = toPosix(relative(root, file));
    if (isApproved(rel)) continue;
    hits.push(...scanSource(rel, readFileSync(file, "utf8")));
  }
  return hits;
}

/** { file: { api: count } } */
export function countHits(hits) {
  const counts = {};
  for (const h of hits) {
    counts[h.file] ??= {};
    counts[h.file][h.api] = (counts[h.file][h.api] ?? 0) + 1;
  }
  return counts;
}

/** Hits not covered by the baseline, plus baseline entries that can now shrink. */
export function compareToBaseline(hits, baseline) {
  const counts = countHits(hits);
  const violations = [];
  for (const h of hits) {
    const allowed = baseline[h.file]?.[h.api] ?? 0;
    if (counts[h.file][h.api] > allowed) violations.push(h);
  }
  const shrinkable = [];
  for (const [file, apis] of Object.entries(baseline)) {
    for (const [api, allowed] of Object.entries(apis)) {
      const now = counts[file]?.[api] ?? 0;
      if (now < allowed) shrinkable.push({ file, api, allowed, now });
    }
  }
  return { violations, shrinkable };
}

/** Baseline entries that are higher than the ceiling (the base branch's baseline). */
export function baselineGrowth(baseline, ceiling) {
  const grown = [];
  for (const [file, apis] of Object.entries(baseline)) {
    for (const [api, count] of Object.entries(apis)) {
      const allowed = ceiling[file]?.[api] ?? 0;
      if (count > allowed) grown.push({ file, api, allowed, now: count });
    }
  }
  return grown;
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function main(argv) {
  const strict = argv.includes("--strict");
  const update = argv.includes("--update");
  const rootIdx = argv.indexOf("--root");
  const root = rootIdx >= 0 ? argv[rootIdx + 1] : join(SCRIPT_DIR, "..");
  const baselineIdx = argv.indexOf("--baseline");
  const baselinePath = baselineIdx >= 0 ? argv[baselineIdx + 1] : join(SCRIPT_DIR, "storage-boundary-baseline.json");

  const hits = scanTree(root);

  if (update) {
    const counts = countHits(hits);
    const sorted = Object.fromEntries(Object.keys(counts).sort().map((f) => [f, counts[f]]));
    writeFileSync(baselinePath, JSON.stringify(sorted, null, 2) + "\n");
    console.log(`Wrote ${Object.keys(sorted).length} files of known storage debt to ${toPosix(relative(process.cwd(), baselinePath))}.`);
    return 0;
  }

  const baseline = strict || !existsSync(baselinePath) ? {} : JSON.parse(readFileSync(baselinePath, "utf8"));
  const { violations, shrinkable } = compareToBaseline(hits, baseline);

  const ceilingIdx = argv.indexOf("--ceiling");
  if (ceilingIdx >= 0 && !strict) {
    const ceilingPath = argv[ceilingIdx + 1];
    if (ceilingPath && existsSync(ceilingPath)) {
      const grown = baselineGrowth(baseline, JSON.parse(readFileSync(ceilingPath, "utf8")));
      if (grown.length) {
        console.error("Storage boundary check failed: the baseline may only shrink, but this change raises it.\n");
        for (const g of grown) console.error(`  ${g.file}: ${g.api} ${g.allowed} -> ${g.now}`);
        console.error(`\n${REMEDIATION}`);
        return 1;
      }
    } else {
      console.log("No baseline on the base branch yet; skipping the baseline-growth check.");
    }
  }

  if (shrinkable.length && !strict) {
    console.log("Storage debt went down. Shrink the baseline with `npm run check:storage -- --update`:");
    for (const s of shrinkable) console.log(`  ${s.file}: ${s.api} ${s.allowed} -> ${s.now}`);
    console.log("");
  }

  if (violations.length === 0) {
    const debt = hits.length;
    console.log(strict
      ? "Storage boundary check passed (strict): no raw storage access outside the filesystem backend."
      : `Storage boundary check passed. ${debt} known raw storage access${debt === 1 ? "" : "es"} remain in the baseline.`);
    return 0;
  }

  console.error(`Storage boundary check failed: ${violations.length} raw storage access${violations.length === 1 ? "" : "es"} outside the filesystem backend.\n`);
  for (const v of violations) console.error(`  ${v.file}:${v.line}:${v.col}  ${v.api}`);
  console.error(`\n${REMEDIATION}`);
  console.error(`Approved backend paths: ${APPROVED_PATHS.join(", ")}`);
  return 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = main(process.argv.slice(2));
}
