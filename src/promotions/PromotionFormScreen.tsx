import type { MeContextResponse, PromotionDetail } from "@shifted/clothing-commerce-sdk";
import { useCallback } from "react";

import { useI18n } from "../i18n";
import { errorHeading, isRetryable } from "../products/display";
import { LoadingBlock, Notice, PageHeader, PrimaryButton, ScrollScreen } from "../ui/components";
import { useAsync } from "../ui/useAsync";
import type { IdempotencyKeyFactory } from "../inventory/idempotency";
import type { PromotionClient } from "./client";
import { PromotionForm, type PromotionFormMode } from "./PromotionForm";

export function PromotionFormScreen({
  mode,
  client,
  context,
  canManage,
  promotionId,
  onSaved,
  onBack,
  generateIdempotencyKey,
}: {
  mode: PromotionFormMode;
  client: PromotionClient;
  context: MeContextResponse;
  canManage: boolean;
  promotionId?: string;
  onSaved: (promotion: PromotionDetail) => void;
  onBack: () => void;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}) {
  if (mode === "create") {
    return (
      <PromotionForm
        mode="create"
        client={client}
        context={context}
        canManage={canManage}
        onSaved={onSaved}
        onBack={onBack}
        generateIdempotencyKey={generateIdempotencyKey}
      />
    );
  }

  return (
    <EditPromotionLoader
      client={client}
      context={context}
      canManage={canManage}
      promotionId={promotionId as string}
      onSaved={onSaved}
      onBack={onBack}
      generateIdempotencyKey={generateIdempotencyKey}
    />
  );
}

function EditPromotionLoader({
  client,
  context,
  canManage,
  promotionId,
  onSaved,
  onBack,
  generateIdempotencyKey,
}: {
  client: PromotionClient;
  context: MeContextResponse;
  canManage: boolean;
  promotionId: string;
  onSaved: (promotion: PromotionDetail) => void;
  onBack: () => void;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  const load = useCallback(() => client.getPromotion(promotionId), [client, promotionId]);
  const { state, reload } = useAsync<PromotionDetail>(load);

  if (!canManage) {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("promotions.title")}
          title={t("promoForm.readOnlyTitle")}
          icon="ticket-percent-outline"
          onBack={onBack}
        />
        <Notice message={t("promoForm.readOnlyBody")} />
      </ScrollScreen>
    );
  }
  if (state.status === "loading") {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("promotions.title")}
          title={t("promoForm.editTitle")}
          icon="pencil-outline"
          onBack={onBack}
        />
        <LoadingBlock variant="detail" label={t("promoDetail.loading")} />
      </ScrollScreen>
    );
  }
  if (state.status === "error") {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("promotions.title")}
          title={errorHeading(state.error.kind)}
          icon="alert-circle-outline"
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
    <PromotionForm
      mode="edit"
      client={client}
      context={context}
      canManage={canManage}
      initial={state.data}
      onSaved={onSaved}
      onBack={onBack}
      generateIdempotencyKey={generateIdempotencyKey}
    />
  );
}
