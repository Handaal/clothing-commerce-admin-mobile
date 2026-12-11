import { createElement } from "react";

// Test stand-in for expo-image: a plain <img> with the same source and label.
export function Image(props: {
  source: { uri: string };
  accessibilityLabel?: string;
  testID?: string;
}) {
  return createElement("img", {
    src: props.source.uri,
    alt: props.accessibilityLabel ?? "",
    "aria-label": props.accessibilityLabel,
    "data-testid": props.testID,
  });
}
