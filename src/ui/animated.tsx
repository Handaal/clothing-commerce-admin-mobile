import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { haptic } from "./haptics";
import { AppIcon } from "./Icon";
import { duration, easing, enter, exit, layoutMove, spring, STAGGER_LIMIT } from "./motion";

/**
 * Small animated building blocks shared by the UI kit. Each one is calm by default, honours Reduce
 * Motion, and renders its final state immediately when motion is off — so nothing depends on an
 * animation finishing.
 */

const isNative = Platform.OS !== "web";
const webSkeleton = { dataSet: { skeleton: "true" } } as unknown as ViewProps;

/* ------------------------------------------------------------------ skeleton pulse */

/**
 * A placeholder block that gently pulses while content loads. Phones animate its opacity; the web
 * build uses the existing `[data-skeleton]` CSS keyframe.
 */
export function Pulse({ style, testID }: { style?: StyleProp<ViewStyle>; testID?: string }) {
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!isNative) return;
    opacity.set(
      withRepeat(
        withSequence(
          withTiming(0.45, { duration: 650, easing: easing.inOut }),
          withTiming(1, { duration: 650, easing: easing.inOut }),
        ),
        -1,
        false,
      ),
    );
    return () => cancelAnimation(opacity);
  }, [opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      testID={testID}
      {...(isNative ? null : webSkeleton)}
      style={isNative ? [style, animated] : style}
    />
  );
}

/* ------------------------------------------------------------------ list items */

/**
 * Inside an animated list the wrapper owns the entrance, so rows rendered within it skip their own
 * (otherwise a row would fade in twice).
 */
const AnimatedListContext = createContext(false);

export function useInsideAnimatedList(): boolean {
  return useContext(AnimatedListContext);
}

/** One row of a list: rises in (staggered by position), fades out when removed, glides when moved. */
export function AnimatedListItem({
  index,
  style,
  children,
}: {
  index: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <Animated.View entering={enter(index)} exiting={exit()} layout={layoutMove()} style={style}>
      <AnimatedListContext.Provider value>{children}</AnimatedListContext.Provider>
    </Animated.View>
  );
}

/**
 * One cell of a long, recycled list (FlashList). Only the first screenful rises in; cells further
 * down appear as they scroll in, with no exit or glide (recycled cells would replay them wrongly).
 */
export function ListCellMotion({
  index,
  style,
  children,
}: {
  index: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  return (
    <Animated.View entering={index <= STAGGER_LIMIT ? enter(index) : undefined} style={style}>
      <AnimatedListContext.Provider value>{children}</AnimatedListContext.Provider>
    </Animated.View>
  );
}

/** Entrance/exit/layout props for a stand-alone row (no-ops inside an {@link AnimatedListItem}). */
export function useRowMotion() {
  const inside = useInsideAnimatedList();
  if (inside) return {};
  return { entering: enter(), exiting: exit(), layout: layoutMove() };
}

/* ------------------------------------------------------------------ pop on change */

/**
 * Gives its child a small "pop" whenever `value` changes after the first render — a badge count going
 * from 3 to 4, an order status turning to delivered. The first render never pops.
 */
export function PopOnChange({
  value,
  children,
  style,
}: {
  value: string | number | boolean | null | undefined;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useSharedValue(1);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    scale.set(
      withSequence(
        withTiming(1.14, { duration: duration.instant, easing: easing.out }),
        withSpring(1, spring.pop),
      ),
    );
  }, [value, scale]);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/* ------------------------------------------------------------------ counting numbers */

/** The first plain number in a formatted string: "EGP 12,345.50" → prefix "EGP ", 12345.5, "". */
export function splitNumber(
  text: string,
): { prefix: string; value: number; suffix: string; decimals: number; grouped: boolean } | null {
  const match = /\d[\d,]*(?:\.\d+)?/.exec(text);
  if (!match) return null;
  const token = match[0];
  const value = Number(token.replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  const dot = token.indexOf(".");
  return {
    prefix: text.slice(0, match.index),
    value,
    suffix: text.slice(match.index + token.length),
    decimals: dot === -1 ? 0 : token.length - dot - 1,
    grouped: token.includes(","),
  };
}

function formatLike(value: number, decimals: number, grouped: boolean): string {
  const fixed = value.toFixed(decimals);
  if (!grouped) return fixed;
  const [whole, fraction] = fixed.split(".");
  const withCommas = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? withCommas : `${withCommas}.${fraction}`;
}

/**
 * Returns `text` with its number counting up to the real value: from 0 on first show, and from the
 * previous value when it changes. Text without a plain number (or with Reduce Motion on) is returned
 * as-is. Screen readers should be given the real `text`, not this transient one.
 */
export function useCountUp(text: string): string {
  const reduced = useReducedMotion();
  // The string currently on screen while counting (null = show `text` as-is). It is only ever set from
  // animation-frame callbacks, so a changed value keeps showing the old figure for one frame and then
  // counts from it, instead of flashing the new figure first.
  const [frame, setFrame] = useState<string | null>(() => {
    const parts = reduced ? null : splitNumber(text);
    return parts
      ? `${parts.prefix}${formatLike(0, parts.decimals, parts.grouped)}${parts.suffix}`
      : null;
  });
  const fromValue = useRef(0);

  useEffect(() => {
    if (typeof requestAnimationFrame === "undefined") return;
    const parts = reduced ? null : splitNumber(text);
    if (!parts) {
      const id = requestAnimationFrame(() => setFrame(null));
      return () => cancelAnimationFrame(id);
    }
    const start = fromValue.current;
    const target = parts.value;
    let id = 0;
    const began = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - began) / duration.slow);
      // easeOutCubic: fast start, gentle landing on the real figure.
      const eased = 1 - Math.pow(1 - t, 3);
      const current = start + (target - start) * eased;
      fromValue.current = t >= 1 ? target : current;
      if (t >= 1) {
        setFrame(null);
        return;
      }
      setFrame(
        `${parts.prefix}${formatLike(current, parts.decimals, parts.grouped)}${parts.suffix}`,
      );
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [text, reduced]);

  return frame ?? text;
}

/* ------------------------------------------------------------------ chart bars */

/**
 * A chart bar that grows from nothing to its size the first time it is shown, and glides to a new
 * size when the data changes (switching the report's date range). `size` is pixels for `height` bars
 * and a 0–100 percentage for `width` bars. Bars stagger slightly by `index`, capped so long series
 * still finish quickly.
 */
export function GrowBar({
  size,
  axis,
  index = 0,
  style,
}: {
  size: number;
  axis: "height" | "width";
  index?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const value = useSharedValue(reduced ? size : 0);
  const first = useRef(true);
  useEffect(() => {
    const delay = first.current ? Math.min(index, 12) * 18 : 0;
    first.current = false;
    value.set(withDelayTiming(size, delay));
  }, [size, index, value]);
  const animated = useAnimatedStyle(() =>
    axis === "height" ? { height: value.get() } : { width: `${value.get()}%` },
  );
  return <Animated.View style={[style, animated]} />;
}

function withDelayTiming(target: number, delay: number) {
  const grow = withTiming(target, { duration: duration.slow, easing: easing.out });
  return delay > 0 ? withDelay(delay, grow) : grow;
}

/* ------------------------------------------------------------------ success moment */

/**
 * A calm celebration for a big finish (the shop setup is done): a soft ring swells and fades behind a
 * tick that pops in, with one confirm buzz. For milestones only — routine saves use a toast.
 */
export function SuccessMark({
  size = 76,
  color,
  softColor,
  tickColor,
  testID,
}: {
  size?: number;
  color: string;
  softColor: string;
  tickColor: string;
  testID?: string;
}) {
  const circle = useSharedValue(0);
  const tick = useSharedValue(0);
  const ring = useSharedValue(0);
  useEffect(() => {
    haptic("success");
    circle.set(withSpring(1, spring.settle));
    tick.set(withDelay(140, withSpring(1, spring.pop)));
    ring.set(withDelay(80, withTiming(1, { duration: 700, easing: easing.out })));
  }, [circle, tick, ring]);
  const circleStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, circle.get() * 1.4),
    transform: [{ scale: 0.6 + 0.4 * circle.get() }],
  }));
  const tickStyle = useAnimatedStyle(() => ({
    opacity: tick.get(),
    transform: [{ scale: 0.4 + 0.6 * tick.get() }],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.5 * (1 - ring.get()),
    transform: [{ scale: 1 + 0.6 * ring.get() }],
  }));
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View testID={testID} style={[round, { alignItems: "center", justifyContent: "center" }]}>
      <Animated.View
        style={[round, { position: "absolute", backgroundColor: softColor }, ringStyle]}
      />
      <Animated.View
        style={[
          round,
          { alignItems: "center", justifyContent: "center", backgroundColor: color },
          circleStyle,
        ]}
      >
        <Animated.View style={tickStyle}>
          <AppIcon name="check-bold" size={size * 0.5} color={tickColor} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}
