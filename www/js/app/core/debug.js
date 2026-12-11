/* A deliberate debug and test namespace. window.TR holds every export of every app module, read live, so
   TR.S is always the current state. The same names are also set on window (S, go, render, BANK, PACE...)
   because the browser tests, and people poking at the console, used them when the app was one inline script.
   A name is only aliased onto window if the browser does not already use it. Writing TR.S (or window.S)
   goes through the module's setter (setS) where one exists. */
export function exposeDebug(modules) {
  const TR = window.TR || (window.TR = {});
  for (const ns of Object.values(modules)) {
    for (const k of Object.keys(ns)) {
      const set = ns["set" + k[0].toUpperCase() + k.slice(1)];
      const desc = { get: () => ns[k], enumerable: true, configurable: true };
      if (typeof set === "function") desc.set = (v) => set(v);
      Object.defineProperty(TR, k, desc);
      if (!(k in window)) Object.defineProperty(window, k, desc);
    }
  }
  return TR;
}
