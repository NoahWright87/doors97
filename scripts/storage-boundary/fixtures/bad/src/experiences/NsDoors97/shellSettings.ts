// Fixture: OS shell code reaching into browser storage and backend internals.
import { LocalStorageAdapter } from "./filesystem/StorageAdapter";
export async function load() {
  const adapter = new LocalStorageAdapter();
  const dir = await navigator.storage.getDirectory();    // OPFS
  const cache = await self.caches.open("shell");          // CacheStorage
  const proto = Storage.prototype;                       // Storage as a value
  return { adapter, dir, cache, proto };
}
