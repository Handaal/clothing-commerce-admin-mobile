import { CameraView, useCameraPermissions, type BarcodeType } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useI18n } from "../i18n";
import { haptic } from "./haptics";
import { AppIcon } from "./Icon";
import { radius, spacing } from "./theme";

/** The codes printed on clothing tags and shop labels (retail barcodes plus QR). */
export const TAG_BARCODE_TYPES: BarcodeType[] = [
  "ean13",
  "ean8",
  "upc_a",
  "upc_e",
  "code128",
  "code39",
  "code93",
  "itf14",
  "qr",
];

/** Scanning needs a phone camera; the web build never offers it. */
export function scanningAvailable(): boolean {
  return Platform.OS === "ios" || Platform.OS === "android";
}

/** Trim the scanner's raw text: tags sometimes carry stray spaces or line breaks. */
export function cleanScannedCode(raw: string): string {
  return raw.replace(/\s+/g, "").trim();
}

/** iPhone drops a sheet opened while the camera screen is still sliding away. */
const CLOSED_AFTER_MS = 500;

/**
 * Full-screen camera that reads one barcode and hands it back. Asks for camera access the first
 * time, explains how to turn it on in Settings when it was refused, and has a torch for dim shops.
 */
export function BarcodeScannerModal({
  visible,
  onClose,
  onScanned,
  title,
}: {
  visible: boolean;
  onClose: () => void;
  onScanned: (code: string) => void;
  title?: string;
}) {
  // The code is handed over once the camera screen is gone, so `onScanned` may open another sheet.
  const latest = useRef(onScanned);
  useEffect(() => {
    latest.current = onScanned;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const handOver = (code: string) => {
    timer.current = setTimeout(() => latest.current(code), CLOSED_AFTER_MS);
  };
  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      {visible ? <ScannerBody onClose={onClose} onScanned={handOver} title={title} /> : null}
    </Modal>
  );
}

function ScannerBody({
  onClose,
  onScanned,
  title,
}: {
  onClose: () => void;
  onScanned: (code: string) => void;
  title?: string;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  // One scan per opening: the camera reports the same code many times a second.
  const [done, setDone] = useState(false);

  const handleScan = ({ data }: { data: string }) => {
    if (done) return;
    const code = cleanScannedCode(data);
    if (!code) return;
    setDone(true);
    haptic("success");
    onScanned(code);
    onClose();
  };

  const granted = permission?.granted === true;

  return (
    <View style={styles.root} testID="barcode-scanner">
      {granted ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: TAG_BARCODE_TYPES }}
          onBarcodeScanned={done ? undefined : handleScan}
        />
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top + spacing.md }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          onPress={onClose}
          hitSlop={10}
          style={styles.roundButton}
        >
          <AppIcon name="close" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {title ?? t("scan.title")}
        </Text>
        {granted ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={torch ? t("scan.torchOff") : t("scan.torchOn")}
            accessibilityState={{ selected: torch }}
            onPress={() => setTorch((on) => !on)}
            hitSlop={10}
            style={[styles.roundButton, torch && styles.roundButtonOn]}
          >
            <AppIcon name={torch ? "flashlight" : "flashlight-off"} size={22} color="#fff" />
          </Pressable>
        ) : (
          <View style={styles.roundSpacer} />
        )}
      </View>

      {granted ? (
        <View style={styles.middle} pointerEvents="none">
          <View style={styles.frame} />
          <Text style={styles.help}>{t("scan.help")}</Text>
        </View>
      ) : (
        <View style={styles.middle}>
          <AppIcon name="camera-outline" size={48} color="#fff" />
          <Text style={styles.permissionTitle}>{t("scan.permissionTitle")}</Text>
          <Text style={styles.help}>
            {permission && !permission.canAskAgain
              ? t("scan.permissionSettings")
              : t("scan.permissionBody")}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (permission && !permission.canAskAgain) {
                void Linking.openSettings();
              } else {
                void requestPermission();
              }
            }}
            style={styles.permissionButton}
          >
            <Text style={styles.permissionButtonText}>
              {permission && !permission.canAskAgain
                ? t("scan.openSettings")
                : t("scan.allowCamera")}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  title: { flex: 1, color: "#fff", fontSize: 17, fontWeight: "700", textAlign: "center" },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  roundButtonOn: { backgroundColor: "rgba(255,255,255,0.4)" },
  roundSpacer: { width: 44, height: 44 },
  middle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  frame: {
    width: "78%",
    aspectRatio: 1.6,
    borderRadius: radius.lg,
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.9)",
  },
  help: {
    color: "#fff",
    fontSize: 15,
    textAlign: "center",
    lineHeight: 21,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowRadius: 4,
  },
  permissionTitle: { color: "#fff", fontSize: 19, fontWeight: "700", textAlign: "center" },
  permissionButton: {
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: "#fff",
  },
  permissionButtonText: { color: "#000", fontSize: 16, fontWeight: "700" },
});
