import { AccountPasswordSchema, ApiHttpError } from "@shifted/clothing-commerce-sdk";
import { useEffect, useEffectEvent, useState } from "react";
import { StyleSheet, View } from "react-native";

import { biometricIcon, biometricNameKey, useAppLock } from "../auth/AppLock";
import {
  confirmWithBiometrics,
  forgetBiometricSignIn,
  readSavedSignIn,
  savedSignInUsername,
} from "../auth/biometrics";
import { useI18n, type MessageKey } from "../i18n";
import { BusinessSetupScreen } from "../onboarding/BusinessSetupScreen";
import { useSession } from "../session/SessionProvider";
import {
  Body,
  Checkbox,
  Eyebrow,
  LoadingBlock,
  Notice,
  PrimaryButton,
  Screen,
  ScrollScreen,
  TextButton,
  TextField,
  Title,
} from "./components";
import { AppIcon } from "./Icon";
import { LanguageToggle } from "./LanguageToggle";
import { radius, spacing } from "./theme";
import { useAsync } from "./useAsync";
import { createThemedStyles } from "./useTheme";
import { NotActivatedScreen } from "../licence/Licence";

/**
 * Signed out: an installation nobody has set up opens the one-time setup; every other state signs in. If the
 * service can't be reached we still show sign-in, never setup.
 */
export function SignedOutScreen() {
  const { t } = useI18n();
  const { getInstallationSetup, getLicenseStatus } = useSession();
  const setup = useAsync(getInstallationSetup);
  const licence = useAsync(getLicenseStatus);
  if (setup.state.status === "loading")
    return (
      <Screen>
        <LoadingBlock variant="page" label={t("home.loadingContext")} />
      </Screen>
    );
  if (setup.state.status === "success" && setup.state.data.phase === "new")
    return <BusinessSetupScreen onExists={setup.reload} />;
  // SDK 0.72: an installed shop with no valid key. The key is entered on the POS.
  if (licence.state.status === "success" && !licence.state.data.activated)
    return (
      <NotActivatedScreen
        status={licence.state.data}
        onRetry={() => {
          licence.reload();
          setup.reload();
        }}
      />
    );
  return (
    <SignInScreen
      continueSetup={setup.state.status === "success" && setup.state.data.phase === "in_progress"}
      onReconnect={setup.state.status === "error" ? setup.reload : undefined}
    />
  );
}

export function SignInScreen({
  continueSetup = false,
  onReconnect,
}: {
  continueSetup?: boolean;
  onReconnect?: () => void;
}) {
  const { styles, colors } = useStyles();
  const { signIn, recoverAccount } = useSession();
  const { t } = useI18n();
  const lock = useAppLock();
  const method = t(biometricNameKey(lock.support.kind));
  // The username kept for Face ID sign-in on this phone (only while the lock is on).
  const [savedUser, setSavedUser] = useState<string | null>(null);
  useEffect(() => {
    if (!lock.enabled) return;
    let active = true;
    void savedSignInUsername().then((name) => active && setSavedUser(name));
    return () => {
      active = false;
    };
  }, [lock.enabled]);
  const quickUser = lock.enabled ? savedUser : null;
  const [mode, setMode] = useState<"sign-in" | "recover">("sign-in");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "danger" | "success"; key: MessageKey } | null>(
    null,
  );
  const recovering = mode === "recover";

  const submit = async () => {
    if (busy) return;
    const name = username.trim().toLowerCase();
    if (!name || !password || (recovering && !recoveryCode.trim()))
      return setNotice({ tone: "danger", key: recovering ? "setup.required" : "signIn.missing" });
    if (recovering && !AccountPasswordSchema.safeParse(password).success)
      return setNotice({ tone: "danger", key: "setup.err.password" });
    setBusy(true);
    setNotice(null);
    try {
      if (recovering) {
        await recoverAccount({ username: name, recoveryCode, newPassword: password });
        switchTo("sign-in");
        setNotice({ tone: "success", key: "signIn.recovered" });
      } else {
        await signIn({ username: name, password });
        lock.afterPasswordSignIn({ username: name, password });
      }
    } catch (error) {
      const status = error instanceof ApiHttpError ? error.status : 0;
      setNotice({
        tone: "danger",
        key:
          status === 429
            ? "signIn.locked"
            : status === 422
              ? "setup.err.password"
              : status === 400 || status === 401
                ? recovering
                  ? "signIn.recoverWrong"
                  : "signIn.wrong"
                : "signIn.failed",
      });
    } finally {
      setBusy(false);
    }
  };
  const quickSignIn = async () => {
    if (busy) return;
    setNotice(null);
    const passed = await confirmWithBiometrics(t("lock.unlockPrompt"), t("common.cancel"));
    if (!passed) return;
    const saved = await readSavedSignIn();
    if (!saved) return setSavedUser(null);
    setBusy(true);
    try {
      await signIn(saved);
    } catch (error) {
      const status = error instanceof ApiHttpError ? error.status : 0;
      if (status === 400 || status === 401) {
        await forgetBiometricSignIn();
        setSavedUser(null);
        setUsername(saved.username);
        setQuickNotice(t("lock.signInStale", { method }));
      } else {
        setNotice({ tone: "danger", key: status === 429 ? "signIn.locked" : "signIn.failed" });
      }
    } finally {
      setBusy(false);
    }
  };
  const [quickNotice, setQuickNotice] = useState<string | null>(null);

  // Opening the app signed out: ask for Face ID by itself, unless the person is already typing.
  const askByItself = useEffectEvent(() => {
    lock.autoSignInUsed();
    if (!recovering && !username && !password) void quickSignIn();
  });
  const shouldAsk = quickUser !== null && lock.autoSignIn;
  useEffect(() => {
    if (!shouldAsk) return;
    const timer = setTimeout(() => askByItself(), 0);
    return () => clearTimeout(timer);
  }, [shouldAsk]);

  function switchTo(next: typeof mode) {
    setMode(next);
    setNotice(null);
    setPassword("");
    setRecoveryCode("");
  }

  return (
    <ScrollScreen>
      <View style={styles.brandMark}>
        <AppIcon name="briefcase-variant-outline" size={26} color={colors.onBrand} />
      </View>
      <Eyebrow>{t("signIn.eyebrow")}</Eyebrow>
      <Title>{t(recovering ? "signIn.recoverTitle" : "signIn.title")}</Title>
      <Body>{t(recovering ? "signIn.recoverBody" : "signIn.subtitle")}</Body>
      {quickUser && !recovering ? (
        <PrimaryButton
          testID="sign-in-biometric"
          icon={biometricIcon(lock.support.kind)}
          label={`${t("lock.signInWith", { method })} · ${t("lock.signInAs", { username: quickUser })}`}
          onPress={() => void quickSignIn()}
          disabled={busy}
        />
      ) : null}
      {quickNotice ? (
        <Notice tone="info" message={quickNotice} testID="sign-in-quick-notice" />
      ) : null}
      {onReconnect ? (
        <Notice
          tone="warning"
          message={t("signIn.offline")}
          action={<TextButton label={t("common.retry")} icon="refresh" onPress={onReconnect} />}
        />
      ) : null}
      {continueSetup && !recovering ? (
        <Notice tone="info" message={t("signIn.continueSetup")} testID="sign-in-continue-setup" />
      ) : null}
      <TextField
        label={t("signIn.username")}
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        testID="sign-in-username"
      />
      {recovering ? (
        <TextField
          label={t("signIn.recoveryCode")}
          value={recoveryCode}
          onChangeText={setRecoveryCode}
          autoCapitalize="characters"
          testID="sign-in-recovery-code"
        />
      ) : null}
      <TextField
        label={t(recovering ? "signIn.newPassword" : "signIn.password")}
        value={password}
        onChangeText={setPassword}
        hint={recovering ? t("setup.passwordHint") : undefined}
        secure={!show}
        autoCapitalize="none"
        testID="sign-in-password"
      />
      <Checkbox label={t("setup.show")} checked={show} onChange={setShow} />
      {notice ? (
        <Notice tone={notice.tone} message={t(notice.key)} testID="sign-in-notice" />
      ) : null}
      <PrimaryButton
        testID="sign-in-submit"
        label={t(busy ? "signIn.submitting" : recovering ? "signIn.recover" : "signIn.submit")}
        icon={recovering ? "check" : "login"}
        onPress={() => void submit()}
        disabled={busy}
      />
      <TextButton
        label={t(recovering ? "signIn.back" : "signIn.forgot")}
        testID="sign-in-switch"
        onPress={() => switchTo(recovering ? "sign-in" : "recover")}
      />
      <LanguageToggle />
    </ScrollScreen>
  );
}

/** Signed in, but this account no longer belongs to an active business. */
export function NoAccessScreen() {
  const { t } = useI18n();
  const { reload, signOut } = useSession();
  return (
    <Screen>
      <Title testID="no-access">{t("signIn.noAccessTitle")}</Title>
      <Body>{t("signIn.noAccessBody")}</Body>
      <PrimaryButton label={t("common.retry")} onPress={reload} />
      <TextButton label={t("common.signOut")} icon="logout" onPress={() => void signOut()} />
    </Screen>
  );
}

const useStyles = createThemedStyles((colors) => ({
  colors,
  styles: StyleSheet.create({
    brandMark: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      backgroundColor: colors.brand,
      marginBottom: spacing.sm,
    },
  }),
}));
