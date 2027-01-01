// Fixture: the approved backend may touch browser storage.
export class LocalStorageAdapter {
  getItem(key: string) { return localStorage.getItem(key); }
}
export const FS_KEY = "ns97_fs_v1";
