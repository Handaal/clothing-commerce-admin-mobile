import { useEffect } from "react";
import { Platform, View, type ViewProps } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  useAnimatedStyle,
} from "react-native-reanimated";
import Svg, { Ellipse, G, Path } from "react-native-svg";

import { useTheme } from "./useTheme";

/*
 * The Zee Store logo as the app's loading indicator — the same drawing and the same loop as the
 * website's loader (clothing-commerce-storefront/src/components/logo-loader.tsx): the mark draws in,
 * holds, then keeps travelling to undraw; the green Z follows a beat later and "ZEE STORE" pulses
 * underneath. Geometry is copied from the storefront's zee-logo.tsx (artwork units).
 */
const MARK_LINES =
  "M157,485 V268 H568 L357,477 V42.5 H939.5 V165 L360,757 V884.5 H948 V450 L727,662 H1145 V440";
const MARK_GREEN = "M398,222 V68 H883.5 V172 L404,660 M906,262 L424,748 V854.5 H912 V698";
const LETTERS =
  "M327,957 H356 L326,1003 H360 M434,957 H412 V1003 H435 M412,979 H432 M511,957 H489 V1003 H512 M489,979 H509 M648,961 C644,957 640,956.5 637,956.5 C629,956.5 625.5,961 625.5,967 C625.5,974 632,977 638,979 C645,981 648.5,986 648.5,992 C648.5,999 644,1003 636,1003 C630,1003 626,1001 624,998.5 M694,957.5 H730 M712,957.5 V1004 M872,1004 V957 H886 C893,957 896.5,962 896.5,969 C896.5,976 892,981 885,981 H872 M887,981 L898,1004 M975,957 H954 V1003 H976 M954,979 H973";
const LETTER_O = { cx: 796.5, cy: 980, rx: 19.5, ry: 23.5 };

/** The storefront's "display" weights: heavier strokes that stay legible at small sizes. */
const WEIGHT = { lines: 12, green: 22, letters: 6.5 };
/** Small placements drop the lettering and draw a little bolder. */
const SMALL_WEIGHT = { lines: 26, green: 40 };

const VIEW_BOX = { stacked: "145 30 1012 985", mark: "140 25 1020 875" } as const;
const ASPECT = { stacked: 1012 / 985, mark: 1020 / 875 } as const;

/** Light and dark greens of the logo (the storefront's --logo-green on light and dark surfaces). */
const GREEN = { light: "#345e05", dark: "#8fbf3f" } as const;

/** Total length of a path made only of absolute M/H/V/L commands (the mark is all straight lines). */
function polylineLength(d: string): number {
  let x = 0;
  let y = 0;
  let total = 0;
  for (const [, cmd, args] of d.matchAll(/([MHVL])([^MHVL]*)/g)) {
    const n = (args ?? "")
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    if (cmd === "M") {
      [x, y] = [n[0] ?? 0, n[1] ?? 0];
    } else if (cmd === "H") {
      const nx = n[0] ?? x;
      total += Math.abs(nx - x);
      x = nx;
    } else if (cmd === "V") {
      const ny = n[0] ?? y;
      total += Math.abs(ny - y);
      y = ny;
    } else {
      const [nx = x, ny = y] = n;
      total += Math.hypot(nx - x, ny - y);
      [x, y] = [nx, ny];
    }
  }
  return total;
}

const LINES_LENGTH = Math.ceil(polylineLength(MARK_LINES));
const GREEN_LENGTH = Math.ceil(polylineLength(MARK_GREEN));

/** One loop, as on the website: draw 0–45%, hold to 60%, undraw to 100%. */
const LOOP_MS = 2400;
const GREEN_LAG = 220 / LOOP_MS;
const ease = Easing.inOut(Easing.cubic);

/** Dash offset for loop position t (0–1): length → 0 (drawn) → −length (undrawn ahead). */
function dashOffset(t: number, length: number) {
  "worklet";
  if (t < 0.45) return length * (1 - ease(t / 0.45));
  if (t < 0.6) return 0;
  return -length * ease((t - 0.6) / 0.4);
}

/** Letters fade 0.25 → 1 while the mark is drawn, then back. */
function lettersOpacity(t: number) {
  "worklet";
  if (t < 0.45) return 0.25 + 0.75 * ease(t / 0.45);
  if (t < 0.6) return 1;
  return 1 - 0.75 * ease((t - 0.6) / 0.4);
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);
const isNative = Platform.OS !== "web";
const webPulse = { dataSet: { skeleton: "true" } } as unknown as ViewProps;

/**
 * The animated Zee Store logo.
 *
 * - `size` is the logo's height in points.
 * - `lettering` adds "ZEE STORE" under the mark (default: when 48pt or taller).
 * - `decorative` drops its own progress role when a parent already announces the wait.
 * - `delayed` keeps it invisible for the first 300ms and then fades it in, so quick loads never flash
 *   it (the website does the same). Use it for whole-screen loaders.
 *
 * Reduce Motion shows the finished logo with a gentle fade instead of the drawing. On web (the
 * development preview and unit tests) it is a still logo with the CSS pulse.
 */
export function ZeeLoader({
  size = 24,
  lettering,
  delayed = false,
  decorative = false,
  testID,
}: {
  size?: number;
  lettering?: boolean;
  delayed?: boolean;
  decorative?: boolean;
  testID?: string;
}) {
  const { colors, resolved } = useTheme();
  const reduceMotion = useReducedMotion();
  const stacked = lettering ?? size >= 48;
  const variant = stacked ? "stacked" : "mark";
  const weight = stacked ? WEIGHT : { ...WEIGHT, ...SMALL_WEIGHT };
  const animate = isNative && !reduceMotion;

  const loop = useSharedValue(animate ? 0 : 0.5);
  const fade = useSharedValue(1);
  const shown = useSharedValue(delayed && isNative ? 0 : 1);

  useEffect(() => {
    if (!isNative) return;
    if (delayed) shown.set(withDelay(300, withTiming(1, { duration: 350 })));
    if (animate) {
      loop.set(0);
      loop.set(withRepeat(withTiming(1, { duration: LOOP_MS, easing: Easing.linear }), -1, false));
    } else {
      loop.set(0.5);
      fade.set(withRepeat(withTiming(0.45, { duration: LOOP_MS / 2, easing: ease }), -1, true));
    }
    return () => {
      cancelAnimation(loop);
      cancelAnimation(fade);
      cancelAnimation(shown);
    };
  }, [animate, delayed, loop, fade, shown]);

  const linesProps = useAnimatedProps(() => ({
    strokeDashoffset: dashOffset(loop.get(), LINES_LENGTH),
  }));
  const greenProps = useAnimatedProps(() => ({
    strokeDashoffset: dashOffset((loop.get() - GREEN_LAG + 1) % 1, GREEN_LENGTH),
  }));
  const lettersProps = useAnimatedProps(() => ({ opacity: lettersOpacity(loop.get()) }));
  const holder = useAnimatedStyle(() => ({ opacity: shown.get() * fade.get() }));

  const green = GREEN[resolved];
  const box = { width: size * ASPECT[variant], height: size };

  const lines = { stroke: colors.ink, strokeWidth: weight.lines, d: MARK_LINES };
  const greenZ = { stroke: green, strokeWidth: weight.green, d: MARK_GREEN };
  const letters = stacked ? (
    <>
      <Path d={LETTERS} />
      <Ellipse {...LETTER_O} />
    </>
  ) : null;

  if (!isNative) {
    return (
      <View
        testID={testID}
        accessibilityRole={decorative ? undefined : "progressbar"}
        style={box}
        {...webPulse}
      >
        <Svg width={box.width} height={box.height} viewBox={VIEW_BOX[variant]}>
          <G fill="none" strokeLinecap="round" strokeLinejoin="round">
            <Path {...lines} />
            <Path {...greenZ} />
            {letters ? (
              <G stroke={colors.ink} strokeWidth={WEIGHT.letters}>
                {letters}
              </G>
            ) : null}
          </G>
        </Svg>
      </View>
    );
  }

  return (
    <Animated.View
      testID={testID}
      accessibilityRole={decorative ? undefined : "progressbar"}
      style={[box, holder]}
    >
      <Svg width={box.width} height={box.height} viewBox={VIEW_BOX[variant]}>
        <G fill="none" strokeLinecap="round" strokeLinejoin="round">
          <AnimatedPath
            {...lines}
            strokeDasharray={animate ? [LINES_LENGTH, LINES_LENGTH] : undefined}
            animatedProps={animate ? linesProps : undefined}
          />
          <AnimatedPath
            {...greenZ}
            strokeDasharray={animate ? [GREEN_LENGTH, GREEN_LENGTH] : undefined}
            animatedProps={animate ? greenProps : undefined}
          />
          {letters ? (
            <AnimatedG
              stroke={colors.ink}
              strokeWidth={WEIGHT.letters}
              animatedProps={animate ? lettersProps : undefined}
            >
              {letters}
            </AnimatedG>
          ) : null}
        </G>
      </Svg>
    </Animated.View>
  );
}
