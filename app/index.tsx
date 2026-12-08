import { useRouter } from "expo-router";
import { useState } from "react";
import { ThemedStatusBar } from "../src/ui/ThemedStatusBar";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { classifyCommerceError } from "../src/commerce/errors";
import { HomeOperationalFocus } from "../src/home/HomeOperationalFocus";
import { HomeToday } from "../src/home/HomeToday";
import { ShopSetupHomeGate } from "../src/onboarding/ShopSetupHomeGate";
import { invalidateHomeSignals } from "../src/home/signals";
import { OwnerOverview } from "../src/home/OwnerOverview";
import { directionalIcon, useI18n } from "../src/i18n";
import { resolveReportingAdapter } from "../src/reporting/adapter";
import { promotionCapabilities } from "../src/promotions/capabilities";
import { reportingCapabilities } from "../src/reporting/capabilities";
import { useSession } from "../src/session/SessionProvider";
import { resolveSupplierAdapter } from "../src/suppliers/adapter";
import { tenantDisplayName } from "../src/tenant/presentation";
import {
  Body,
  Divider,
  Eyebrow,
  LoadingBlock,
  PrimaryButton,
  Screen,
  ScrollScreen,
  SectionHeading,
  TextButton,
  Title,
  webLiftRise,
  webRise,
} from "../src/ui/components";
import { useDismissibleHint } from "../src/ui/hints";
import { AppIcon, type AppIconName } from "../src/ui/Icon";
import { NoAccessScreen, SignedOutScreen } from "../src/ui/SignInScreen";
import { fonts, radius, shadows, spacing, typography } from "../src/ui/theme";
import { createThemedStyles } from "../src/ui/useTheme";
import type { MeContextResponse } from "@shifted/clothing-commerce-sdk";
import type { TenantMembership } from "../src/tenant/selection";

// Authentication and tenant bootstrap terminate in the capability-aware management dashboard.
export default function HomeScreen() {
  const { state } = useSession();
  const { t } = useI18n();

  switch (state.phase) {
    case "initializing":
      return (
        <Frame>
          <LoadingBlock label={t("home.starting")} />
        </Frame>
      );
    case "signed-out":
      return <SignedOutScreen />;
    case "bootstrapping":
      return (
        <Frame>
          <LoadingBlock label={t("home.loadingBusinesses")} />
        </Frame>
      );
    case "no-access":
      return <NoAccessScreen />;
    case "choosing":
      return <TenantSelectorScreen tenants={state.tenants} />;
    case "loading-context":
      return (
        <Frame>
          <LoadingBlock label={t("home.loadingContext")} />
        </Frame>
      );
    case "ready":
      return <ReadySetupGate tenantId={state.tenantId} context={state.context} />;
    case "error":
      return <ErrorScreen kind={state.error.kind} message={state.error.message} />;
  }
}

function Frame({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <Screen>
      <ThemedStatusBar />
      <Eyebrow>{t("home.authChannel")}</Eyebrow>
      {children}
    </Screen>
  );
}

function SignOutButton() {
  const { signOut } = useSession();
  const { t } = useI18n();
  return <TextButton label={t("common.signOut")} icon="logout" onPress={() => void signOut()} />;
}

function TenantSelectorScreen({ tenants }: { tenants: TenantMembership[] }) {
  const { selectTenant } = useSession();
  const { t } = useI18n();
  return (
    <Frame>
      <Title>{t("home.chooseTitle")}</Title>
      <Body>{t("home.chooseBody")}</Body>
      <Divider />
      {tenants.map((tenant) => (
        <PrimaryButton
          key={tenant.tenantId}
          testID={`tenant-${tenant.tenantId}`}
          label={tenantDisplayName(tenant.tenantName)}
          onPress={() => selectTenant(tenant.tenantId)}
        />
      ))}
      <Divider />
      <SignOutButton />
    </Frame>
  );
}

function ReadySetupGate({ tenantId, context }: { tenantId: string; context: MeContextResponse }) {
  const { getTenantClient } = useSession();
  return (
    <ShopSetupHomeGate client={getTenantClient(tenantId)} context={context}>
      <ReadyScreen tenantId={tenantId} context={context} />
    </ShopSetupHomeGate>
  );
}
function ReadyScreen({ tenantId, context }: { tenantId: string; context: MeContextResponse }) {
  const { dashboardStyles } = useStyles();
  const router = useRouter();
  const { getTenantClient } = useSession();
  const { t } = useI18n();
  const client = getTenantClient(tenantId);
  const reportAccess = reportingCapabilities(context);
  const reportingAdapter = reportAccess.canRead ? resolveReportingAdapter(client) : null;
  const supplierAdapter = context.access.suppliers?.canRead ? resolveSupplierAdapter(client) : null;
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => {
    invalidateHomeSignals(client);
    if (reportingAdapter) invalidateHomeSignals(reportingAdapter);
    setRefreshKey((value) => value + 1);
  };

  // The three things an owner most often starts from Home. Each appears only when the account can
  // actually do it (guidance only — the service still checks every action).
  const quickActions: QuickAction[] = [];
  if (context.access.inventory.write.canReceive && context.access.catalog.canRead) {
    quickActions.push({
      id: "receive",
      label: t("home.qaReceive"),
      detail: t("home.qaReceiveDetail"),
      icon: "package-variant-plus",
      onPress: () => router.push("/inventory/receive"),
    });
  }
  if (promotionCapabilities(context).canManage) {
    quickActions.push({
      id: "promotion",
      label: t("home.qaPromotion"),
      detail: t("home.qaPromotionDetail"),
      icon: "ticket-percent-outline",
      onPress: () => router.push("/promotions/new"),
    });
  }
  if (reportAccess.canRead) {
    quickActions.push({
      id: "reports",
      label: t("home.qaReports"),
      detail: t("home.qaReportsDetail"),
      icon: "chart-box-outline",
      onPress: () => router.push("/reports"),
    });
  }

  return (
    <ScrollScreen wide onRefresh={refresh} refreshing={false}>
      <ThemedStatusBar />
      <DashboardHero tenantName={tenantDisplayName(context.tenant.name)} />

      <SearchLauncher onPress={() => router.push("/search")} />

      <OnboardingCard />

      {/* 1. Today: four numbers and the jobs waiting on the owner. Every tile opens its list. */}
      <HomeToday
        client={client}
        context={context}
        adapter={reportingAdapter}
        refreshKey={refreshKey}
        onOpenSalesToday={() => router.push("/orders?view=today")}
        onOpenOrdersToShip={() => router.push("/orders?view=to-ship")}
        onOpenLowStock={() => router.push("/inventory?view=low")}
        onOpenCustomersOwing={() => router.push("/customers?view=owing")}
        onOpenCustomersOverdue={() => router.push("/customers?view=overdue")}
        onOpenReturnRequests={() => router.push("/storefront-returns")}
        onOpenSyncConflicts={() => router.push("/sync-conflicts")}
      />

      {/* 2. The 7-day picture */}
      {reportingAdapter ? (
        <OwnerOverview
          key={`overview-${refreshKey}`}
          adapter={reportingAdapter}
          onOpenReports={() => router.push("/reports")}
          // Needs attention is worked out over the last 7 days, so its rows open that same period.
          onOpenProductsReport={() => router.push("/reports/products?range=7-days&view=no-sales")}
          onOpenReturnsReport={() => router.push("/reports/returns?range=7-days")}
        />
      ) : null}

      {/* 3. Needs attention: the actual orders, items and balances behind the tiles */}
      <HomeOperationalFocus
        key={`focus-${refreshKey}`}
        client={client}
        canReadOrders={context.access.orders.canRead}
        canReadInventory={context.access.inventory.canRead}
        canReadCatalog={context.access.catalog.canRead}
        supplierAdapter={supplierAdapter}
        onOpenOrder={(orderId) => router.push(`/orders/${orderId}`)}
        onOpenOrders={() => router.push("/orders?view=to-ship")}
        onOpenInventory={() => router.push("/inventory?view=low")}
        onOpenSupplier={(supplierId) => router.push(`/suppliers/${supplierId}`)}
        onOpenSuppliers={() => router.push("/suppliers")}
        onOpenCustomer={(customerId) => router.push(`/customers/${customerId}`)}
        onOpenCustomers={() => router.push("/customers?view=owing")}
      />

      {/* 3. Quick actions. Everything else lives in the bottom tabs and the More screen. */}
      {quickActions.length > 0 ? (
        <>
          <SectionHeading title={t("home.quickActions")} />
          <View style={dashboardStyles.quickActions}>
            {quickActions.map((action, index) => (
              <QuickActionCard key={action.id} action={action} riseIndex={index + 1} />
            ))}
          </View>
        </>
      ) : null}
    </ScrollScreen>
  );
}

interface QuickAction {
  id: string;
  label: string;
  detail: string;
  icon: AppIconName;
  onPress: () => void;
}

function QuickActionCard({ action, riseIndex }: { action: QuickAction; riseIndex: number }) {
  const { dashboardStyles, colors } = useStyles();
  const { isRTL } = useI18n();
  return (
    <Pressable
      testID={`quick-${action.id}`}
      accessibilityRole="button"
      accessibilityHint={action.detail}
      onPress={action.onPress}
      {...webLiftRise(riseIndex)}
      style={({ pressed }) => [dashboardStyles.quickAction, pressed && dashboardStyles.pressed]}
    >
      <View style={dashboardStyles.quickActionIcon}>
        <AppIcon name={action.icon} size={22} color={colors.brand} />
      </View>
      <View style={dashboardStyles.quickActionCopy}>
        <Text numberOfLines={1} style={dashboardStyles.quickActionTitle}>
          {action.label}
        </Text>
      </View>
      <AppIcon name={directionalIcon("chevron-right", isRTL)} size={20} color={colors.inkSubtle} />
    </Pressable>
  );
}

/** Looks like a search box; opens the full search screen (orders, products, customers). */
function SearchLauncher({ onPress }: { onPress: () => void }) {
  const { dashboardStyles, colors } = useStyles();
  const { t } = useI18n();
  return (
    <Pressable
      testID="home-search"
      accessibilityRole="search"
      accessibilityLabel={t("search.open")}
      onPress={onPress}
      style={({ pressed }) => [dashboardStyles.searchLauncher, pressed && dashboardStyles.pressed]}
    >
      <AppIcon name="magnify" size={20} color={colors.inkSubtle} />
      <Text numberOfLines={1} style={dashboardStyles.searchLauncherText}>
        {t("search.open")}
      </Text>
    </Pressable>
  );
}

function DashboardHero({ tenantName }: { tenantName: string }) {
  const { dashboardStyles } = useStyles();
  const { t, isRTL } = useI18n();
  const initial = tenantName.trim().slice(0, 1).toUpperCase() || "•";

  return (
    <View style={dashboardStyles.heroStage} testID="home-hero">
      <View style={dashboardStyles.heroShadow}>
        <View style={dashboardStyles.hero}>
          <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={dashboardStyles.heroHalo}
          />
          <View
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={dashboardStyles.heroOrb}
          />
          <Text
            accessible={false}
            importantForAccessibility="no-hide-descendants"
            style={[dashboardStyles.heroWatermark, isRTL && dashboardStyles.heroWatermarkRTL]}
          >
            {initial}
          </Text>

          <View style={dashboardStyles.heroTopRow}>
            <View style={dashboardStyles.heroKicker}>
              <View style={dashboardStyles.heroKickerMark} />
              <Text style={dashboardStyles.heroEyebrow}>{t("home.workspace")}</Text>
            </View>
          </View>

          <View style={dashboardStyles.heroCopy}>
            <Text numberOfLines={2} style={dashboardStyles.heroTitle}>
              {tenantName}
            </Text>
            <Text numberOfLines={2} style={dashboardStyles.heroBody}>
              {t("home.ownerWorkspaceBody")}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

function OnboardingCard() {
  const { dashboardStyles, colors } = useStyles();
  const { t } = useI18n();
  const { visible, dismiss } = useDismissibleHint("home-welcome");
  if (!visible) return null;
  return (
    <View testID="home-onboarding" style={dashboardStyles.onboarding} {...webRise(1)}>
      <View style={dashboardStyles.onboardingIcon}>
        <AppIcon name="lightbulb-on-outline" size={22} color={colors.accent} />
      </View>
      <View style={dashboardStyles.onboardingCopy}>
        <Text style={dashboardStyles.onboardingEyebrow}>{t("home.onboardingEyebrow")}</Text>
        <Text style={dashboardStyles.onboardingTitle}>{t("home.onboardingTitle")}</Text>
        <Text style={dashboardStyles.onboardingBody}>{t("home.onboardingBody")}</Text>
        <TextButton
          testID="home-onboarding-dismiss"
          label={t("home.onboardingDismiss")}
          icon="check"
          onPress={dismiss}
        />
      </View>
    </View>
  );
}

function ErrorScreen({
  kind,
  message,
}: {
  kind: ReturnType<typeof classifyCommerceError>["kind"];
  message: string;
}) {
  const { reload, signOut } = useSession();
  const { t } = useI18n();
  const heading =
    kind === "auth"
      ? t("error.sessionProblem")
      : kind === "forbidden"
        ? t("error.accessDenied")
        : kind === "network"
          ? t("error.cannotReachApi")
          : t("error.somethingWrong");
  return (
    <Frame>
      <Title>{heading}</Title>
      <Body>{message}</Body>
      <Divider />
      {kind === "auth" ? null : <PrimaryButton label={t("common.tryAgain")} onPress={reload} />}
      <TextButton label={t("common.signOut")} onPress={() => void signOut()} />
    </Frame>
  );
}

const useStyles = createThemedStyles((colors) => {
  const dashboardStyles = StyleSheet.create({
    quickActions: { gap: spacing.sm },
    searchLauncher: {
      minHeight: 50,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceRaised,
    },
    searchLauncherText: {
      flex: 1,
      minWidth: 0,
      color: colors.inkSubtle,
      ...typography.body,
      fontWeight: "500",
    },
    quickAction: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
    },
    quickActionIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    quickActionCopy: { flex: 1, minWidth: 0, gap: 2 },
    quickActionTitle: { color: colors.ink, ...typography.cardTitle },
    heroStage: { position: "relative", paddingTop: 8 },
    heroShadow: {
      borderTopLeftRadius: 34,
      borderTopRightRadius: 10,
      borderBottomRightRadius: 34,
      borderBottomLeftRadius: 10,
      ...shadows.raised,
    },
    hero: {
      // Compact on purpose: the owner's numbers, not the banner, should own the first screen.
      minHeight: 124,
      position: "relative",
      overflow: "hidden",
      justifyContent: "space-between",
      borderTopLeftRadius: 34,
      borderTopRightRadius: 10,
      borderBottomRightRadius: 34,
      borderBottomLeftRadius: 10,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.sm,
      // Intentionally the always-dark brand surface so the hero stays a premium deep-forest showcase in
      // both light and dark themes (its white-on-brand content never inverts).
      backgroundColor: colors.brandFixed,
      borderWidth: 1,
      borderColor: colors.brandFixed,
    },
    heroHalo: {
      position: "absolute",
      width: 250,
      height: 250,
      top: -145,
      right: -70,
      borderRadius: 999,
      borderWidth: 42,
      borderColor: colors.onBrandVeil,
    },
    heroOrb: {
      position: "absolute",
      width: 88,
      height: 88,
      right: 56,
      bottom: -54,
      borderRadius: 999,
      backgroundColor: colors.accent,
      opacity: 0.75,
    },
    heroWatermark: {
      position: "absolute",
      right: 20,
      bottom: -30,
      color: colors.onBrandVeil,
      fontFamily: fonts.serif,
      fontSize: 152,
      lineHeight: 164,
      fontWeight: "700",
    },
    heroWatermarkRTL: { right: undefined, left: 20 },
    heroTopRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.lg,
    },
    heroKicker: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1 },
    heroKickerMark: {
      width: 22,
      height: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
    },
    heroCopy: { maxWidth: 560, gap: spacing.sm, zIndex: 1 },
    heroEyebrow: {
      color: colors.onBrandDim,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 1.35,
      textTransform: "uppercase",
    },
    heroTitle: {
      color: colors.white,
      ...typography.display,
      maxWidth: "78%",
    },
    heroBody: {
      maxWidth: 430,
      color: colors.onBrandDim,
      ...typography.label,
      fontWeight: "600",
    },
    onboarding: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: spacing.md,
      borderWidth: 1,
      borderColor: colors.accentBorder,
      borderRadius: radius.lg,
      padding: spacing.lg,
      backgroundColor: colors.accentSoft,
      ...shadows.card,
    },
    onboardingIcon: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.accentBorder,
    },
    onboardingCopy: { flex: 1, gap: spacing.xs },
    onboardingEyebrow: {
      color: colors.accent,
      ...typography.micro,
      fontWeight: "800",
      letterSpacing: 1.2,
      textTransform: "uppercase",
    },
    onboardingTitle: { color: colors.ink, ...typography.subtitle },
    onboardingBody: { color: colors.inkMuted, ...typography.label, fontWeight: "500" },
    pressed: { opacity: 0.78, transform: [{ scale: 0.99 }] },
  });
  return { colors, dashboardStyles };
});
