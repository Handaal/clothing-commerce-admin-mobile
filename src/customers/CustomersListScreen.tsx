import type {
  CustomerDue,
  CustomerSummary,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { Text, View } from "react-native";

import { useI18n } from "../i18n";
import { errorHeading, formatMoneyMinor, isRetryable } from "../products/display";
import { useSession } from "../session/SessionProvider";
import {
  Badge,
  EmptyState,
  FilterChips,
  Notice,
  PageHeader,
  PressableRow,
  PrimaryButton,
  ScrollScreen,
  SearchField,
  SectionHeading,
  SkeletonRows,
  SummaryStrip,
  Surface,
} from "../ui/components";
import { typography } from "../ui/theme";
import { useTheme } from "../ui/useTheme";
import { useAsync, type AsyncState } from "../ui/useAsync";
import { loadAllCustomers } from "./load";
import { formatDate } from "../i18n/format-date";
import { contactActions } from "../ui/contact";
import { SwipeRow } from "../ui/SwipeRow";

export interface CustomersListScreenProps {
  tenantId: string;
  onOpenCustomer: (customerId: string) => void;
  onBack: () => void;
  /** "owing" / "overdue" open the balances behind the Home "Owed to you" tile. Defaults to everyone. */
  initialView?: CustomerView;
}

/**
 * "owing": customers with an unpaid balance, overdue first then the biggest — the Home "Owed to you"
 * tile. "overdue": only those whose promised pay-by date has passed.
 */
export type CustomerView = "all" | "owing" | "overdue";

export function customerViewFromParam(value: string | string[] | undefined): CustomerView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "owing" || raw === "overdue" ? raw : "all";
}

/**
 * Read-only customer directory. Lists customers with their order count and lifetime spend, with a
 * server-backed search (phone/name/email). There is no customer mutation surface — the Commerce API
 * exposes no create/update for customers, and this screen invents none.
 */
export function CustomersListScreen({
  tenantId,
  onOpenCustomer,
  onBack,
  initialView = "all",
}: CustomersListScreenProps) {
  const { getTenantClient } = useSession();
  const client = getTenantClient(tenantId);
  const { t } = useI18n();
  const [view, setView] = useState<CustomerView>(initialView);
  // Pull-to-refresh on the directory remounts it (it owns its own search + read).
  const [directoryKey, setDirectoryKey] = useState(0);
  const loadDues = useCallback(async () => (await client.listCustomerDues()).items, [client]);
  const dues = useAsync<CustomerDue[]>(loadDues, { live: true });
  const owing = useMemo(
    () =>
      dues.state.status === "success"
        ? dues.state.data
            .filter((due) => due.outstandingMinor > 0)
            .sort(
              (left, right) =>
                Number(right.isOverdue) - Number(left.isOverdue) ||
                right.outstandingMinor - left.outstandingMinor,
            )
        : [],
    [dues.state],
  );
  const overdueCount = owing.filter((due) => due.isOverdue).length;

  return (
    <ScrollScreen
      onRefresh={view === "all" ? () => setDirectoryKey((key) => key + 1) : dues.refresh}
      refreshing={view === "all" ? false : dues.refreshing}
    >
      <PageHeader
        eyebrow={t("customers.eyebrow")}
        title={t("customers.title")}
        icon="account-group-outline"
        onBack={onBack}
      />
      <FilterChips<CustomerView>
        testIDPrefix="customers-view"
        selected={view}
        onSelect={setView}
        options={[
          { value: "all", label: t("customers.viewAll"), icon: "account-group-outline" },
          {
            value: "owing",
            label: t("customers.viewOwing"),
            icon: "hand-coin-outline",
            ...(dues.state.status === "success" ? { count: owing.length } : {}),
          },
          {
            value: "overdue",
            label: t("customers.viewOverdue"),
            icon: "cash-clock",
            ...(dues.state.status === "success" ? { count: overdueCount } : {}),
          },
        ]}
      />
      {view === "all" ? (
        <CustomerDirectory key={directoryKey} client={client} onOpenCustomer={onOpenCustomer} />
      ) : (
        <CustomerBalances
          state={dues.state}
          reload={dues.reload}
          rows={view === "overdue" ? owing.filter((due) => due.isOverdue) : owing}
          overdueOnly={view === "overdue"}
          onOpenCustomer={onOpenCustomer}
          onShowOwing={() => setView("owing")}
        />
      )}
    </ScrollScreen>
  );
}

/** Everyone who owes, with the same total the Home "Owed to you" tile shows. */
function CustomerBalances({
  state,
  reload,
  rows,
  overdueOnly,
  onOpenCustomer,
  onShowOwing,
}: {
  state: AsyncState<CustomerDue[]>;
  reload: () => void;
  rows: CustomerDue[];
  overdueOnly: boolean;
  onOpenCustomer: (customerId: string) => void;
  onShowOwing: () => void;
}) {
  const { t } = useI18n();
  if (state.status === "loading") return <SkeletonRows testID="customer-dues-loading" />;
  if (state.status === "error") {
    return (
      <Notice
        tone="danger"
        title={errorHeading(state.error.kind)}
        message={state.error.message}
        action={
          isRetryable(state.error.kind) ? (
            <PrimaryButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
          ) : undefined
        }
      />
    );
  }
  if (rows.length === 0) {
    return (
      <View testID="customer-dues-empty">
        <EmptyState
          icon="check-circle-outline"
          title={overdueOnly ? t("customers.noOverdueTitle") : t("customers.noOwingTitle")}
          message={overdueOnly ? t("customers.noOverdueBody") : t("customers.noOwingBody")}
          action={
            overdueOnly ? (
              <PrimaryButton
                label={t("customers.viewOwing")}
                icon="hand-coin-outline"
                variant="secondary"
                onPress={onShowOwing}
              />
            ) : undefined
          }
        />
      </View>
    );
  }
  const currency = rows.find((due) => due.currency)?.currency ?? "EGP";
  const totalMinor = rows.reduce((sum, due) => sum + due.outstandingMinor, 0);
  return (
    <>
      <SummaryStrip
        testID="customer-dues-summary"
        items={[
          {
            label: overdueOnly ? t("customers.overdueTotal") : t("customers.owedTotal"),
            value: formatMoneyMinor(totalMinor, currency),
            icon: "hand-coin-outline",
            tone: "accent",
          },
          {
            label: t("customers.owingCustomers"),
            value: String(rows.length),
            icon: "account-group-outline",
          },
        ]}
      />
      <View style={{ gap: 12 }}>
        {rows.map((due) => (
          <CustomerDueRow
            key={due.customerId}
            due={due}
            onOpen={() => onOpenCustomer(due.customerId)}
          />
        ))}
      </View>
    </>
  );
}

function CustomerDueRow({ due, onOpen }: { due: CustomerDue; onOpen: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const detail = [
    due.phone,
    due.isOverdue
      ? t("customers.overdueSince", { date: due.nextDueDate ? formatDate(due.nextDueDate) : "" })
      : due.nextDueDate
        ? t("home.customerPayBy", { date: formatDate(due.nextDueDate) })
        : t("customers.noPayByDate"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <SwipeRow
      testID={`customer-due-swipe-${due.customerId}`}
      actions={contactActions(due.phone, t)}
    >
      <PressableRow testID={`customer-due-row-${due.customerId}`} onPress={onOpen}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: colors.ink,
              ...typography.cardTitle,
              fontWeight: "800",
            }}
          >
            {due.customerName}
          </Text>
          <Badge
            label={formatMoneyMinor(due.outstandingMinor, due.currency ?? "EGP")}
            tone={due.isOverdue ? "danger" : "warning"}
            testID={`customer-due-amount-${due.customerId}`}
          />
        </View>
        <Text
          numberOfLines={1}
          style={{
            color: due.isOverdue ? colors.danger : colors.inkMuted,
            ...typography.caption,
          }}
        >
          {detail}
        </Text>
      </PressableRow>
    </SwipeRow>
  );
}

/** The full, server-searchable customer directory. */
function CustomerDirectory({
  client,
  onOpenCustomer,
}: {
  client: Pick<TenantCommerceClient, "listCustomers">;
  onOpenCustomer: (customerId: string) => void;
}) {
  const { t } = useI18n();
  const [term, setTerm] = useState("");
  const [query, setQuery] = useState("");
  const load = useCallback(() => loadAllCustomers(client, query), [client, query]);
  const { state, reload } = useAsync<CustomerSummary[]>(load, { live: true });

  return (
    <>
      <Surface>
        <SearchField
          value={term}
          onChangeText={setTerm}
          placeholder={t("customers.searchPlaceholder")}
          testID="customer-search-term"
        />
        <PrimaryButton
          label={t("customers.searchCta")}
          icon="magnify"
          testID="customer-search-submit"
          onPress={() => setQuery(term)}
        />
      </Surface>

      {state.status === "loading" ? <SkeletonRows testID="customers-loading" /> : null}
      {state.status === "error" ? (
        <Notice
          tone="danger"
          title={errorHeading(state.error.kind)}
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <PrimaryButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      ) : null}
      {state.status === "success" && state.data.length === 0 ? (
        <View testID="customer-empty">
          <EmptyState
            icon="account-search-outline"
            title={query ? t("customers.emptyFilteredTitle") : t("customers.emptyTitle")}
            message={query ? t("customers.emptyFilteredBody") : t("customers.emptyBody")}
          />
        </View>
      ) : null}
      {state.status === "success" && state.data.length > 0 ? (
        <>
          <SummaryStrip
            testID="customers-summary"
            items={[
              {
                label: t("customers.loadedMetric"),
                value: String(state.data.length),
                icon: "account-group-outline",
              },
            ]}
          />
          <SectionHeading
            title={t("customers.directory")}
            detail={t("common.shown", { count: state.data.length })}
          />
          <View style={{ gap: 12 }}>
            {state.data.map((customer) => (
              <CustomerRow
                key={customer.id}
                customer={customer}
                onOpen={() => onOpenCustomer(customer.id)}
              />
            ))}
          </View>
        </>
      ) : null}
    </>
  );
}

function CustomerRow({ customer, onOpen }: { customer: CustomerSummary; onOpen: () => void }) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const summary = [
    customer.phone,
    customer.currency && customer.totalSpentMinor > 0
      ? t("customers.spentShort", {
          amount: formatMoneyMinor(customer.totalSpentMinor, customer.currency),
        })
      : null,
    customer.lastOrderAt ? formatDate(customer.lastOrderAt) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <SwipeRow testID={`customer-swipe-${customer.id}`} actions={contactActions(customer.phone, t)}>
      <PressableRow testID={`customer-row-${customer.id}`} onPress={onOpen}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              minWidth: 0,
              color: colors.ink,
              ...typography.cardTitle,
              fontWeight: "800",
            }}
          >
            {customer.name}
          </Text>
          {customer.outstandingMinor > 0 ? (
            <Badge
              label={t("customers.owesBadge", {
                amount: formatMoneyMinor(customer.outstandingMinor, customer.currency ?? "EGP"),
              })}
              tone="warning"
              testID={`customer-owes-${customer.id}`}
            />
          ) : (
            <Badge label={t("customers.orderCount", { count: customer.orderCount })} tone="brand" />
          )}
        </View>
        <Text
          numberOfLines={1}
          testID={`customer-summary-${customer.id}`}
          style={{ color: colors.inkMuted, ...typography.caption }}
        >
          {summary}
        </Text>
      </PressableRow>
    </SwipeRow>
  );
}
