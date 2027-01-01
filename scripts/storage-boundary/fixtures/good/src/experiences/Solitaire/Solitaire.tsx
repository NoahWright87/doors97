// Fixture: a GUI game that saves through the filesystem. Mentions of
// localStorage in comments, strings and types are fine.
import { fsStore } from "../NsDoors97/filesystem/FileSystemStore";
import { SOLITAIRE_SAVE_ID } from "../NsDoors97/filesystem/types";

class Cache { caches = new Map<string, string>(); }

export function save(state: string, storage?: Storage) {
  fsStore.writeFile(SOLITAIRE_SAVE_ID, state);
  const c = new Cache();
  c.caches.set("last", state);
  console.log("Saved without localStorage", storage === undefined);
}
