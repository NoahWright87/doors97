# NS-TOS standalone executables

## What this is

A **standalone executable** is a full-page program the user launches by typing its name at the NS-TOS prompt, the way a DOS game took over the whole screen. Today there are two: `HELL.EXE` and `SHMUP.EXE`.

Standalone executables are a different kind of thing from **Doors GUI apps** (games, editors and tools that open in a draggable Doors 97 window). They are outside the GUI app contract (#222): they get no window chrome, no menu bar, no focus/minimize/restore/close lifecycle, no shared Help command and no Copy App Link (#220). Having a public URL does not make a program a GUI app.

## The executables

| Command | What runs | How it launches | Run from | How the user gets back |
|---|---|---|---|---|
| `HELL.EXE` | Hellzone (`src/experiences/Hellzone/`), part of the main React app | Client-side route change to `/hell` after ~0.9 s of loading text | Only a folder that holds a `HELL.EXE` file (`C:\EGO` or `C:\Programs\Games\HELL`). Elsewhere: "Bad command or file name" plus a hint to `cd EGO` | The game's own quit/exit returns to `/ns-tos` |
| `SHMUP.EXE` | SHMUP, the separately built Phaser game in `games/shmup/` | Full page load of `/shmup/` after ~0.8 s of loading text | Any folder | Browser Back |

- Commands are case-insensitive. Typing the name without `.EXE` (`HELL`, `SHMUP`) answers "Bad command or file name" and "Did you mean: HELL.EXE".
- The seeded filesystem holds a file for each command with `appId: "tos-only"`. Double-clicking one, in My Doors or on the desktop, shows the same "Cannot Run Program" dialog (`tosOnlyDialogText`): it names that file and lists what to type in NS-TOS (`cd EGO` then `HELL.EXE`, or `SHMUP.EXE`).
- The **Shmup Editor** (`/shmup-editor`) is a Doors GUI app and is in scope for the GUI contract. Its ▶ playtest buttons cross into the SHMUP bundle by full page load, the same boundary `SHMUP.EXE` crosses (`playtestLaunch.ts`).

## The descriptor

The executables are listed in one typed, React-free table, `src/experiences/NsToS/standaloneExecutables.ts`. Each `StandaloneExecutable` gives:

- `command` / `bareName` — what the user types, and the hint trigger without `.EXE`.
- `target` — `{ kind: "route", path }` for a route in the main app, or `{ kind: "document", url }` for a separately built bundle.
- `requiresFileInCwd` and `notFoundHint` — whether the current folder must hold a file named `command`.
- `loadingLines` and `launchDelayMs` — the text NS-TOS prints before handing over the page.
- `howToRun` — what to type at the prompt, shown in the Doors double-click dialog.

NS-TOS checks this table before its built-in commands. The table deliberately carries nothing from the GUI contract (no menus, sizing, window lifecycle). To add a standalone executable: add an entry, add its route or build output, and seed a `tos-only` file for it.

## Dependency boundaries

- **SHMUP** builds on its own (`npm run build -w @toybox/shmup`) into `public/shmup/`, which the root Vite build copies to `/shmup/`. Its source imports no React and nothing from outside `games/shmup/`.
- The Doors app imports exactly one module from the SHMUP package: `games/shmup/src/systems/encounters/scrollModel.ts` (tile size and scroll speed; see [authored-encounters.spec.md](games/shmup/authored-encounters.spec.md)).
- **HELL** lives in the main app but stays full-page: it imports none of the Doors window chrome (`Window`, `StandaloneWindow`, `MenuBar`).
- Both programs share the Doors 97 virtual filesystem (same origin, same storage). Exemption from GUI chrome is not exemption from the filesystem rules: persistence still goes through the filesystem layer (#253, #255).

These rules are checked by `src/experiences/NsToS/standaloneExecutables.test.ts`. A future shared filesystem module for SHMUP (#255) is added to that test's allowlist on purpose, not by loosening it.

## Related

- [ns-doors-97.md](ns-doors-97.md) — the desktop, Start menu "Exit to NS-TOS", and My Doors file handling
- [filesystem.spec.md](filesystem.spec.md) — the NS-TOS terminal's filesystem commands and the shared FS
- [games/shmup/save.spec.md](games/shmup/save.spec.md) — how SHMUP stores saves in the shared FS
- [games/shmup/authored-encounters.spec.md](games/shmup/authored-encounters.spec.md) — the editor ↔ game crossing and the shared `scrollModel` module
- [shmup-editor.md](shmup-editor.md) — the GUI Shmup Editor
