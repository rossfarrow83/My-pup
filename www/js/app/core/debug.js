/* The window.TR debug and test namespace (docs/code-notes.md). */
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
