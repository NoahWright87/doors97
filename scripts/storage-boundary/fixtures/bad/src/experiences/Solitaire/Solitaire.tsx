// Fixture: a GUI game that bypasses the filesystem in every way the check knows.
// (This comment mentions localStorage and must not be reported.)
export function saveEverything(state: string) {
  localStorage.setItem("solitaire", state);              // bare global
  window.sessionStorage.setItem("solitaire", state);     // global object
  globalThis["localStorage"].removeItem("old");          // bracket notation
  const { localStorage: ls } = window;                   // destructuring
  const w = window;
  w.localStorage.getItem("alias");                       // static alias
  indexedDB.open("solitaire");                           // IndexedDB
  return ls;
}
