import type { MeContextResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { promotionCapabilities } from "../promotions/capabilities";
import { resolveSettingsAdapter } from "../settings/adapter";
import { settingsCapabilities } from "../settings/capabilities";
import type { CommerceSettings } from "../settings/model";
import { useSession } from "../session/SessionProvider";
import {
  Badge,
  InfoRow,
  LoadingBlock,
  Notice,
  PageHeader,
  PressableRow,
  PrimaryButton,
  ScrollScreen,
  SectionHeading,
  Surface,
  TextButton,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";
import { errorHeading, isRetryable } from "../products/display";

export interface StorefrontScreenProps {
  tenantId: string;
  context: MeContextResponse;
  /** Opens the canonical checkout/returns editor (Settings → Commerce). */
  onManageCheckout: () => void;
  onOpenProducts: () => void;
  onOpenPromotions: () => void;
  /** Home-page editor (hero + featured picks). */
  onOpenContent?: () => void;
  onOpenSiteText?: () => void;
  /** Sales on items (struck-through price + % badge on the website). */
  onOpenSales?: () => void;
  /** Delivery areas and fees charged at checkout. */
  onOpenDelivery?: () => void;
  /** Emails left in the website's drop-alert form. */
  onOpenSubscribers?: () => void;
  /** Return requests customers sent from the website's order tracking page. */
  onOpenReturnRequests?: () => void;
  onBack: () => void;
}

/**
 * Storefront control center. The website's live content is the home-page content (hero + featured
 * picks), the published catalog, item sales, the per-brand checkout settings, and the promotions/offers
 * applied at checkout. This hub surfaces the checkout configuration and routes into the
 * capability-authorized editors for each. Content editing is structured fields only — never a visual
 * page-layout editor. The API still authorizes every read and
 * write independently; capability flags here only guide navigation.
 */
export function StorefrontScreen({
  tenantId,
  context,
  onManageCheckout,
  onOpenProducts,
  onOpenPromotions,
  onOpenContent,
  onOpenSiteText,
  onOpenSales,
  onOpenDelivery,
  onOpenSubscribers,
  onOpenReturnRequests,
  onBack,
}: StorefrontScreenProps) {
  const { styles } = useStyles();
  const { t } = useI18n();
  const settings = settingsCapabilities(context);
  const promotions = promotionCapabilities(context);
  const canReadCatalog = context.access.catalog.canRead;

  return (
    <ScrollScreen>
      <PageHeader
        eyebrow={t("storefront.eyebrow")}
        title={t("storefront.title")}
        icon="storefront-outline"
        onBack={onBack}
      />

      <SectionHeading title={t("storefront.manageHeading")} />
      <View style={styles.cards}>
        {canReadCatalog && onOpenContent ? (
          <WebsiteCard
            testID="storefront-open-content"
            icon="home-edit-outline"
            title={t("storefront.contentTitle")}
            body={t("storefront.contentBody")}
            onPress={onOpenContent}
          />
        ) : null}
        {canReadCatalog && onOpenSiteText ? (
          <WebsiteCard
            testID="storefront-open-site-text"
            icon="format-text"
            title={t("storefront.siteTextTitle")}
            body={t("storefront.siteTextBody")}
            onPress={onOpenSiteText}
          />
        ) : null}
        {promotions.canRead && onOpenSales ? (
          <WebsiteCard
            testID="storefront-open-sales"
            icon="sale-outline"
            title={t("storefront.salesTitle")}
            body={t("storefront.salesBody")}
            onPress={onOpenSales}
          />
        ) : null}
        {canReadCatalog ? (
          <WebsiteCard
            testID="storefront-open-products"
            icon="tag-multiple-outline"
            title={t("storefront.catalogTitle")}
            body={t("storefront.catalogBody")}
            onPress={onOpenProducts}
          />
        ) : null}
        {promotions.canRead ? (
          <WebsiteCard
            testID="storefront-open-promotions"
            icon="ticket-percent-outline"
            title={t("storefront.promotionsTitle")}
            body={t("storefront.promotionsBody")}
            onPress={onOpenPromotions}
          />
        ) : null}
        {context.access.orders.canRead && onOpenReturnRequests ? (
          <WebsiteCard
            testID="storefront-open-return-requests"
            icon="keyboard-return"
            title={t("storefront.returnRequestsTitle")}
            body={t("storefront.returnRequestsBody")}
            onPress={onOpenReturnRequests}
          />
        ) : null}
        {context.access.orders.canRead && onOpenSubscribers ? (
          <WebsiteCard
            testID="storefront-open-subscribers"
            icon="email-newsletter"
            title={t("storefront.subscribersTitle")}
            body={t("storefront.subscribersBody")}
            onPress={onOpenSubscribers}
          />
        ) : null}
        {settings.canRead && onOpenDelivery ? (
          <WebsiteCard
            testID="storefront-open-delivery"
            icon="truck-delivery-outline"
            title={t("storefront.deliveryTitle")}
            body={t("storefront.deliveryBody")}
            onPress={onOpenDelivery}
          />
        ) : null}
        {settings.canRead ? (
          <WebsiteCard
            testID="storefront-open-returns"
            icon="backup-restore"
            title={t("storefront.returnsTitle")}
            body={t("storefront.returnsBody")}
            onPress={onManageCheckout}
          />
        ) : null}
      </View>

      <SectionHeading title={t("storefront.checkoutTitle")} />
      {settings.canRead ? (
        <CheckoutConfig
          tenantId={tenantId}
          canManage={settings.canManage}
          onManage={onManageCheckout}
        />
      ) : (
        <Notice tone="warning" message={t("storefront.checkoutNoAccess")} />
      )}
    </ScrollScreen>
  );
}

function CheckoutConfig({
  tenantId,
  canManage,
  onManage,
}: {
  tenantId: string;
  canManage: boolean;
  onManage: () => void;
}) {
  const { styles } = useStyles();
  const { getTenantClient } = useSession();
  const { t } = useI18n();
  // Location names come with the settings so "Ships from" reads "Main warehouse", never an id.
  const load = useCallback(async () => {
    const adapter = resolveSettingsAdapter(getTenantClient(tenantId));
    const [commerce, locations] = await Promise.all([
      adapter.getCommerce(),
      // Names are a nicety: a failed lookup never hides the checkout facts.
      Promise.resolve()
        .then(() => adapter.listInventoryLocationOptions())
        .catch(() => []),
    ]);
    return { commerce, locationNames: new Map(locations.map((item) => [item.id, item.label])) };
  }, [getTenantClient, tenantId]);
  const { state, reload } = useAsync<{
    commerce: CommerceSettings;
    locationNames: Map<string, string>;
  }>(load);

  if (state.status === "loading")
    return <LoadingBlock variant="detail" label={t("storefront.loading")} />;
  if (state.status === "error") {
    return (
      <Notice
        tone="danger"
        title={errorHeading(state.error.kind)}
        message={state.error.message}
        action={
          isRetryable(state.error.kind) ? (
            <TextButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
          ) : undefined
        }
      />
    );
  }

  const storefronts = state.data.commerce.storefronts;
  const locationNames = state.data.locationNames;
  return (
    <View style={styles.config}>
      {storefronts.length ? (
        storefronts.map((storefront) => (
          <Surface
            key={storefront.brandId}
            style={styles.brandCard}
            testID={`storefront-brand-${storefront.brandId}`}
          >
            <View style={styles.brandHead}>
              <Text style={styles.brandName}>{storefront.brandName}</Text>
              {storefront.isWebsiteBrand ? (
                <Badge label={t("storefront.websiteBrand")} tone="online" />
              ) : null}
              <Badge
                label={storefront.codEnabled ? t("set.enabled") : t("set.disabled")}
                tone={storefront.codEnabled ? "success" : "neutral"}
              />
            </View>
            <InfoRow label={t("set.currency")} value={storefront.currency} />
            <InfoRow
              label={t("set.fulfillmentInvLocation")}
              value={
                locationNames.get(storefront.fulfillmentInventoryLocationId) ??
                t("storefront.locationUnnamed")
              }
            />
            <InfoRow
              label={t("set.codShort")}
              value={storefront.codEnabled ? t("set.enabled") : t("set.disabled")}
            />
          </Surface>
        ))
      ) : (
        <Notice message={t("storefront.noCheckout")} />
      )}
      {canManage ? (
        <PrimaryButton
          label={t("storefront.manageCheckout")}
          icon="cog-outline"
          variant="secondary"
          testID="storefront-manage-checkout"
          onPress={onManage}
        />
      ) : null}
    </View>
  );
}

function WebsiteCard({
  testID,
  icon,
  title,
  body,
  onPress,
}: {
  testID: string;
  icon: AppIconName;
  title: string;
  body: string;
  onPress: () => void;
}) {
  const { styles, colors } = useStyles();
  return (
    <PressableRow testID={testID} onPress={onPress}>
      <View style={styles.cardRow}>
        <View style={styles.iconTile}>
          <AppIcon name={icon} size={24} color={colors.brand} />
        </View>
        <View style={styles.cardCopy}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardBody}>{body}</Text>
        </View>
      </View>
    </PressableRow>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    config: { gap: spacing.md },
    brandCard: { gap: 6 },
    brandHead: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    brandName: { flexShrink: 1, color: colors.ink, ...typography.cardTitle },
    cards: { gap: spacing.md },
    cardRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.md },
    iconTile: {
      width: 48,
      height: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    cardCopy: { flex: 1, gap: 3 },
    cardTitle: { color: colors.ink, ...typography.cardTitle, fontWeight: "800" },
    cardBody: { color: colors.inkMuted, ...typography.caption, fontWeight: "500" },
  });
  return { colors, styles };
});
