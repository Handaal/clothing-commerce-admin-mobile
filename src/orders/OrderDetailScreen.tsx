import type { OrderDetailResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { errorHeading, formatMoneyMinor, isRetryable } from "../products/display";
import { ReturnHistory } from "../returns/ReturnHistory";
import { hasReturnActivity, returnedQuantityByLine } from "../returns/summary";
import { useSession } from "../session/SessionProvider";
import {
  Badge,
  ChannelBadge,
  StatusBadge,
  Body,
  DetailCard,
  Disclosure,
  HeaderIconButton,
  InfoRow,
  LoadingBlock,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  ActionDock,
} from "../ui/components";
import { spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { contactActions } from "../ui/contact";
import { useAsync } from "../ui/useAsync";
import { formatOrderDate } from "./display";
import { OrderCustomerCard, OrderPaymentCard, OrderReservations } from "./OrderCommerce";
import { CustomerMessage } from "./CustomerMessage";
import { storeNameFor } from "./customer-message";
import { OrderOperations } from "./OrderOperations";
import { OrderShipmentCard } from "./OrderShipmentCard";
import { OrderReturnRequests } from "./OrderReturnRequests";
import {
  awaitingConfirmation,
  fulfillmentByLineNumber,
  fulfillmentQuantityLabel,
  fulfillmentStatusLabel,
} from "./fulfillment";
import { formatDateTime } from "../i18n/format-date";

export interface OrderDetailScreenProps {
  tenantId: string;
  orderId: string;
  onBack: () => void;
  onOpenReturn?: (returnId: string) => void;
  /** When provided, offers starting a new return against this order. */
  onCreateReturn?: (orderId: string) => void;
}

/**
 * Detail for one commercial order snapshot. Online orders also offer staff fulfil / cancel when
 * `/me/context` advertises the grant (the API authorizes every request independently).
 */
export function OrderDetailScreen({
  tenantId,
  orderId,
  onBack,
  onOpenReturn,
  onCreateReturn,
}: OrderDetailScreenProps) {
  const { getTenantClient, state: session } = useSession();
  const client = getTenantClient(tenantId);
  const { t } = useI18n();
  const load = useCallback(() => client.getOrder(orderId), [client, orderId]);
  const { state, reload } = useAsync<OrderDetailResponse>(load);
  // The detail returned by a fulfil / cancel, shown until the next explicit reload.
  const [updated, setUpdated] = useState<OrderDetailResponse | null>(null);
  const refresh = useCallback(() => {
    setUpdated(null);
    reload();
  }, [reload]);
  const orders = session.phase === "ready" ? session.context.access.orders : null;

  if (state.status === "loading") {
    return (
      <ScrollScreen>
        <PageHeader eyebrow={t("orders.title")} title={t("orderDetail.singular")} onBack={onBack} />
        <LoadingBlock variant="detail" label={t("orderDetail.loading")} />
      </ScrollScreen>
    );
  }

  if (state.status === "error") {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("orders.title")}
          title={errorHeading(state.error.kind)}
          onBack={onBack}
        />
        <Notice
          tone="danger"
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <PrimaryButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      </ScrollScreen>
    );
  }

  return (
    <OrderDetail
      data={updated ?? state.data}
      client={client}
      canConfirm={Boolean(orders?.canRead && orders.canConfirm)}
      canFulfill={Boolean(orders?.canRead && orders.canFulfill)}
      canCancel={Boolean(orders?.canRead && orders.canCancel)}
      canCollect={Boolean(orders?.canRead && (orders.canCollect ?? orders.canFulfill))}
      onUpdated={setUpdated}
      storeName={storeNameFor(
        session.phase === "ready" ? session.context : null,
        (updated ?? state.data).header.brandId,
      )}
      canDecideReturns={Boolean(orders?.canRead)}
      onBack={onBack}
      onRefresh={refresh}
      onOpenReturn={onOpenReturn}
      onCreateReturn={onCreateReturn}
    />
  );
}

function OrderDetail({
  data,
  client,
  canConfirm,
  canFulfill,
  canCancel,
  canCollect,
  onUpdated,
  storeName,
  canDecideReturns,
  onBack,
  onRefresh,
  onOpenReturn,
  onCreateReturn,
}: {
  data: OrderDetailResponse;
  client: Pick<
    TenantCommerceClient,
    | "listReturns"
    | "confirmOrder"
    | "fulfillOrder"
    | "cancelOrder"
    | "collectOrderPayment"
    | "refuseDelivery"
    | "setOrderShipment"
    | "listReturnRequests"
    | "updateReturnRequestStatus"
  >;
  storeName: string;
  canDecideReturns: boolean;
  canConfirm: boolean;
  canFulfill: boolean;
  canCancel: boolean;
  canCollect: boolean;
  onUpdated: (detail: OrderDetailResponse) => void;
  onBack: () => void;
  onRefresh: () => void;
  onOpenReturn?: (returnId: string) => void;
  onCreateReturn?: (orderId: string) => void;
}) {
  const { detailStyles } = useStyles();
  const { t } = useI18n();
  const { header, lines, cancellation, fulfillmentProgress } = data;
  const fulfillmentByLine = useMemo(
    () => fulfillmentByLineNumber(fulfillmentProgress),
    [fulfillmentProgress],
  );
  const returnedByLine = useMemo(() => returnedQuantityByLine(data.returns), [data.returns]);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  const hasDeliveryFee =
    data.commerce?.deliveryFeeMinor !== undefined &&
    (data.commerce.deliveryFeeMinor > 0 || Boolean(data.commerce.delivery?.zoneCode));
  const showCommerce = header.channel === "online" || Boolean(data.commerce);
  // The customer stays one tap away while scrolling a long order: Call / WhatsApp pinned at the bottom.
  const contact = contactActions(
    data.commerce?.customer?.phone ?? data.commerce?.delivery?.phone,
    t,
  );

  return (
    <ScrollScreen
      persistentAction={
        contact.length > 0 ? (
          <ActionDock
            actions={contact.map((action, index) => ({
              label: action.label,
              icon: action.icon,
              onPress: action.onPress,
              testID: `order-dock-${action.key}`,
              emphasis: index === 0 ? "secondary" : "primary",
            }))}
          />
        ) : undefined
      }
    >
      <PageHeader
        eyebrow={t("orders.title")}
        title={header.orderNumber}
        action={
          <HeaderIconButton
            label={t("orderDetail.refresh")}
            icon="refresh"
            variant="secondary"
            testID="order-refresh"
            onPress={onRefresh}
          />
        }
        onBack={onBack}
      />

      {/* 1. The one-glance summary: status, total, when, how far along. */}
      <DetailCard testID="order-summary">
        <View style={detailStyles.summaryTop}>
          {header.deliveryRefused ? (
            <Badge label={t("orderDetail.refused")} tone="warning" testID="order-detail-status" />
          ) : (
            <StatusBadge status={header.status} testID="order-detail-status" />
          )}
          <ChannelBadge channel={header.channel} testID="order-detail-channel" />
        </View>
        <Text style={detailStyles.total}>
          {formatMoneyMinor(header.totalMinor, header.currency)}
        </Text>
        <Text style={detailStyles.meta}>
          {formatOrderDate(header.placedAt)} · {t("orderDetail.itemsCount", { count: itemCount })}
        </Text>
        <View style={detailStyles.summaryRows}>
          <View style={detailStyles.inlineRow}>
            <Text style={detailStyles.inlineLabel}>{t("orderDetail.fulfillment")}</Text>
            <Badge
              label={
                awaitingConfirmation(header, fulfillmentProgress.status)
                  ? t("status.to_confirm")
                  : fulfillmentStatusLabel(fulfillmentProgress.status)
              }
              testID="order-fulfillment-status"
            />
          </View>
          {header.channel === "online" && header.confirmedAt ? (
            <InfoRow
              label={t("orderDetail.confirmed")}
              value={formatDateTime(header.confirmedAt)}
              testID="order-confirmed-at"
            />
          ) : null}
          {(data.commerce?.discountTotalMinor ?? 0) > 0 ? (
            <>
              <InfoRow
                label={t("orderDetail.beforeOffers")}
                value={formatMoneyMinor(data.commerce?.grossSubtotalMinor ?? 0, header.currency)}
              />
              <InfoRow
                label={t("orderDetail.offerSaving")}
                value={`− ${formatMoneyMinor(data.commerce?.discountTotalMinor ?? 0, header.currency)}`}
                testID="order-offer-saving"
              />
            </>
          ) : null}
          {hasDeliveryFee && data.commerce ? (
            <InfoRow
              label={t("orderDetail.deliveryFee", {
                area: data.commerce.delivery?.region ?? data.commerce.delivery?.zoneCode ?? "",
              })}
              value={
                data.commerce.deliveryFeeMinor === 0
                  ? t("orderDetail.deliveryFree")
                  : formatMoneyMinor(data.commerce.deliveryFeeMinor ?? 0, header.currency)
              }
              testID="order-detail-delivery-fee"
            />
          ) : null}
        </View>
      </DetailCard>

      {/* 2. What can be done now. */}
      {header.channel === "online" ? (
        <OrderOperations
          key={`${header.id}-${header.status}-${header.confirmedAt ?? ""}-${fulfillmentProgress.status}-${data.commerce?.payment?.status ?? ""}`}
          data={data}
          client={client}
          canConfirm={canConfirm}
          canFulfill={canFulfill}
          canCancel={canCancel}
          canCollect={canCollect}
          onUpdated={onUpdated}
          onReload={onRefresh}
        />
      ) : null}

      {header.channel === "online" &&
      (fulfillmentProgress.status !== "unfulfilled" ||
        (header.status === "placed" &&
          !awaitingConfirmation(header, fulfillmentProgress.status))) ? (
        <OrderShipmentCard
          key={`${data.commerce?.shipment?.courierName ?? ""}|${data.commerce?.shipment?.trackingNumber ?? ""}`}
          data={data}
          client={client}
          canEdit={canFulfill && header.status === "placed"}
          onUpdated={onUpdated}
        />
      ) : null}

      {header.channel === "online" && header.status === "placed" ? (
        <CustomerMessage detail={data} storeName={storeName} />
      ) : null}

      {cancellation ? (
        <DetailCard
          title={t(header.deliveryRefused ? "orderDetail.refused" : "orderDetail.cancellation")}
          testID="order-cancellation"
        >
          <View>
            <InfoRow
              label={t("orderDetail.cancelled")}
              value={formatDateTime(cancellation.cancelledAt)}
            />
            {cancellation.reason ? (
              <InfoRow label={t("orderDetail.reason")} value={cancellation.reason} />
            ) : null}
          </View>
        </DetailCard>
      ) : null}

      {/* 3. What was bought — one compact row per line. */}
      <DetailCard title={t("orderDetail.itemsTitle", { count: lines.length })}>
        {lines.length === 0 ? (
          <Body>{t("orderDetail.noLinesMsg")}</Body>
        ) : (
          lines.map((line, index) => {
            const fulfillment = fulfillmentByLine.get(line.lineNumber);
            const returned = returnedByLine.get(line.lineNumber) ?? 0;
            const partlyFulfilled =
              fulfillment !== undefined &&
              fulfillmentProgress.status !== "unfulfilled" &&
              fulfillment.orderedQuantity > 0;
            return (
              <View
                key={line.lineNumber}
                testID={`order-line-${line.lineNumber}`}
                style={[detailStyles.line, index > 0 && detailStyles.lineDivided]}
              >
                <View style={detailStyles.lineMain}>
                  <Text numberOfLines={2} style={detailStyles.lineName}>
                    {line.productName}
                  </Text>
                  <Text style={detailStyles.lineTotal}>
                    {formatMoneyMinor(line.lineTotalMinor, header.currency)}
                  </Text>
                </View>
                {line.optionSummary || line.variantName ? (
                  <Text
                    testID={`order-line-variant-${line.lineNumber}`}
                    style={detailStyles.lineMetaText}
                  >
                    {line.optionSummary ?? line.variantName}
                  </Text>
                ) : null}
                <View style={detailStyles.lineMeta}>
                  <Text style={detailStyles.lineMetaText}>{line.sku}</Text>
                  <Text style={detailStyles.lineMetaText}>·</Text>
                  <Text style={detailStyles.lineMetaText}>{`× ${line.quantity}`}</Text>
                  <Text style={detailStyles.lineMetaText}>·</Text>
                  <Text style={detailStyles.lineMetaText}>
                    {formatMoneyMinor(line.unitPriceMinor, header.currency)}
                  </Text>
                </View>
                {partlyFulfilled || returned > 0 ? (
                  <View style={detailStyles.lineMeta}>
                    {partlyFulfilled && fulfillment ? (
                      <Text style={detailStyles.lineStatusText}>
                        {fulfillmentQuantityLabel(
                          fulfillment.fulfilledQuantity,
                          fulfillment.orderedQuantity,
                        )}
                      </Text>
                    ) : null}
                    {returned > 0 ? (
                      <>
                        <Text style={detailStyles.lineStatusText}>{t("orderDetail.returned")}</Text>
                        <Text style={detailStyles.lineStatusText}>{String(returned)}</Text>
                      </>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </DetailCard>

      {/* 4. Who, where, how paid. */}
      {showCommerce ? <OrderCustomerCard data={data} /> : null}
      {showCommerce ? <OrderPaymentCard data={data} /> : null}

      {hasReturnActivity(data.returns) && data.returns ? (
        <DetailCard title={t("orderDetail.returnsRefunds")} testID="order-refunds">
          <View>
            <InfoRow
              label={t("orderDetail.pendingRefunds")}
              value={formatMoneyMinor(data.returns.pendingRefundMinor, header.currency)}
            />
            <InfoRow
              label={t("orderDetail.refunded")}
              value={formatMoneyMinor(data.returns.refundedMinor, header.currency)}
            />
          </View>
        </DetailCard>
      ) : null}

      {header.channel === "online" ? (
        <OrderReturnRequests orderId={header.id} client={client} canDecide={canDecideReturns} />
      ) : null}

      <ReturnHistory client={client} orderId={header.id} onOpenReturn={onOpenReturn} />

      {onCreateReturn ? (
        <PrimaryButton
          label={t("orderDetail.newReturn")}
          icon="keyboard-return"
          variant="secondary"
          testID="order-new-return"
          onPress={() => onCreateReturn(header.id)}
        />
      ) : null}

      {/* 5. Operational detail, one tap away. */}
      {showCommerce ? (
        <Disclosure label={t("common.moreDetails")} testID="order-more-details">
          <OrderReservations data={data} />
        </Disclosure>
      ) : null}
    </ScrollScreen>
  );
}

const useStyles = createThemedStyles((colors) => {
  const detailStyles = StyleSheet.create({
    summaryTop: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    total: { color: colors.ink, ...typography.display, marginTop: spacing.sm },
    meta: { color: colors.inkMuted, ...typography.caption },
    summaryRows: { marginTop: spacing.sm },
    inlineRow: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.borderSoft,
    },
    inlineLabel: {
      flexShrink: 1,
      color: colors.inkMuted,
      ...typography.bodySmall,
      fontWeight: "600",
    },
    line: { gap: 2, paddingVertical: spacing.sm },
    lineDivided: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
    lineMain: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    lineName: {
      flex: 1,
      minWidth: 0,
      color: colors.ink,
      ...typography.bodySmall,
      fontWeight: "700",
    },
    lineTotal: { color: colors.ink, ...typography.bodySmall, fontWeight: "800" },
    lineMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
    lineMetaText: { color: colors.inkMuted, ...typography.caption },
    lineStatusText: { color: colors.accent, ...typography.caption, fontWeight: "700" },
  });
  return { colors, detailStyles };
});
