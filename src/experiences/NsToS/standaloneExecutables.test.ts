import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  STANDALONE_EXECUTABLES, findStandaloneExecutable, findStandaloneByBareName, tosOnlyDialogText,
} from "./standaloneExecutables";
import { FileSystemStore } from "../NsDoors97/filesystem/FileSystemStore";
import type { StorageAdapter } from "../NsDoors97/filesystem/StorageAdapter";
import { ROOT_ID, type FSNode } from "../NsDoors97/filesystem/types";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) => readFileSync(join(REPO, path), "utf8");

class MemoryAdapter implements StorageAdapter {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

function walk(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, exts));
    else if (exts.some((ext) => name.endsWith(ext))) out.push(path);
  }
  return out;
}

/** Module specifiers a source file imports (static, dynamic and re-exports). */
function importsOf(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const specs: string[] = [];
  for (const m of src.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g)) specs.push(m[1]);
  return specs;
}

const toPosix = (p: string) => p.split(sep).join("/");

describe("NS-TOS standalone executables", () => {
  it("has one well-formed entry per command", () => {
    const commands = STANDALONE_EXECUTABLES.map((exe) => exe.command);
    expect(new Set(commands).size).toBe(commands.length);
    for (const exe of STANDALONE_EXECUTABLES) {
      expect(exe.command).toBe(`${exe.bareName}.EXE`);
      expect(exe.command).toBe(exe.command.toUpperCase());
    }
  });

  it("launches HELL.EXE as an in-app route that needs C:\\EGO, and SHMUP.EXE as a separate page", () => {
    expect(findStandaloneExecutable("hell.exe")).toMatchObject({
      target: { kind: "route", path: "/hell" }, requiresFileInCwd: true,
    });
    expect(findStandaloneExecutable("Shmup.Exe")).toMatchObject({
      target: { kind: "document", url: "/shmup/" }, requiresFileInCwd: false,
    });
    expect(findStandaloneByBareName("hell")?.command).toBe("HELL.EXE");
    expect(findStandaloneExecutable("DOORS")).toBe(undefined);
  });

  it("gives every tos-only double-click the same dialog, naming the file that was opened", () => {
    expect(tosOnlyDialogText("SHMUP.EXE")).toBe(
      "SHMUP.EXE must be launched from NS-TOS.\n\nOpen NS-TOS and type:\n  SHMUP.EXE\n\nDouble-clicking does not work.",
    );
    expect(tosOnlyDialogText("HELL.EXE").includes("  cd EGO\n  HELL.EXE")).toBe(true);
    for (const file of ["src/experiences/NsDoors97/FilesApp.tsx", "src/experiences/NsDoors97/NsDoors97.tsx"]) {
      const src = read(file);
      expect(src.includes("tosOnlyDialogText(file.name)") ? "ok" : `${file} builds its own tos-only text`).toBe("ok");
      expect(src.includes("HELL.EXE must be launched") ? `${file} hard-codes HELL.EXE` : "ok").toBe("ok");
    }
  });

  it("points every route target at a route in App.tsx", () => {
    const app = read("src/App.tsx");
    for (const exe of STANDALONE_EXECUTABLES) {
      if (exe.target.kind !== "route") continue;
      expect(app.includes(`path="${exe.target.path}"`)).toBe(true);
    }
  });

  it("points SHMUP.EXE at the folder the separate SHMUP build writes to", () => {
    const viteConfig = read("games/shmup/vite.config.ts");
    const outDir = /outDir:\s*["']([^"']+)["']/.exec(viteConfig)?.[1];
    expect(toPosix(relative(REPO, resolve(REPO, "games/shmup", outDir ?? "")))).toBe("public/shmup");
    expect(findStandaloneExecutable("SHMUP.EXE")?.target).toEqual({ kind: "document", url: "/shmup/" });
  });

  it("seeds a tos-only file for every executable, so My Doors refuses to double-click them", () => {
    const fs = new FileSystemStore(new MemoryAdapter());
    const found: FSNode[] = [];
    const queue = [ROOT_ID];
    while (queue.length) {
      for (const child of fs.getChildren(queue.pop()!)) {
        if (child.kind === "folder") queue.push(child.id);
        else found.push(child);
      }
    }
    for (const exe of STANDALONE_EXECUTABLES) {
      const files = found.filter((n) => n.kind === "file" && n.name === exe.command);
      expect(files.length > 0).toBe(true);
      for (const f of files) expect(f.kind === "file" && f.appId).toBe("tos-only");
    }
  });
});

describe("standalone dependency boundaries", () => {
  it("keeps the SHMUP bundle free of React and of the Doors app's code", () => {
    const pkgRoot = join(REPO, "games/shmup");
    for (const file of walk(join(pkgRoot, "src"), [".ts", ".tsx"])) {
      for (const spec of importsOf(file)) {
        expect(/^react(-dom|-router-dom)?(\/|$)/.test(spec) ? `${file} imports ${spec}` : "ok").toBe("ok");
        if (!spec.startsWith(".")) continue;
        const target = resolve(dirname(file), spec);
        const inside = target === pkgRoot || target.startsWith(pkgRoot + sep);
        expect(inside ? "ok" : `${toPosix(relative(REPO, file))} imports ${spec}`).toBe("ok");
      }
    }
  });

  it("lets the Doors app import only scrollModel from the SHMUP package", () => {
    // The one deliberate shared module (tile size + scroll speed); see
    // specs/games/shmup/authored-encounters.spec.md.
    const allowed = join(REPO, "games/shmup/src/systems/encounters/scrollModel");
    const shmupRoot = join(REPO, "games/shmup");
    for (const file of walk(join(REPO, "src"), [".ts", ".tsx"])) {
      for (const spec of importsOf(file)) {
        if (!spec.startsWith(".")) continue;
        const target = resolve(dirname(file), spec);
        if (!target.startsWith(shmupRoot + sep)) continue;
        expect(target === allowed ? "ok" : `${toPosix(relative(REPO, file))} imports ${spec}`).toBe("ok");
      }
    }
  });

  it("keeps HELL full-page: no Doors window chrome, and it returns to NS-TOS", () => {
    const hellFiles = walk(join(REPO, "src/experiences/Hellzone"), [".ts", ".tsx"]);
    for (const file of hellFiles) {
      for (const spec of importsOf(file)) {
        const chrome = /components\/(Window|StandaloneWindow|MenuBar)(\/|$)/.test(spec);
        expect(chrome ? `${toPosix(relative(REPO, file))} imports ${spec}` : "ok").toBe("ok");
      }
    }
    expect(hellFiles.some((f) => readFileSync(f, "utf8").includes('"/ns-tos"'))).toBe(true);
  });
});
