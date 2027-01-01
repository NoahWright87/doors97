import { describe, it, expect } from "vitest";
import { FileSystemStore } from "./FileSystemStore";
import type { StorageAdapter } from "./StorageAdapter";
import { SYSTEM_INI_ID, SCREENSAVER_SETTINGS_ID, BOOTLOG_ID, SYSTEM_ID, DOCUMENTS_ID, NS_ART_BACKUP_ID, ROOT_ID, type FSNode } from "./types";
import { parseIni } from "./ini";
import {
  LEGACY_DESKTOP_KEY, LEGACY_SCREENSAVER_KEY, LEGACY_BOOT_KEY,
} from "./legacyShellSettings";

class MemoryAdapter implements StorageAdapter {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
  removeItem(key: string) { this.data.delete(key); }
}

const LEGACY_SCREENSAVER = {
  screensaver: "starfield",
  waitMinutes: 5,
  settings: { starfield: { speed: 12, starCount: 800 } },
};

function iniOf(fs: FileSystemStore) {
  return parseIni(fs.getFile(SYSTEM_INI_ID)!.content);
}

describe("legacy shell settings import", () => {
  it("creates the shell settings files on a fresh install", () => {
    const fs = new FileSystemStore(new MemoryAdapter());
    expect(fs.getFile(SCREENSAVER_SETTINGS_ID)?.parentId).toBe(SYSTEM_ID);
    expect(fs.getFile(BOOTLOG_ID)?.parentId).toBe(SYSTEM_ID);
    const ini = fs.getFile(SYSTEM_INI_ID)!;
    expect(ini.modifiedAt).toBe(ini.createdAt); // still unedited
  });

  it("imports legacy keys into system.ini, SCRNSAVE.DAT and BOOTLOG.TXT, then removes them", () => {
    const adapter = new MemoryAdapter();
    adapter.setItem(LEGACY_DESKTOP_KEY, JSON.stringify({
      bgType: "noahsoft", solidColor: "#123456", wallpaperPreset: "arch", wallpaperFit: "contain",
    }));
    adapter.setItem(LEGACY_SCREENSAVER_KEY, JSON.stringify(LEGACY_SCREENSAVER));
    adapter.setItem(LEGACY_BOOT_KEY, "1700000000000");

    const fs = new FileSystemStore(adapter);

    const ini = iniOf(fs);
    expect(ini.Desktop).toMatchObject({
      Background: "noahsoft", Color: "#123456", Wallpaper: "arch", WallpaperFit: "contain",
    });
    expect(ini.Screen).toMatchObject({
      ScreenSaverActive: "1", ScreenSaverTimeout: "5", ScreenSaver: "starfield",
    });
    const sysIni = fs.getFile(SYSTEM_INI_ID)!;
    expect(sysIni.modifiedAt).toBeGreaterThan(sysIni.createdAt); // now authoritative
    expect(JSON.parse(fs.getFile(SCREENSAVER_SETTINGS_ID)!.content)).toEqual(LEGACY_SCREENSAVER.settings);
    expect(fs.getFile(BOOTLOG_ID)!.content).toBe("LastBoot=1700000000000\n");

    expect(adapter.getItem(LEGACY_DESKTOP_KEY)).toBeNull();
    expect(adapter.getItem(LEGACY_SCREENSAVER_KEY)).toBeNull();
    expect(adapter.getItem(LEGACY_BOOT_KEY)).toBeNull();
  });

  it("survives a reload and does not import twice", () => {
    const adapter = new MemoryAdapter();
    adapter.setItem(LEGACY_SCREENSAVER_KEY, JSON.stringify(LEGACY_SCREENSAVER));
    const first = new FileSystemStore(adapter);
    first.writeFile(SCREENSAVER_SETTINGS_ID, JSON.stringify({ fireworks: { burstRate: 90 } }));

    const reloaded = new FileSystemStore(adapter);
    expect(JSON.parse(reloaded.getFile(SCREENSAVER_SETTINGS_ID)!.content))
      .toEqual({ fireworks: { burstRate: 90 } });
    expect(iniOf(reloaded).Screen.ScreenSaver).toBe("starfield");
  });

  it("adds the new files to an existing filesystem and keeps an edited system.ini", () => {
    const adapter = new MemoryAdapter();
    new FileSystemStore(adapter);

    // Simulate an older session: no shell files yet, a system.ini the user
    // edited earlier, plus stale legacy keys
    const entries = JSON.parse(adapter.getItem("ns97_fs_v1")!) as [string, FSNode][];
    const older = entries
      .filter(([id]) => id !== SCREENSAVER_SETTINGS_ID && id !== BOOTLOG_ID)
      .map(([id, node]): [string, FSNode] => {
        if (id !== SYSTEM_INI_ID || node.kind !== "file") return [id, node];
        return [id, {
          ...node,
          content: node.content.replace("Color=#cc4400", "Color=#00ff00"),
          modifiedAt: node.createdAt + 60_000,
        }];
      });
    adapter.setItem("ns97_fs_v1", JSON.stringify(older));
    adapter.setItem(LEGACY_DESKTOP_KEY, JSON.stringify({ bgType: "noahsoft", solidColor: "#123456" }));
    adapter.setItem(LEGACY_SCREENSAVER_KEY, JSON.stringify(LEGACY_SCREENSAVER));

    const fs = new FileSystemStore(adapter);
    expect(fs.getFile(SCREENSAVER_SETTINGS_ID)).toBeDefined();
    expect(fs.getFile(BOOTLOG_ID)).toBeDefined();
    // The edited system.ini was already authoritative, so the stale key is dropped
    expect(iniOf(fs).Desktop).toMatchObject({ Background: "solid", Color: "#00ff00" });
    expect(iniOf(fs).Screen.ScreenSaver).toBe("(None)");
    // Per-screensaver settings only ever lived in the legacy key, so they are kept
    expect(JSON.parse(fs.getFile(SCREENSAVER_SETTINGS_ID)!.content)).toEqual(LEGACY_SCREENSAVER.settings);
    expect(adapter.getItem(LEGACY_DESKTOP_KEY)).toBeNull();
    expect(adapter.getItem(LEGACY_SCREENSAVER_KEY)).toBeNull();
  });

  it("ignores unreadable legacy values", () => {
    const adapter = new MemoryAdapter();
    adapter.setItem(LEGACY_DESKTOP_KEY, "{not json");
    adapter.setItem(LEGACY_BOOT_KEY, "garbage");
    const fs = new FileSystemStore(adapter);
    const ini = fs.getFile(SYSTEM_INI_ID)!;
    expect(ini.modifiedAt).toBe(ini.createdAt);
    expect(fs.getFile(BOOTLOG_ID)!.content).toBe("");
  });

  it("keeps the legacy keys when the imported tree can't be saved", () => {
    class FullAdapter extends MemoryAdapter {
      full = false;
      setItem(key: string, value: string) { if (!this.full) super.setItem(key, value); }
    }
    const adapter = new FullAdapter();
    adapter.setItem(LEGACY_SCREENSAVER_KEY, JSON.stringify(LEGACY_SCREENSAVER));
    adapter.setItem(LEGACY_BOOT_KEY, "1700000000000");
    adapter.full = true; // storage quota exceeded: saves are silently dropped

    new FileSystemStore(adapter);
    expect(adapter.getItem(LEGACY_SCREENSAVER_KEY)).toBe(JSON.stringify(LEGACY_SCREENSAVER));
    expect(adapter.getItem(LEGACY_BOOT_KEY)).toBe("1700000000000");
  });

  it("keeps the user's files when a migration step throws, instead of re-seeding", () => {
    const adapter = new MemoryAdapter();
    const original = new FileSystemStore(adapter);
    const keep = original.createFile(DOCUMENTS_ID, "keep.txt", { content: "mine" });
    const documentCount = original.getChildren(DOCUMENTS_ID).length;

    // A missing stable node sends migrate() walking down from C:\, where a
    // damaged entry (a name that isn't a string) makes it throw.
    const entries = (JSON.parse(adapter.getItem("ns97_fs_v1")!) as [string, unknown][])
      .filter(([id]) => id !== NS_ART_BACKUP_ID);
    entries.push(["fs:broken", { id: "fs:broken", kind: "folder", name: 5, parentId: ROOT_ID }]);
    adapter.setItem("ns97_fs_v1", JSON.stringify(entries));

    const reloaded = new FileSystemStore(adapter);
    expect(reloaded.getFile(keep.id)?.content).toBe("mine");
    // A re-seed would have added a second copy of every seeded document
    expect(reloaded.getChildren(DOCUMENTS_ID).length).toBe(documentCount);
  });
});
