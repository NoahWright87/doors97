import { fsStore } from "./filesystem/FileSystemStore";
import { SYSTEM_INI_ID, SCREENSAVER_SETTINGS_ID } from "./filesystem/types";
import { parseIni, updateIniSection } from "./filesystem/ini";

export type ScreensaverId =
  | "starfield"
  | "fireworks"
  | "bouncing-shapes"
  | "scrolling-text"
  | "bouncing-polygons"
  | "raining-emojis";

export interface StarfieldSettings {
  speed: number;      // 1–30
  starCount: number;  // 100–1000
}

export interface FireworksSettings {
  particlesPerBurst: number; // 20–120
  burstRate: number;         // bursts per minute 5–120
}

export interface BouncingShapesSettings {
  shapeCount: number; // 3–30
  speed: number;      // 1–10
}

export interface ScrollingTextSettings {
  textMode: "datetime" | "catchphrase" | "custom";
  customText: string;
  speed: number;      // 1–10
  color: string;
  fontSize: number;   // 16–80
}

export interface BouncingPolygonsSettings {
  count: number;       // 1–20
  vertices: number;    // 3–8
  speed: number;       // 1–10
  rounded: boolean;
  trailLength: number; // 0–60
}

export interface RainingEmojisSettings {
  density: number;         // 10–150
  speedMultiplier: number; // 1–10
  customEmojis: string;    // comma-separated
  minSize: number;         // 10–100
  maxSize: number;         // 10–100
}

export interface AllScreensaverSettings {
  starfield: StarfieldSettings;
  fireworks: FireworksSettings;
  "bouncing-shapes": BouncingShapesSettings;
  "scrolling-text": ScrollingTextSettings;
  "bouncing-polygons": BouncingPolygonsSettings;
  "raining-emojis": RainingEmojisSettings;
}

export const DEFAULT_SETTINGS: AllScreensaverSettings = {
  starfield: { speed: 4, starCount: 500 },
  fireworks: { particlesPerBurst: 60, burstRate: 30 },
  "bouncing-shapes": { shapeCount: 15, speed: 3 },
  "scrolling-text": { textMode: "catchphrase", customText: "", speed: 4, color: "#ff9a44", fontSize: 40 },
  "bouncing-polygons": { count: 3, vertices: 4, speed: 3, rounded: false, trailLength: 20 },
  "raining-emojis": { density: 40, speedMultiplier: 3, customEmojis: "", minSize: 14, maxSize: 60 },
};

export interface FullScreensaverConfig {
  screensaver: ScreensaverId | null;
  waitMinutes: number; // 0 = disabled
  settings: AllScreensaverSettings;
}

const VALID_SS_IDS = new Set<ScreensaverId>([
  "starfield", "fireworks", "bouncing-shapes",
  "scrolling-text", "bouncing-polygons", "raining-emojis",
]);

function parseScreensaverFromIni(content: string): Pick<FullScreensaverConfig, "screensaver" | "waitMinutes"> {
  const ini = parseIni(content);
  const s = ini["Screen"] ?? {};
  const active = s["ScreenSaverActive"] !== "0";
  const timeout = parseInt(s["ScreenSaverTimeout"] ?? "1", 10);
  const rawId = s["ScreenSaver"] ?? "(None)";
  const screensaver: ScreensaverId | null = VALID_SS_IDS.has(rawId as ScreensaverId) ? rawId as ScreensaverId : null;
  return {
    screensaver,
    waitMinutes: active && screensaver ? (isNaN(timeout) ? 1 : timeout) : 0,
  };
}

/** Per-screensaver settings (speed, count, etc.) from C:\System\SCRNSAVE.DAT. */
function loadPerScreensaverSettings(): AllScreensaverSettings {
  let p: Partial<Record<ScreensaverId, object>> = {};
  try {
    const raw = fsStore.getFile(SCREENSAVER_SETTINGS_ID)?.content;
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") p = parsed as Partial<Record<ScreensaverId, object>>;
  } catch {
    // Unreadable file (e.g. hand-edited into invalid JSON): use defaults
  }
  return {
    starfield: { ...DEFAULT_SETTINGS.starfield, ...(p.starfield ?? {}) },
    fireworks: { ...DEFAULT_SETTINGS.fireworks, ...(p.fireworks ?? {}) },
    "bouncing-shapes": { ...DEFAULT_SETTINGS["bouncing-shapes"], ...(p["bouncing-shapes"] ?? {}) },
    "scrolling-text": { ...DEFAULT_SETTINGS["scrolling-text"], ...(p["scrolling-text"] ?? {}) },
    "bouncing-polygons": { ...DEFAULT_SETTINGS["bouncing-polygons"], ...(p["bouncing-polygons"] ?? {}) },
    "raining-emojis": { ...DEFAULT_SETTINGS["raining-emojis"], ...(p["raining-emojis"] ?? {}) },
  };
}

export function loadScreensaverConfig(): FullScreensaverConfig {
  const settings = loadPerScreensaverSettings();
  // Once system.ini has been edited, it is authoritative for the screensaver
  // selection and timeout. Settings from older sessions are imported into the
  // filesystem once, by filesystem/legacyShellSettings.ts.
  const sysIni = fsStore.getFile(SYSTEM_INI_ID);
  if (sysIni && sysIni.modifiedAt > sysIni.createdAt) {
    const { screensaver, waitMinutes } = parseScreensaverFromIni(sysIni.content);
    return { screensaver, waitMinutes, settings };
  }
  return { screensaver: null, waitMinutes: 1, settings };
}

export function saveScreensaverConfig(config: FullScreensaverConfig): void {
  // Write screensaver selection and timeout to system.ini
  const sysIni = fsStore.getFile(SYSTEM_INI_ID);
  if (sysIni) {
    const active = config.screensaver !== null && config.waitMinutes > 0;
    const kvs: Record<string, string> = {
      ScreenSaverActive:  active ? "1" : "0",
      ScreenSaverTimeout: String(config.waitMinutes),
      ScreenSaver:        config.screensaver ?? "(None)",
    };
    const updated = updateIniSection(sysIni.content, "Screen", kvs);
    fsStore.writeFile(SYSTEM_INI_ID, updated);
  }
  // Per-screensaver settings live in SCRNSAVE.DAT (hackable JSON)
  fsStore.writeFile(SCREENSAVER_SETTINGS_ID, JSON.stringify(config.settings, null, 2));
}
