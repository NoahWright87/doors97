// One-time import of OS shell settings that older sessions kept in raw
// browser-storage keys, outside the virtual filesystem.
//
// This module lives in the filesystem backend directory on purpose: it is the
// only shell code that still knows the legacy keys, and it reads them through
// the StorageAdapter, never through browser storage directly. Each legacy key
// is copied into its filesystem home; FileSystemStore removes it once that
// copy is saved, so running this again is a no-op.
//
//   ns-desktop-settings   -> [Desktop] in C:\System\system.ini
//   ns-screensaver-config -> [Screen]  in C:\System\system.ini (selection + timeout)
//                            C:\System\SCRNSAVE.DAT              (per-screensaver settings)
//   ns_doors_last_boot    -> C:\System\BOOTLOG.TXT

import type { FSFile } from "./types";
import { SYSTEM_INI_ID, SCREENSAVER_SETTINGS_ID, BOOTLOG_ID } from "./types";
import type { StorageAdapter } from "./StorageAdapter";
import { updateIniSection } from "./ini";

export const LEGACY_DESKTOP_KEY     = "ns-desktop-settings";
export const LEGACY_SCREENSAVER_KEY = "ns-screensaver-config";
export const LEGACY_BOOT_KEY        = "ns_doors_last_boot";

/** The slice of FileSystemStore this import needs (kept narrow for tests). */
export interface LegacyImportTarget {
  getFile(id: string): FSFile | undefined;
  writeFile(id: string, content: string): void;
}

function readJson(adapter: StorageAdapter, key: string): Record<string, unknown> | null {
  const raw = adapter.getItem(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** True when any legacy shell-settings key is still present. */
export function hasLegacyShellSettings(adapter: StorageAdapter): boolean {
  return [LEGACY_DESKTOP_KEY, LEGACY_SCREENSAVER_KEY, LEGACY_BOOT_KEY]
    .some((key) => adapter.getItem(key) !== null);
}

/**
 * Shell settings read system.ini only once it has been edited, so mark it
 * edited even when the write lands in the same millisecond as seeding.
 * Run the import inside fsStore.batch() so this bump is included in the save.
 */
function markModified(store: LegacyImportTarget, id: string): void {
  const file = store.getFile(id);
  if (file && file.modifiedAt <= file.createdAt) file.modifiedAt = file.createdAt + 1;
}

/** Copies legacy keys into the filesystem; returns the keys that are now safe to remove. */
export function importLegacyShellSettings(store: LegacyImportTarget, adapter: StorageAdapter): string[] {
  const desktop = readJson(adapter, LEGACY_DESKTOP_KEY);
  const screensaver = readJson(adapter, LEGACY_SCREENSAVER_KEY);
  const lastBoot = adapter.getItem(LEGACY_BOOT_KEY);

  // ── Desktop + screensaver selection → system.ini ──────────────────────────
  // Before this import, the legacy keys were only consulted while system.ini
  // was still unedited. Once it was edited it was authoritative and the keys
  // were stale copies, so only import them into an unedited system.ini.
  const sysIni = store.getFile(SYSTEM_INI_ID);
  if (sysIni && sysIni.modifiedAt <= sysIni.createdAt && (desktop || screensaver)) {
    let content = sysIni.content;

    if (desktop) {
      const kvs: Record<string, string> = {};
      const bg = str(desktop.bgType);
      if (bg) kvs.Background = bg;
      const color = str(desktop.solidColor);
      if (color) kvs.Color = color;
      if ("wallpaperPreset" in desktop) kvs.Wallpaper = str(desktop.wallpaperPreset) ?? "(None)";
      const fit = str(desktop.wallpaperFit);
      if (fit) kvs.WallpaperFit = fit;
      if (Object.keys(kvs).length) content = updateIniSection(content, "Desktop", kvs);
    }

    if (screensaver) {
      const id = str(screensaver.screensaver);
      const wait = typeof screensaver.waitMinutes === "number" ? screensaver.waitMinutes : 1;
      content = updateIniSection(content, "Screen", {
        ScreenSaverActive:  id !== null && wait > 0 ? "1" : "0",
        ScreenSaverTimeout: String(wait),
        ScreenSaver:        id ?? "(None)",
      });
    }

    if (content !== sysIni.content) {
      store.writeFile(SYSTEM_INI_ID, content);
      markModified(store, SYSTEM_INI_ID);
    }
  }

  // ── Per-screensaver settings → SCRNSAVE.DAT ───────────────────────────────
  // These lived only in the legacy key, whether or not system.ini was edited.
  const ssFile = store.getFile(SCREENSAVER_SETTINGS_ID);
  const settings = screensaver?.settings;
  if (ssFile && !ssFile.content && settings && typeof settings === "object") {
    store.writeFile(SCREENSAVER_SETTINGS_ID, JSON.stringify(settings, null, 2));
  }

  // ── Last boot time → BOOTLOG.TXT ──────────────────────────────────────────
  const bootFile = store.getFile(BOOTLOG_ID);
  if (bootFile && !bootFile.content && lastBoot && !isNaN(parseInt(lastBoot, 10))) {
    store.writeFile(BOOTLOG_ID, `LastBoot=${parseInt(lastBoot, 10)}\n`);
  }

  // Report which keys now have a filesystem home. The store removes them only
  // after the imported tree is saved, so nothing is lost if the save fails or
  // a home is missing (e.g. a damaged tree that migrate() could not repair).
  const imported: string[] = [];
  if (adapter.getItem(LEGACY_DESKTOP_KEY) !== null && sysIni) imported.push(LEGACY_DESKTOP_KEY);
  if (adapter.getItem(LEGACY_SCREENSAVER_KEY) !== null && sysIni && ssFile) imported.push(LEGACY_SCREENSAVER_KEY);
  if (lastBoot !== null && bootFile) imported.push(LEGACY_BOOT_KEY);
  return imported;
}
