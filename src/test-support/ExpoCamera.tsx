import { createElement } from "react";

// Test stand-in for expo-camera (its native module cannot load under jsdom). Scanning is never
// offered on the web build the tests render, so only the shapes the app imports are needed.
export type BarcodeType = string;

export function CameraView(props: { testID?: string }) {
  return createElement("div", { "data-testid": props.testID ?? "camera-view" });
}

export function useCameraPermissions() {
  return [{ granted: false, canAskAgain: true }, async () => ({ granted: false })] as const;
}
