import type { OrderDetailResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useState } from "react";

import { classifyCommerceError } from "../commerce/errors";
import { useI18n } from "../i18n";
import { DetailCard, InfoRow, PrimaryButton, TextField } from "../ui/components";
import { useToast } from "../ui/Toast";
import { describeOrderWriteError } from "./write-errors";

/** Who carries the parcel and its tracking number (SDK 0.79). The customer sees both on their order page. */
export function OrderShipmentCard({
  data,
  client,
  canEdit,
  onUpdated,
}: {
  data: OrderDetailResponse;
  client: Pick<TenantCommerceClient, "setOrderShipment">;
  canEdit: boolean;
  onUpdated: (detail: OrderDetailResponse) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const saved = data.commerce?.shipment;
  const [courier, setCourier] = useState(saved?.courierName ?? "");
  const [tracking, setTracking] = useState(saved?.trackingNumber ?? "");
  const [busy, setBusy] = useState(false);
  const changed =
    courier.trim() !== (saved?.courierName ?? "") ||
    tracking.trim() !== (saved?.trackingNumber ?? "");

  if (!canEdit) {
    if (!saved?.courierName && !saved?.trackingNumber) return null;
    return (
      <DetailCard title={t("orderShip.title")} testID="order-shipment">
        {saved.courierName ? (
          <InfoRow label={t("orderShip.courier")} value={saved.courierName} />
        ) : null}
        {saved.trackingNumber ? (
          <InfoRow label={t("orderShip.tracking")} value={saved.trackingNumber} />
        ) : null}
      </DetailCard>
    );
  }

  const save = async () => {
    setBusy(true);
    try {
      onUpdated(
        await client.setOrderShipment({
          orderId: data.header.id,
          courierName: courier.trim() || null,
          trackingNumber: tracking.trim() || null,
        }),
      );
      toast.success(t("orderShip.saved"));
    } catch (error) {
      toast.error(describeOrderWriteError(classifyCommerceError(error)).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DetailCard title={t("orderShip.title")} testID="order-shipment">
      <TextField
        label={t("orderShip.courier")}
        value={courier}
        testID="order-shipment-courier"
        onChangeText={setCourier}
      />
      <TextField
        label={t("orderShip.tracking")}
        value={tracking}
        autoCapitalize="characters"
        testID="order-shipment-tracking"
        onChangeText={setTracking}
      />
      {changed ? (
        <PrimaryButton
          label={busy ? t("common.saving") : t("orderShip.save")}
          icon="content-save-outline"
          variant="secondary"
          testID="order-shipment-save"
          disabled={busy}
          onPress={() => void save()}
        />
      ) : null}
    </DetailCard>
  );
}
