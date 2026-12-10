import type {
  MeContextResponse,
  SubscriberListResponse,
  SubscriberSummary,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { errorHeading, isRetryable } from "../products/display";
import { useSession } from "../session/SessionProvider";
import { settingsCapabilities } from "../settings/capabilities";
import { classifyCommerceError } from "../commerce/errors";
import { useToast } from "../ui/Toast";
import {
  ConfirmDialog,
  LoadingBlock,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  SectionHeading,
  Surface,
  TextButton,
} from "../ui/components";
import { spacing, typography } from "../ui/theme";
import { useAsync } from "../ui/useAsync";
import { createThemedStyles } from "../ui/useTheme";
import { formatDateTime } from "../i18n/format-date";

export interface SubscribersScreenProps {
  tenantId: string;
  context: MeContextResponse;
  onBack: () => void;
}

/** One address per line, for pasting into an email tool. */
export function subscribersAsText(list: SubscriberListResponse): string {
  return list.subscribers.map((subscriber) => subscriber.email).join("\n");
}

/**
 * Website → Sign-ups (SDK 0.47): emails left in the website's "drop alerts" form, newest first.
 * Shown to staff who can read orders (customer contacts); settings managers can also remove an address
 * (SDK 0.68, e.g. when someone asks to be taken off). Sending emails happens in the brand's own email
 * tool — "Share list" hands the addresses to it.
 */
export function SubscribersScreen({ tenantId, context, onBack }: SubscribersScreenProps) {
  const { t } = useI18n();
  const { styles } = useStyles();
  const { getTenantClient } = useSession();
  const client = getTenantClient(tenantId);
  const canRead = context.access.orders.canRead;
  const load = useCallback(
    () =>
      canRead
        ? client.listSubscribers({ limit: 1000 })
        : Promise.resolve<SubscriberListResponse>({ subscribers: [], total: 0 }),
    [client, canRead],
  );
  const { state, reload, refresh, refreshing } = useAsync<SubscriberListResponse>(load);
  const [shareFailed, setShareFailed] = useState(false);
  const toast = useToast();
  const canRemove = settingsCapabilities(context).canManage;
  const [removing, setRemoving] = useState<SubscriberSummary | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove(subscriber: SubscriberSummary) {
    setBusy(true);
    try {
      await client.removeSubscriber(subscriber.id);
      toast.success(t("subs.removed", { email: subscriber.email }));
      reload();
    } catch (caught) {
      const classified = classifyCommerceError(caught);
      toast.error(classified.kind === "forbidden" ? t("subs.removeForbidden") : classified.message);
    } finally {
      setBusy(false);
    }
  }

  if (!canRead) {
    return (
      <ScrollScreen>
        <PageHeader eyebrow={t("subs.eyebrow")} title={t("subs.title")} onBack={onBack} />
        <Notice tone="warning" title={t("subs.accessTitle")} message={t("subs.accessBody")} />
      </ScrollScreen>
    );
  }

  async function share(list: SubscriberListResponse) {
    setShareFailed(false);
    try {
      await Share.share({ message: subscribersAsText(list), title: t("subs.title") });
    } catch {
      setShareFailed(true);
    }
  }

  return (
    <ScrollScreen onRefresh={refresh} refreshing={refreshing}>
      <PageHeader
        eyebrow={t("subs.eyebrow")}
        title={t("subs.title")}
        icon="email-newsletter"
        onBack={onBack}
      />
      {state.status === "loading" ? (
        <LoadingBlock variant="rows" label={t("subs.loading")} />
      ) : null}
      {state.status === "error" ? (
        <Notice
          tone="danger"
          title={errorHeading(state.error.kind)}
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <TextButton label={t("common.retry")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      ) : null}
      {state.status === "success" ? (
        <>
          <Surface style={styles.summary}>
            <Text style={styles.total} testID="subs-total">
              {state.data.total}
            </Text>
            <Text style={styles.totalLabel}>{t("subs.totalLabel")}</Text>
            {state.data.subscribers.length > 0 ? (
              <PrimaryButton
                variant="secondary"
                label={t("subs.share")}
                icon="share-variant-outline"
                testID="subs-share"
                onPress={() => void share(state.data)}
              />
            ) : null}
            {shareFailed ? <Notice tone="warning" message={t("subs.shareFailed")} /> : null}
          </Surface>
          {state.data.subscribers.length === 0 ? (
            <Notice message={t("subs.empty")} testID="subs-empty" />
          ) : (
            <>
              <SectionHeading
                title={t("subs.listTitle")}
                detail={
                  state.data.total > state.data.subscribers.length
                    ? t("subs.showing", { count: state.data.subscribers.length })
                    : undefined
                }
              />
              <Surface tone="muted" style={styles.list}>
                {state.data.subscribers.map((subscriber, index) => (
                  <View
                    key={subscriber.id}
                    style={[styles.row, index > 0 && styles.rowDivider]}
                    testID={`subs-row-${index}`}
                  >
                    <Text style={styles.email} selectable numberOfLines={1}>
                      {subscriber.email}
                    </Text>
                    <Text style={styles.meta}>{formatDateTime(subscriber.createdAt)}</Text>
                    {canRemove ? (
                      <TextButton
                        label={t("subs.remove")}
                        icon="delete-outline"
                        testID={`subs-remove-${index}`}
                        onPress={() => setRemoving(subscriber)}
                      />
                    ) : null}
                  </View>
                ))}
              </Surface>
              <ConfirmDialog
                visible={removing !== null}
                title={t("subs.removeTitle")}
                message={t("subs.removeMsg", { email: removing?.email ?? "" })}
                confirmLabel={t("subs.remove")}
                tone="danger"
                testID="subs-remove-confirm"
                onCancel={() => setRemoving(null)}
                onConfirm={() => {
                  const target = removing;
                  setRemoving(null);
                  if (target && !busy) void remove(target);
                }}
              />
            </>
          )}
        </>
      ) : null}
    </ScrollScreen>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    summary: { gap: spacing.sm, alignItems: "flex-start" },
    total: { color: colors.ink, ...typography.display },
    totalLabel: { color: colors.inkMuted, ...typography.body },
    list: { paddingVertical: spacing.xs, shadowOpacity: 0, elevation: 0 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    rowDivider: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    email: { flex: 1, color: colors.ink, ...typography.body },
    meta: { color: colors.inkMuted, ...typography.caption },
  });
  return { styles };
});
