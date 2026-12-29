import { fsStore } from "./filesystem/FileSystemStore";
import { SYSTEM_INI_ID } from "./filesystem/types";
import { parseIni, updateIniSection } from "./filesystem/ini";

export type DesktopBgType    = "noahsoft" | "solid" | "wallpaper";
export type WallpaperPreset  = "sunset" | "arch";
export type WallpaperFit     = "cover" | "contain";

export interface DesktopSettings {
  bgType:             DesktopBgType;
  solidColor:         string;
  wallpaperPreset:    WallpaperPreset | null;
  wallpaperCustomUrl: string | null; // data URL for user-uploaded images
  wallpaperFit:       WallpaperFit;
}

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
  bgType:             "solid",
  solidColor:         "#cc4400",
  wallpaperPreset:    null,
  wallpaperCustomUrl: null,
  wallpaperFit:       "cover",
};

export const NOAHSOFT_GRADIENT =
  "radial-gradient(ellipse 80% 60% at 50% 40%, #2a1000 0%, #180800 55%, #0c0400 100%)";

export function getDesktopBackground(settings: DesktopSettings): string {
  if (settings.bgType === "noahsoft") return NOAHSOFT_GRADIENT;
  if (settings.bgType === "solid")    return settings.solidColor;
  return "#000000"; // wallpaper — backgroundImage applied separately
}

function parseDesktopFromIni(content: string): DesktopSettings {
  const ini = parseIni(content);
  const d = ini["Desktop"] ?? {};
  const bgType = (d["Background"] as DesktopBgType | undefined) ?? DEFAULT_DESKTOP_SETTINGS.bgType;
  const solidColor = d["Color"] ?? DEFAULT_DESKTOP_SETTINGS.solidColor;
  const wallpaperRaw = d["Wallpaper"] ?? "(None)";
  const wallpaperPreset: WallpaperPreset | null =
    wallpaperRaw === "sunset" || wallpaperRaw === "arch" ? wallpaperRaw : null;
  const wallpaperFit = (d["WallpaperFit"] as WallpaperFit | undefined) ?? DEFAULT_DESKTOP_SETTINGS.wallpaperFit;
  return { bgType, solidColor, wallpaperPreset, wallpaperCustomUrl: null, wallpaperFit };
}

function settingsToIniKvs(settings: DesktopSettings): Record<string, string> {
  return {
    Background:    settings.bgType,
    Color:         settings.solidColor,
    Wallpaper:     settings.wallpaperPreset ?? "(None)",
    WallpaperFit:  settings.wallpaperFit,
  };
}

export function loadDesktopSettings(): DesktopSettings {
  // Once system.ini has been edited (by the Display app or by hand), it is
  // authoritative. Until then the seeded values match the defaults.
  // Settings from older sessions are imported into system.ini once, by
  // filesystem/legacyShellSettings.ts.
  const sysIni = fsStore.getFile(SYSTEM_INI_ID);
  if (sysIni && sysIni.modifiedAt > sysIni.createdAt) {
    return parseDesktopFromIni(sysIni.content);
  }
  return { ...DEFAULT_DESKTOP_SETTINGS };
}

export function saveDesktopSettings(settings: DesktopSettings): void {
  // Write to system.ini so users can see and edit their settings there
  const sysIni = fsStore.getFile(SYSTEM_INI_ID);
  if (sysIni) {
    const updated = updateIniSection(sysIni.content, "Desktop", settingsToIniKvs(settings));
    fsStore.writeFile(SYSTEM_INI_ID, updated);
  }
}
