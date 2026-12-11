import { Image } from "expo-image";
import type { StyleProp, ImageStyle } from "react-native";

import { useReducedMotion } from "./useReducedMotion";
import { useTheme } from "./useTheme";

/**
 * Every photo in the app (product photos, website pictures, receipt logo). Photos are kept on the
 * phone after the first download, so reopening a product shows them at once, and a new photo fades
 * in over a soft grey instead of popping in (no fade with Reduce Motion).
 */
export function Photo({
  uri,
  style,
  fit = "cover",
  accessibilityLabel,
  testID,
}: {
  uri: string;
  style?: StyleProp<ImageStyle>;
  fit?: "cover" | "contain";
  accessibilityLabel?: string;
  testID?: string;
}) {
  const reduceMotion = useReducedMotion();
  const { colors } = useTheme();
  return (
    <Image
      testID={testID}
      source={{ uri }}
      style={[{ backgroundColor: fit === "cover" ? colors.surfaceMuted : undefined }, style]}
      contentFit={fit}
      cachePolicy="memory-disk"
      transition={reduceMotion ? 0 : 220}
      recyclingKey={uri}
      accessible={Boolean(accessibilityLabel)}
      accessibilityLabel={accessibilityLabel}
    />
  );
}
