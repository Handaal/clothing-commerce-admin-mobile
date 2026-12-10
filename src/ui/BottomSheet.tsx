import { useEffect, useState, type ReactNode } from "react";
import {
  type AccessibilityRole,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { duration, spring } from "./motion";
import { radius, spacing } from "./theme";
import { createThemedStyles } from "./useTheme";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** How far below its resting place the sheet starts, and how far a drag must pull it to close. */
const ENTER_OFFSET = 360;
const DRAG_CLOSE = 90;

/**
 * A modal sheet that rises from the bottom of the screen. The caller keeps its own look
 * (`overlayStyle` for the dimmed backdrop, `sheetStyle` for the card); this component owns the motion:
 *
 * - Phones: the backdrop fades in while the sheet springs up; drag the handle down (or flick it) to
 *   close; on close it slides away before unmounting.
 * - Web: the original fade, with no delayed unmount (pointer users close with the scrim or Cancel).
 *
 * Tapping the backdrop closes; taps inside the sheet never do.
 */
export function BottomSheet({
  visible,
  onClose,
  overlayStyle,
  sheetStyle,
  overlayLabel,
  testID,
  accessibilityRole,
  grabber = true,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  overlayStyle: StyleProp<ViewStyle>;
  sheetStyle: StyleProp<ViewStyle>;
  /** Screen-reader label for the backdrop (it closes the sheet). */
  overlayLabel: string;
  testID?: string;
  accessibilityRole?: AccessibilityRole;
  /** The small drag handle at the top of the sheet (dragging works on phones only). */
  grabber?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const native = Platform.OS !== "web";

  // Phones keep the modal mounted until the closing slide finishes. Opening is derived during render
  // (no effect), closing is ended by the animation's completion callback.
  const [rendered, setRendered] = useState(visible);
  if (visible && !rendered) setRendered(true);

  const progress = useSharedValue(0);
  const drag = useSharedValue(0);
  // A drag-to-close bumps this counter from the gesture handler; the effect below turns it into the
  // caller's `onClose`, so the long-lived gesture handler never holds a stale callback.
  const [dragCloses, setDragCloses] = useState(0);
  useEffect(() => {
    if (dragCloses > 0) onClose();
    // Only a new drag-close should call it, not a changed callback identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragCloses]);

  useEffect(() => {
    if (!native) return;
    if (visible) {
      drag.set(0);
      progress.set(withSpring(1, spring.settle));
      return;
    }
    progress.set(
      withTiming(0, { duration: duration.quick }, (finished) => {
        if (finished) runOnJS(setRendered)(false);
      }),
    );
  }, [visible, native, progress, drag]);

  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
      onPanResponderMove: (_, g) => {
        // Downward follows the finger; upward resists — the sheet is already fully open.
        drag.set(g.dy > 0 ? g.dy : g.dy * 0.2);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > DRAG_CLOSE || g.vy > 0.9) {
          setDragCloses((count) => count + 1);
          return;
        }
        drag.set(withSpring(0, spring.settle));
      },
      onPanResponderTerminate: () => {
        drag.set(withSpring(0, spring.settle));
      },
    }),
  );

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const sheet = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.get()) * ENTER_OFFSET + Math.max(-24, drag.get()) }],
  }));

  return (
    <Modal
      visible={native ? rendered : visible}
      transparent
      animationType={native ? "none" : "fade"}
      onRequestClose={onClose}
    >
      <AnimatedPressable
        style={[overlayStyle, native && backdrop]}
        accessibilityLabel={overlayLabel}
        onPress={onClose}
      >
        <Animated.View style={[styles.lane, native && sheet]}>
          {/* Inner press is swallowed so tapping the sheet never dismisses it. */}
          <Pressable
            testID={testID}
            accessibilityRole={accessibilityRole}
            style={sheetStyle}
            onPress={() => {}}
          >
            {grabber ? (
              <View
                {...(native ? pan.panHandlers : null)}
                hitSlop={{ top: 12, bottom: 12, left: 40, right: 40 }}
                style={styles.grabberZone}
              >
                <View style={styles.grabber} />
              </View>
            ) : null}
            {children}
          </Pressable>
        </Animated.View>
      </AnimatedPressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((colors) =>
  StyleSheet.create({
    // Full width so the caller's sheet keeps its own width/maxWidth rules.
    lane: { width: "100%", alignItems: "center" },
    grabberZone: { alignSelf: "stretch", alignItems: "center", paddingBottom: spacing.xs },
    grabber: {
      width: 40,
      height: 4,
      borderRadius: radius.pill,
      backgroundColor: colors.borderStrong,
    },
  }),
);
