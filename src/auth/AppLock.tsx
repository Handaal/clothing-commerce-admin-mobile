import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useI18n, type MessageKey } from "../i18n";
import { useSession } from "../session/SessionProvider";
import { addSignOutTask } from "../session/sign-out-tasks";
import {
  Body,
  ConfirmDialog,
  FormSection,
  PrimaryButton,
  TextButton,
  Title,
  Toggle,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { useToast } from "../ui/Toast";
import { radius, spacing } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import {
  biometricOfferShown,
  biometricSupport,
  confirmWithBiometrics,
  markBiometricOfferShown,
  readBiometricLock,
  saveBiometricSignIn,
  writeBiometricLock,
  type BiometricKind,
  type BiometricSupport,
  type SavedSignIn,
} from "./biometrics";

/** Back from the background after this long → ask for Face ID again. */
export const RELOCK_AFTER_MS = 60_000;

interface AppLockValue {
  support: BiometricSupport;
  /** null while the setting is being read. */
  enabled: boolean | null;
  setEnabled: (on: boolean) => Promise<boolean>;
  /** Called after a password sign-in: refresh kept details, or ask "Use Face ID next time?". */
  afterPasswordSignIn: (saved: SavedSignIn) => void;
  /**
   * True when the sign-in screen should ask for Face ID by itself: once each time the app opens or
   * returns after a minute, but not right after the person chose to sign out.
   */
  autoSignIn: boolean;
  autoSignInUsed: () => void;
}

const AppLockContext = createContext<AppLockValue>({
  support: { available: false, kind: "passcode" },
  enabled: false,
  setEnabled: async () => false,
  afterPasswordSignIn: () => undefined,
  autoSignIn: false,
  autoSignInUsed: () => undefined,
});

export function useAppLock(): AppLockValue {
  return useContext(AppLockContext);
}

/** "Face ID", "Touch ID", "Fingerprint"… the words the phone itself uses. */
export function biometricNameKey(kind: BiometricKind): MessageKey {
  if (kind === "face") return Platform.OS === "ios" ? "lock.faceId" : "lock.faceUnlock";
  if (kind === "fingerprint") return Platform.OS === "ios" ? "lock.touchId" : "lock.fingerprint";
  if (kind === "iris") return "lock.iris";
  return "lock.passcode";
}

export function biometricIcon(kind: BiometricKind): AppIconName {
  if (kind === "face") return "face-recognition";
  return kind === "fingerprint" ? "fingerprint" : "lock-outline";
}

const SIGNED_OUT_PHASES = new Set(["initializing", "signed-out"]);

/**
 * Wraps the signed-in app. With the lock on, a cover hides every screen until Face ID (or the
 * phone's passcode) passes: when the app opens with a kept sign-in, and when it returns after a
 * minute in the background. A fresh password sign-in never asks again straight away.
 */
export function AppLockProvider({ children }: { children: ReactNode }) {
  const { state, signOut } = useSession();
  const { t } = useI18n();
  const toast = useToast();
  const [support, setSupport] = useState<BiometricSupport>({
    available: false,
    kind: "passcode",
  });
  const [enabled, setEnabledState] = useState<boolean | null>(Platform.OS === "web" ? false : null);
  // Starts locked: a kept sign-in opening the app must pass Face ID first.
  const [locked, setLocked] = useState(true);
  const [offer, setOffer] = useState<SavedSignIn | null>(null);
  const [autoSignIn, setAutoSignIn] = useState(true);
  const backgroundAt = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([biometricSupport(), readBiometricLock()]).then(([found, on]) => {
      if (!active) return;
      setSupport(found);
      setEnabledState(on && found.available);
      if (!(on && found.available)) setLocked(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") backgroundAt.current = Date.now();
      if (next === "active" && backgroundAt.current !== null) {
        if (Date.now() - backgroundAt.current >= RELOCK_AFTER_MS) {
          setLocked(true);
          setAutoSignIn(true);
        }
        backgroundAt.current = null;
      }
    });
    return () => subscription.remove();
  }, []);

  const signedIn = !SIGNED_OUT_PHASES.has(state.phase);
  const autoSignInUsed = useCallback(() => setAutoSignIn(false), []);
  useEffect(() => {
    if (!signedIn) return;
    return addSignOutTask(async () => setAutoSignIn(false));
  }, [signedIn]);
  // Signing in with the password is proof enough: the cover only returns on the next open/return.
  if (state.phase === "signed-out" && locked) setLocked(false);

  const setEnabled = useCallback(
    async (on: boolean) => {
      if (on) {
        const passed = await confirmWithBiometrics(t("lock.confirmPrompt"), t("common.cancel"));
        if (!passed) return false;
      }
      await writeBiometricLock(on);
      setEnabledState(on);
      setLocked(false);
      return true;
    },
    [t],
  );

  const afterPasswordSignIn = useCallback(
    (saved: SavedSignIn) => {
      if (!support.available) return;
      if (enabled) {
        // The password may have changed: keep the new one for Face ID sign-in.
        void saveBiometricSignIn(saved);
        return;
      }
      void biometricOfferShown().then((shown) => {
        if (!shown) setOffer(saved);
      });
    },
    [enabled, support.available],
  );

  const acceptOffer = async () => {
    const saved = offer;
    setOffer(null);
    void markBiometricOfferShown();
    if (!saved) return;
    const method = t(biometricNameKey(support.kind));
    const turnedOn = await setEnabled(true);
    if (turnedOn) {
      await saveBiometricSignIn(saved);
      toast.success(t("lock.turnedOn", { method }));
    } else {
      toast.info(t("lock.notTurnedOn"));
    }
  };

  const value = useMemo<AppLockValue>(
    () => ({ support, enabled, setEnabled, afterPasswordSignIn, autoSignIn, autoSignInUsed }),
    [support, enabled, setEnabled, afterPasswordSignIn, autoSignIn, autoSignInUsed],
  );
  const unlocked = useCallback(() => setLocked(false), []);

  const covered = signedIn && locked && enabled !== false;
  return (
    <AppLockContext.Provider value={value}>
      {children}
      {covered ? (
        enabled === null ? (
          <BlankCover />
        ) : (
          <LockScreen kind={support.kind} onUnlocked={unlocked} onSignOut={() => void signOut()} />
        )
      ) : null}
      <ConfirmDialog
        visible={offer !== null}
        tone="brand"
        icon={biometricIcon(support.kind)}
        title={t("lock.offerTitle", { method: t(biometricNameKey(support.kind)) })}
        message={t("lock.offerBody")}
        confirmLabel={t("lock.offerYes")}
        cancelLabel={t("lock.offerNo")}
        onConfirm={() => void acceptOffer()}
        onCancel={() => {
          setOffer(null);
          void markBiometricOfferShown();
        }}
        testID="biometric-offer"
      />
    </AppLockContext.Provider>
  );
}

function BlankCover() {
  const { styles } = useStyles();
  return <View style={styles.cover} />;
}

function LockScreen({
  kind,
  onUnlocked,
  onSignOut,
}: {
  kind: BiometricKind;
  onUnlocked: () => void;
  onSignOut: () => void;
}) {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
  const method = t(biometricNameKey(kind));
  const [asking, setAsking] = useState(false);

  const unlock = useCallback(async () => {
    setAsking(true);
    const passed = await confirmWithBiometrics(t("lock.unlockPrompt"), t("common.cancel"));
    setAsking(false);
    if (passed) onUnlocked();
  }, [onUnlocked, t]);

  // Ask straight away; the button is there if the person cancelled. The answer always counts: the
  // session keeps loading behind this cover, and a re-render must not throw away a passed check.
  useEffect(() => {
    void confirmWithBiometrics(t("lock.unlockPrompt"), t("common.cancel")).then((passed) => {
      if (passed) onUnlocked();
    });
  }, [onUnlocked, t]);

  return (
    <View style={styles.cover} testID="app-lock">
      <SafeAreaView style={styles.content}>
        <View style={styles.mark}>
          <AppIcon name={biometricIcon(kind)} size={34} color={colors.onBrand} />
        </View>
        <Title>{t("lock.title")}</Title>
        <Body>{t("lock.body", { method })}</Body>
        <View style={styles.actions}>
          <PrimaryButton
            testID="app-lock-unlock"
            icon={biometricIcon(kind)}
            label={t("lock.unlock", { method })}
            disabled={asking}
            onPress={() => void unlock()}
          />
          <TextButton label={t("common.signOut")} testID="app-lock-sign-out" onPress={onSignOut} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  colors,
  styles: StyleSheet.create({
    cover: {
      position: "absolute",
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      zIndex: 100,
      elevation: 100,
      backgroundColor: colors.canvas,
    },
    content: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.md,
      paddingHorizontal: spacing.xxl,
    },
    mark: {
      width: 72,
      height: 72,
      borderRadius: radius.xl,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.brand,
      marginBottom: spacing.sm,
    },
    actions: { alignSelf: "stretch", gap: spacing.sm, marginTop: spacing.lg },
  }),
}));

/** The switch on "My sign-in". Hidden on phones without Face ID, a fingerprint or a passcode. */
export function BiometricLockSetting() {
  const { support, enabled, setEnabled } = useAppLock();
  const { t } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!support.available || enabled === null) return null;
  const method = t(biometricNameKey(support.kind));
  return (
    <FormSection title={t("lock.settingTitle", { method })} icon={biometricIcon(support.kind)}>
      <Toggle
        testID="biometric-lock-toggle"
        value={enabled}
        disabled={busy}
        label={t("lock.settingTitle", { method })}
        description={t("lock.settingBody", { method })}
        onValueChange={(next) => {
          setBusy(true);
          void setEnabled(next).then((changed) => {
            setBusy(false);
            if (changed) toast.success(t(next ? "lock.turnedOn" : "lock.turnedOff", { method }));
            else toast.info(t("lock.notTurnedOn"));
          });
        }}
      />
    </FormSection>
  );
}
