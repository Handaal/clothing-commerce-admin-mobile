import { Platform } from "react-native";
import {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  Keyframe,
  LinearTransition,
  ReduceMotion,
  type WithSpringConfig,
  type WithTimingConfig,
} from "react-native-reanimated";

/**
 * The app's one motion language. Every animated surface takes its timings and curves from here so the
 * whole app moves the same way: quick, calm, no bounce. This is a tool used many times a day, so motion
 * only explains what changed and never makes the owner wait.
 *
 * - Things arrive by fading in and rising a few pixels; they leave by fading out.
 * - Lists stagger their first rows slightly, then stop staggering (long lists never "cascade").
 * - Everything respects the device's Reduce Motion setting: Reanimated's `ReduceMotion.System` skips
 *   the animation and jumps to the end state.
 */

export const duration = {
  /** Press feedback, colour changes. */
  instant: 120,
  /** Most enter/exit transitions. */
  quick: 180,
  /** Layout moves, sheets, larger surfaces. */
  base: 240,
  /** Counting numbers, chart bars growing. */
  slow: 420,
} as const;

/** Critically damped springs: they settle fast and never overshoot visibly. */
export const spring = {
  /** Press-in/out scale. */
  press: { damping: 22, stiffness: 420, mass: 0.6 } satisfies WithSpringConfig,
  /** Sheets, swipe rows, toggles settling into place. */
  settle: { damping: 28, stiffness: 300, mass: 0.8 } satisfies WithSpringConfig,
  /** A small "pop" when a value changes (badges, status chips). */
  pop: { damping: 14, stiffness: 380, mass: 0.6 } satisfies WithSpringConfig,
} as const;

export const easing = {
  out: Easing.bezier(0.22, 1, 0.36, 1),
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
} as const;

export const timing = {
  quick: { duration: duration.quick, easing: easing.out } satisfies WithTimingConfig,
  base: { duration: duration.base, easing: easing.out } satisfies WithTimingConfig,
  slow: { duration: duration.slow, easing: easing.out } satisfies WithTimingConfig,
} as const;

/** How far content rises when it enters. Small on purpose: a hint, not a slide. */
export const RISE_DISTANCE = 8;
/** Gap between staggered list rows, and how many rows stagger before the rest arrive together. */
export const STAGGER_MS = 30;
export const STAGGER_LIMIT = 8;
/** The pressed scale for cards and buttons. */
export const PRESS_SCALE = 0.97;

/**
 * Layout animations (entering / exiting / layout) are phones-only. On react-native-web, Reanimated
 * positions an animating node absolutely and can leave it that way, collapsing its parent; the web
 * build already animates entrances, skeletons and toasts with CSS (`app/+html.tsx`) instead. Every
 * preset below therefore returns `undefined` on web.
 */
const isNative = Platform.OS !== "web";

/** Fade + small rise, optionally staggered by list position. */
export function enter(index = 0) {
  const delay = Math.min(index, STAGGER_LIMIT) * STAGGER_MS;
  if (!isNative) return undefined;
  return FadeInDown.duration(duration.base)
    .delay(delay)
    .easing(easing.out)
    .withInitialValues({ opacity: 0, transform: [{ translateY: RISE_DISTANCE }] })
    .reduceMotion(ReduceMotion.System);
}

/** Plain fade in, for overlays and swapped content where a rise would look jumpy. */
export function fadeIn(delay = 0) {
  if (!isNative) return undefined;
  return FadeIn.duration(duration.quick).delay(delay).reduceMotion(ReduceMotion.System);
}

/**
 * A tile that grows into place (0.6 → 1 with a fade) — the product page's picture arriving after you
 * tap a product, so the move from list to page reads as one continuous motion.
 */
export function growIn(delay = 0) {
  if (!isNative) return undefined;
  return new Keyframe({
    0: { opacity: 0, transform: [{ scale: 0.6 }] },
    100: { opacity: 1, transform: [{ scale: 1 }], easing: easing.out },
  })
    .duration(duration.base + 60)
    .delay(delay)
    .reduceMotion(ReduceMotion.System);
}

/** A bar arriving from the bottom edge (sticky save bar, persistent actions). */
export function riseFromBottom() {
  if (!isNative) return undefined;
  return FadeInDown.duration(duration.base)
    .easing(easing.out)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 28 }] })
    .reduceMotion(ReduceMotion.System);
}

/** The reverse of {@link riseFromBottom}. */
export function sinkToBottom() {
  if (!isNative) return undefined;
  return FadeOutDown.duration(duration.quick).reduceMotion(ReduceMotion.System);
}

export function exit() {
  if (!isNative) return undefined;
  return FadeOut.duration(duration.quick).reduceMotion(ReduceMotion.System);
}

/** Siblings glide into the space a removed/added row leaves, instead of jumping. */
export function layoutMove() {
  if (!isNative) return undefined;
  return LinearTransition.duration(duration.base)
    .easing(easing.out)
    .reduceMotion(ReduceMotion.System);
}
