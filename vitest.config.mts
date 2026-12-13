import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// The unit suite runs under Node by default; UI component specs opt into jsdom with a per-file
// `// @vitest-environment jsdom` pragma. React Native primitives are resolved to their
// react-native-web implementations (the same mapping the Expo web build uses) so screens can be
// rendered and asserted with @testing-library/react. The regex is anchored so it maps only the bare
// `react-native` specifier and never the `react-native-*` packages.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: "react-native-web" },
      {
        find: /^@expo\/vector-icons\/MaterialCommunityIcons$/,
        replacement: fileURLToPath(
          new URL("./src/test-support/MaterialCommunityIcons.tsx", import.meta.url),
        ),
      },
      // react-native-svg loads native component specs that jsdom cannot; tests draw plain DOM SVG.
      {
        find: /^react-native-svg$/,
        replacement: fileURLToPath(
          new URL("./src/test-support/ReactNativeSvg.tsx", import.meta.url),
        ),
      },
      // Expo native modules (camera, image, biometrics, notifications, network, long lists) cannot
      // load under jsdom; each gets a small stand-in with the shapes the app uses.
      ...[
        ["expo-camera", "ExpoCamera.tsx"],
        ["expo-constants", "ExpoConstants.ts"],
        ["@shopify/flash-list", "FlashList.tsx"],
        ["@react-native-community/netinfo", "NetInfo.ts"],
        ["expo-local-authentication", "LocalAuthentication.ts"],
        ["expo-image", "ExpoImage.tsx"],
        ["expo-secure-store", "SecureStore.ts"],
      ].map(([name, file]) => ({
        find: new RegExp(`^${name.replace("/", "\\/")}$`),
        replacement: fileURLToPath(new URL(`./src/test-support/${file}`, import.meta.url)),
      })),
      {
        find: /^react-native-safe-area-context$/,
        replacement: fileURLToPath(
          new URL("./src/test-support/SafeAreaContext.tsx", import.meta.url),
        ),
      },
    ],
  },
  test: {
    // Reanimated ships extensionless ESM that Node cannot load directly; let Vite transform it (and
    // its worklets runtime) so the `react-native` → `react-native-web` alias applies inside it too.
    server: { deps: { inline: ["react-native-reanimated", "react-native-worklets"] } },
    setupFiles: ["src/test-support/motion-setup.ts"],
  },
});
