// Fixture: a separately built game using an injected store, not raw storage.
export interface SaveStore { get(key: string): string | null; }
export function readSave(store: SaveStore): string | null {
  return store.get("career");
}
