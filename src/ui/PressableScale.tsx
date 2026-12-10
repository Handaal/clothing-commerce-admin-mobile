import { useState } from "react";
import {
  Platform,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type AnimatedProps,
} from "react-native-reanimated";

import { PRESS_SCALE, spring } from "./motion";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PressableScaleProps = Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle> | ((state: { pressed: boolean }) => StyleProp<ViewStyle>);
  /** How small the element gets while held. Large surfaces should shrink less (e.g. 0.985). */
  scaleTo?: number;
  /** Entrance/exit/move animations. They run on a wrapper so they never fight the press scale. */
  entering?: AnimatedProps<object>["entering"];
  exiting?: AnimatedProps<object>["exiting"];
  layout?: AnimatedProps<object>["layout"];
};

/**
 * A `Pressable` that shrinks slightly while held and springs back on release — the "this is a real
 * button" feel of native apps. A drop-in replacement: it accepts the same props, including a style
 * function of `{ pressed }`.
 *
 * Phones only. The web build keeps its CSS hover lift (`[data-lift]`), which an inline transform would
 * override. No vibration here: haptics stay reserved for deliberate confirmations (see `haptics.ts`).
 */
export function PressableScale({
  style,
  scaleTo = PRESS_SCALE,
  onPressIn,
  onPressOut,
  disabled,
  entering,
  exiting,
  layout,
  ...rest
}: PressableScaleProps) {
  const [pressed, setPressed] = useState(false);
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const native = Platform.OS !== "web";

  const resolved = typeof style === "function" ? style({ pressed }) : style;

  const pressable = (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(event: GestureResponderEvent) => {
        setPressed(true);
        if (native) scale.set(withSpring(scaleTo, spring.press));
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        setPressed(false);
        if (native) scale.set(withSpring(1, spring.press));
        onPressOut?.(event);
      }}
      style={native ? [resolved, animated] : resolved}
    />
  );
  // Reanimated layout animations drive `transform` too; on the same node they would overwrite the
  // press scale, so they live on a plain wrapper (only when given).
  if (!native || (!entering && !exiting && !layout)) return pressable;
  return (
    <Animated.View entering={entering} exiting={exiting} layout={layout}>
      {pressable}
    </Animated.View>
  );
}
