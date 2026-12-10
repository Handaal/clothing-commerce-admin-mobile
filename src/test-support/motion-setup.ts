// Reanimated reads the reduce-motion media query when it loads; jsdom has no `matchMedia`. The stub
// reports Reduce Motion as ON so specs see final values at once (no counting numbers, no entrances);
// every other query never matches (Node-environment specs have no window at all).
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// Metro injects `__DEV__`; Reanimated's web runtime reads it at import time.
const globals = globalThis as unknown as { __DEV__?: boolean };
if (typeof globals.__DEV__ === "undefined") globals.__DEV__ = false;

export {};
