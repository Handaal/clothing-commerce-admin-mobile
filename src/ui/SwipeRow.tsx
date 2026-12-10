import { useMemo, useState, type ReactNode } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

import { useI18n } from "../i18n";
import { haptic } from "./haptics";
import { spring } from "./motion";
import { AppIcon, type AppIconName } from "./Icon";
import { radius, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";

export interface SwipeAction {
  key: string;
  label: string;
  icon: AppIconName;
  tone?: "brand" | "success" | "neutral";
  onPress: () => void;
}

const ACTION_WIDTH = 76;
const OPEN_THRESHOLD = 36;

/**
 * A list row that slides sideways to reveal quick actions (call, WhatsApp…). Swipe toward the reading
 * start to open, the other way (or tap an action) to close. Actions here are shortcuts that leave the
 * app or navigate — never a data change — and every one is also exposed to screen readers as an
 * accessibility action, so nothing depends on the gesture. The core PanResponder reads the finger (so
 * it works on phones and the web build alike) and Reanimated moves the row on the UI thread. Dragging
 * past the actions meets rubber-band resistance; a quick flick opens or closes regardless of distance.
 */
export function SwipeRow({
  actions,
  children,
  testID,
}: {
  actions: readonly SwipeAction[];
  children: ReactNode;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const width = actions.length * ACTION_WIDTH;
  // Physical direction: in Arabic the row slides right to reveal actions on the left.
  const sign = isRTL ? 1 : -1;
  // A reading-direction or action-count change starts the row closed again: a fresh offset and
  // controller per layout, and "open" only counts for the layout it was opened in.
  const layoutKey = `${sign}:${width}`;
  const offset = useSharedValue(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = openKey === layoutKey;

  const responder = useMemo(() => {
    // A new layout starts closed: snap the shared offset home with the fresh controller.
    offset.set(0);
    return createSwipeController(offset, sign, width, (next) =>
      setOpenKey(next ? layoutKey : null),
    );
  }, [offset, sign, width, layoutKey]);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  const settle = responder.settle;

  if (actions.length === 0) return <>{children}</>;

  return (
    <View
      testID={testID}
      style={styles.container}
      accessibilityActions={actions.map((action) => ({ name: action.key, label: action.label }))}
      onAccessibilityAction={(event) =>
        actions.find((action) => action.key === event.nativeEvent.actionName)?.onPress()
      }
    >
      <View
        style={[styles.actions, isRTL ? styles.actionsLeft : styles.actionsRight, { width }]}
        // Hidden actions must not be tabbable/readable until revealed (they're also a11y actions).
        importantForAccessibility={open ? "auto" : "no-hide-descendants"}
        accessibilityElementsHidden={!open}
      >
        {actions.map((action) => {
          const background =
            action.tone === "success"
              ? colors.success
              : action.tone === "neutral"
                ? colors.inkMuted
                : colors.brandFixed;
          return (
            <Pressable
              key={action.key}
              testID={testID ? `${testID}-${action.key}` : undefined}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              onPress={() => {
                settle(false);
                action.onPress();
              }}
              style={({ pressed }) => [
                styles.action,
                { backgroundColor: background },
                pressed && { opacity: 0.85 },
              ]}
            >
              <AppIcon name={action.icon} size={20} color={colors.white} />
              <Text numberOfLines={1} style={styles.actionLabel}>
                {action.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Animated.View {...responder.pan.panHandlers} style={slide}>
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * Gesture state and handlers for one row. Kept outside the component so the open/closed bookkeeping
 * is plain closure state that render never reads.
 */
function createSwipeController(
  offset: SharedValue<number>,
  sign: number,
  width: number,
  onOpenChange: (open: boolean) => void,
) {
  let isOpen = false;
  const settle = (next: boolean, velocity = 0) => {
    isOpen = next;
    onOpenChange(next);
    offset.set(withSpring(next ? sign * width : 0, { ...spring.settle, velocity }));
  };
  /** Distance past the open position meets increasing resistance instead of a hard stop. */
  const rubberBand = (overshoot: number) => (overshoot * 0.35) / (1 + Math.abs(overshoot) / 160);
  const pan = PanResponder.create({
    // Only claim clearly horizontal drags, so vertical scrolling and taps keep working.
    onMoveShouldSetPanResponder: (_, gesture) =>
      Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderMove: (_, gesture) => {
      const base = isOpen ? sign * width : 0;
      // Distance travelled toward "open", in reading direction (positive = opening).
      const travel = (base + gesture.dx) * sign;
      const shaped =
        travel < 0
          ? rubberBand(travel)
          : travel > width
            ? width + rubberBand(travel - width)
            : travel;
      offset.set(shaped * sign);
    },
    onPanResponderRelease: (_, gesture) => {
      const moved = gesture.dx * sign;
      const flick = gesture.vx * sign;
      // Velocity carried into the settle spring (px/s), so a flick lands smoothly.
      const velocity = gesture.vx * 1000;
      if (!isOpen && (moved > OPEN_THRESHOLD || flick > 0.5)) {
        haptic("light");
        settle(true, velocity);
      } else if (isOpen && (moved < -OPEN_THRESHOLD / 2 || flick < -0.5)) {
        settle(false, velocity);
      } else {
        settle(isOpen, velocity);
      }
    },
    onPanResponderTerminate: () => settle(isOpen),
  });
  return { pan, settle };
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    container: { position: "relative", borderRadius: radius.lg, overflow: "hidden" },
    actions: {
      position: "absolute",
      top: 0,
      bottom: 0,
      flexDirection: "row",
      backgroundColor: colors.surfaceMuted,
    },
    actionsRight: { right: 0 },
    actionsLeft: { left: 0 },
    action: {
      width: ACTION_WIDTH,
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingHorizontal: spacing.xs,
    },
    actionLabel: { color: colors.white, ...typography.micro, fontWeight: "800" },
  });
  return { colors, styles };
});
