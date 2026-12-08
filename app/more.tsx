import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useI18n } from "../src/i18n";
import { groupedManagementSections, SECTION_GROUP_LABEL_KEYS } from "../src/navigation/sections";
import { useSession } from "../src/session/SessionProvider";
import { tenantDisplayName } from "../src/tenant/presentation";
import {
  ConfirmDialog,
  Divider,
  HeaderIconButton,
  webLift,
  PageHeader,
  ScrollScreen,
  Surface,
  TextButton,
} from "../src/ui/components";
import { AppIcon } from "../src/ui/Icon";
import { LanguageToggle } from "../src/ui/LanguageToggle";
import { ThemeToggle } from "../src/ui/ThemeToggle";
import { radius, spacing, typography } from "../src/ui/theme";
import { createThemedStyles } from "../src/ui/useTheme";

export default function MoreRoute() {
  const { styles, colors } = useStyles();
  const router = useRouter();
  const { state, signOut } = useSession();
  const { t } = useI18n();
  const [signOutOpen, setSignOutOpen] = useState(false);

  if (state.phase !== "ready") return <Redirect href="/" />;

  const businessName = tenantDisplayName(state.context.tenant.name);
  const groups = groupedManagementSections(state.context);

  return (
    <ScrollScreen>
      <PageHeader
        eyebrow={t("more.eyebrow")}
        title={t("more.title")}
        action={
          <HeaderIconButton
            testID="more-search"
            label={t("search.open")}
            icon="magnify"
            variant="secondary"
            onPress={() => router.push("/search")}
          />
        }
      />

      {/* Tools grouped by the task the owner is doing, most frequent first. */}
      {groups.map((bucket) => (
        <View key={bucket.group} style={styles.group}>
          <View style={styles.groupHeading}>
            <AppIcon
              name={SECTION_GROUP_LABEL_KEYS[bucket.group].icon}
              size={16}
              color={colors.accent}
            />
            <Text style={styles.groupTitle}>
              {t(SECTION_GROUP_LABEL_KEYS[bucket.group].labelKey)}
            </Text>
          </View>
          {/* A grid of icon tiles: names only, like a phone's app grid — nothing to read. */}
          <View style={styles.grid}>
            {bucket.sections.map((section) => (
              <Pressable
                key={section.id}
                testID={`section-${section.id}`}
                accessibilityRole="button"
                accessibilityHint={t(section.descriptionKey)}
                onPress={() => router.push(section.route!)}
                {...webLift}
                style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
              >
                <View style={styles.iconTile}>
                  <AppIcon name={section.icon} size={22} color={colors.brand} />
                </View>
                <Text numberOfLines={2} style={styles.title}>
                  {t(section.labelKey)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      {/* ─── Account (last: set once, rarely changed) ───────────────────────────────────────── */}
      <View style={styles.group}>
        <View style={styles.groupHeading}>
          <AppIcon name="account-circle-outline" size={16} color={colors.accent} />
          <Text style={styles.groupTitle}>{t("more.account")}</Text>
        </View>
        <Surface testID="more-account" style={styles.accountCard}>
          <View style={styles.accountRow}>
            <View style={styles.accountSeal}>
              <Text style={styles.accountInitial}>
                {businessName.trim().slice(0, 1).toUpperCase() || "•"}
              </Text>
            </View>
            <View style={styles.accountCopy}>
              <Text style={styles.accountLabel}>{t("more.activeBusiness")}</Text>
              <Text numberOfLines={1} style={styles.accountName}>
                {businessName}
              </Text>
            </View>
          </View>
          <Divider />
          <ThemeToggle />
          <Divider />
          <LanguageToggle />
          <Divider />
          <TextButton
            testID="more-sign-in-settings"
            label={t("account.title")}
            icon="account-key-outline"
            onPress={() => router.push("/account")}
          />
          <TextButton
            testID="more-sign-out"
            label={t("more.signOut")}
            icon="logout"
            onPress={() => setSignOutOpen(true)}
          />
        </Surface>
      </View>

      <ConfirmDialog
        testID="sign-out-dialog"
        visible={signOutOpen}
        title={t("more.signOutTitle")}
        message={t("more.signOutMessage")}
        confirmLabel={t("more.signOut")}
        icon="logout"
        onCancel={() => setSignOutOpen(false)}
        onConfirm={() => {
          setSignOutOpen(false);
          void signOut();
        }}
      />
    </ScrollScreen>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    accountCard: { gap: spacing.md },
    accountRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    accountSeal: {
      width: 52,
      height: 52,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      backgroundColor: colors.brand,
    },
    accountInitial: { color: colors.onBrand, ...typography.title },
    accountCopy: { flex: 1, minWidth: 0, gap: 2 },
    accountLabel: {
      color: colors.accent,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 1.2,
      textTransform: "uppercase",
    },
    accountName: { color: colors.ink, ...typography.subtitle },
    accountStatus: {
      color: colors.inkMuted,
      ...typography.caption,
      fontWeight: "600",
      textTransform: "capitalize",
    },
    group: { gap: spacing.sm },
    groupHeading: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      marginTop: spacing.sm,
    },
    groupTitle: {
      color: colors.inkMuted,
      ...typography.caption,
      fontWeight: "800",
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    tile: {
      flexGrow: 1,
      flexBasis: "46%",
      // Half width at most, so a group's odd tile doesn't stretch across the row.
      maxWidth: "48.5%",
      minWidth: 136,
      minHeight: 96,
      gap: spacing.sm,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
    },
    tilePressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
    iconTile: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    iconTileMuted: { backgroundColor: colors.surfaceMuted },
    title: { color: colors.ink, ...typography.bodySmall, fontWeight: "800" },
  });
  return { colors, styles };
});
