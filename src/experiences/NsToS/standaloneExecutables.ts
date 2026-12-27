// Standalone executables: full-page programs launched from the NS-TOS prompt.
//
// These are NOT Doors 97 GUI apps. They get no window chrome, no menu bar, no
// focus/minimize/close lifecycle and no Copy App Link — they take over the
// whole page, the way a DOS game took over the screen. Keeping them in this
// small, React-free table (instead of the Doors app registry) is what keeps
// that boundary explicit. See specs/ns-tos-executables.spec.md.
//
// Not to be confused with GUI tools that happen to be about the same game:
// the Shmup Editor (/shmup-editor) is a Doors GUI app; SHMUP.EXE is not.

export type StandaloneTarget =
  /** A route in the main React app, reached by client-side navigation. */
  | { kind: "route"; path: string }
  /** A separately built bundle, reached by a full page load. */
  | { kind: "document"; url: string };

export interface StandaloneExecutable {
  /** What the user types at the prompt, upper-case (e.g. "HELL.EXE"). */
  command: string;
  /** Typing this without ".EXE" gets a "Did you mean" hint. */
  bareName: string;
  target: StandaloneTarget;
  /**
   * When true, the program only runs if the current directory holds a file
   * named `command` (HELL.EXE has to be run from C:\EGO).
   */
  requiresFileInCwd: boolean;
  /** Extra hint printed when `requiresFileInCwd` is not met. */
  notFoundHint?: string;
  /** Lines printed before the program takes over the page. */
  loadingLines: string[];
  /** Pause before navigating, so the loading lines can be read. */
  launchDelayMs: number;
}

export const STANDALONE_EXECUTABLES: readonly StandaloneExecutable[] = [
  {
    command: "HELL.EXE",
    bareName: "HELL",
    target: { kind: "route", path: "/hell" },
    requiresFileInCwd: true,
    notFoundHint: "HINT: Navigate to the EGO folder first. Try: cd EGO",
    loadingLines: ["", "HELL v0.3 — EGO SOFTWARE INC.", "Loading...", ""],
    launchDelayMs: 900,
  },
  {
    command: "SHMUP.EXE",
    bareName: "SHMUP",
    target: { kind: "document", url: "/shmup/" },
    requiresFileInCwd: false,
    loadingLines: ["", "NOAHSOFT presents: SHMUP", "Loading... (placeholder build)", ""],
    launchDelayMs: 800,
  },
];

/** The executable a typed command runs, if any (case-insensitive). */
export function findStandaloneExecutable(cmd: string): StandaloneExecutable | undefined {
  const upper = cmd.toUpperCase();
  return STANDALONE_EXECUTABLES.find((exe) => exe.command === upper);
}

/** The executable a command names without its ".EXE", if any (case-insensitive). */
export function findStandaloneByBareName(cmd: string): StandaloneExecutable | undefined {
  const upper = cmd.toUpperCase();
  return STANDALONE_EXECUTABLES.find((exe) => exe.bareName === upper);
}
