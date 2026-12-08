import { Platform } from "react-native";

/**
 * Development-only layout guard (web). After every render burst it scans the page for text that runs
 * past the screen edge or spills out of a clipped card, outlines it in red and logs it once. It is the
 * safety net behind the "no text outside the screen" rule: check every screen at a narrow phone width
 * (320–375 px) and in Arabic, and the console names anything that escapes.
 *
 * `window.__zeeOverflow()` returns the current offenders, so a browser session (or a person in the
 * console) can audit a screen on demand. Native builds and production web builds never run it.
 */
export interface OverflowFinding {
  text: string;
  /** How many pixels the element extends beyond the screen or its clipping container. */
  overflowPx: number;
  kind: "viewport" | "container";
}

const TOLERANCE_PX = 1.5;
const MARK = "data-overflow-flag";

function isHorizontalScroller(element: Element): boolean {
  const style = getComputedStyle(element);
  return style.overflowX === "auto" || style.overflowX === "scroll";
}

function clippingAncestor(element: Element): Element | null {
  let node = element.parentElement;
  while (node && node !== document.body) {
    const style = getComputedStyle(node);
    if (style.overflowX !== "visible") return node;
    node = node.parentElement;
  }
  return null;
}

function insideHorizontalScroller(element: Element): boolean {
  let node = element.parentElement;
  while (node && node !== document.body) {
    if (isHorizontalScroller(node)) return true;
    node = node.parentElement;
  }
  return false;
}

/** Scans the current document. Exported for tests and on-demand audits. */
export function findOverflowingText(root: ParentNode = document): OverflowFinding[] {
  const findings: OverflowFinding[] = [];
  const viewport = document.documentElement.clientWidth;
  const candidates = root.querySelectorAll<HTMLElement>("div[dir], div, span");
  for (const element of Array.from(candidates)) {
    // Leaf-ish text nodes only: an element that directly owns visible text.
    const ownText = Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "")
      .join("")
      .trim();
    if (!ownText) continue;
    if (element.closest("[aria-hidden='true']")) continue;
    if (insideHorizontalScroller(element)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const pastViewport = Math.max(rect.right - viewport, -rect.left);
    if (pastViewport > TOLERANCE_PX) {
      findings.push({
        text: ownText.slice(0, 80),
        overflowPx: Math.round(pastViewport),
        kind: "viewport",
      });
      element.setAttribute(MARK, "viewport");
      continue;
    }
    const clip = clippingAncestor(element);
    if (clip) {
      const box = clip.getBoundingClientRect();
      const pastBox = Math.max(rect.right - box.right, box.left - rect.left);
      // Text deliberately truncated with an ellipsis is fine; only flag text that is cut off raw.
      const truncated = getComputedStyle(element).textOverflow === "ellipsis";
      if (pastBox > TOLERANCE_PX && !truncated) {
        findings.push({
          text: ownText.slice(0, 80),
          overflowPx: Math.round(pastBox),
          kind: "container",
        });
        element.setAttribute(MARK, "container");
        continue;
      }
    }
    element.removeAttribute(MARK);
  }
  findings.push(...findClippedPlaceholders(root));
  return findings;
}

let measureContext: CanvasRenderingContext2D | null = null;

/** Empty inputs whose hint text is wider than the box (it gets cut off mid-word). */
function findClippedPlaceholders(root: ParentNode): OverflowFinding[] {
  const findings: OverflowFinding[] = [];
  measureContext ??= document.createElement("canvas").getContext("2d");
  if (!measureContext) return findings;
  for (const input of Array.from(root.querySelectorAll<HTMLInputElement>("input[placeholder]"))) {
    if (input.value || !input.placeholder || input.offsetParent === null) continue;
    const style = getComputedStyle(input);
    measureContext.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const available =
      input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const needed = measureContext.measureText(input.placeholder).width;
    if (needed - available > TOLERANCE_PX) {
      findings.push({
        text: `placeholder: ${input.placeholder}`,
        overflowPx: Math.round(needed - available),
        kind: "container",
      });
    }
  }
  return findings;
}

let installed = false;

export function installOverflowGuard(): void {
  if (installed || Platform.OS !== "web" || typeof document === "undefined") return;
  if (typeof __DEV__ !== "undefined" && !__DEV__) return;
  installed = true;

  const style = document.createElement("style");
  style.textContent = `[${MARK}] { outline: 2px dashed #d33 !important; outline-offset: 1px; }`;
  document.head.appendChild(style);

  const reported = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const scan = () => {
    timer = null;
    for (const finding of findOverflowingText()) {
      const key = `${finding.kind}:${finding.text}`;
      if (reported.has(key)) continue;
      reported.add(key);
      console.warn(
        `[layout] Text overflows the ${finding.kind === "viewport" ? "screen" : "card"} by ${finding.overflowPx}px: “${finding.text}”`,
      );
    }
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(scan, 800);
  };
  new MutationObserver(schedule).observe(document.body, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  window.addEventListener("resize", schedule);
  const devWindow = window as unknown as Record<string, unknown>;
  devWindow.__zeeOverflow = () => findOverflowingText();
  // In-app navigation without a reload, for walking many screens in one go.
  const go = async (path: string, waitMs = 3500) => {
    history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    return location.pathname;
  };
  devWindow.__zeeGo = go;
  // __zeeSweep(["/orders", …]) visits each screen and records what overflows in __zeeSweepResult.
  devWindow.__zeeSweep = (paths: string[], waitMs = 3500) => {
    const result = { done: false, visited: 0, findings: {} as Record<string, string[]> };
    devWindow.__zeeSweepResult = result;
    void (async () => {
      for (const path of paths) {
        await go(path, waitMs);
        result.visited += 1;
        const found = findOverflowingText();
        if (found.length > 0) {
          result.findings[path] = found.map((f) => `${f.kind} ${f.overflowPx}px: ${f.text}`);
        }
      }
      result.done = true;
    })();
    return "started";
  };
  // Scrolls the main screen (the tallest scrolling area) to a pixel offset or "end".
  devWindow.__zeeScroll = (offset: number | "end") => {
    const scrollers = Array.from(document.querySelectorAll<HTMLElement>("div")).filter(
      (element) => {
        const style = getComputedStyle(element);
        return (
          (style.overflowY === "auto" || style.overflowY === "scroll") &&
          element.scrollHeight > element.clientHeight + 20
        );
      },
    );
    scrollers.sort((left, right) => right.clientHeight - left.clientHeight);
    const main = scrollers[0];
    if (!main) return null;
    main.scrollTop = offset === "end" ? main.scrollHeight : offset;
    return [main.scrollTop, main.scrollHeight];
  };
  schedule();
}
