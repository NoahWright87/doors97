// Fixture: a separately built game reading the shared filesystem blob directly.
const FS_KEY = "ns97_fs_v1";
export function readBlob(): string | null {
  return window.localStorage.getItem(FS_KEY);
}
