import type {
  ExpenseCategory,
  ExpenseListResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useRef, useState } from "react";
import { View } from "react-native";

import { classifyCommerceError } from "../commerce/errors";
import { parseMoneyInput } from "../attendance/model";
import { useI18n } from "../i18n";
import { formatDate } from "../i18n/format-date";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import { formatMoneyMinor } from "../products/display";
import {
  Body,
  ConfirmButton,
  NumberField,
  PrimaryButton,
  SelectField,
  Surface,
  TextField,
} from "../ui/components";
import { DateField } from "../ui/DatePicker";
import { todayIsoDay } from "../ui/date-picker-model";
import { KpiGrid, KpiTile } from "../ui/insight";
import { useToast } from "../ui/Toast";
import { useAsync } from "../ui/useAsync";
import type { ReportingAdapter } from "./adapter";
import type { ReportDateRange } from "./model";
import {
  DateRangeControls,
  ReportAsyncState,
  ReportingUnavailable,
  ReportPageFrame,
  ReportRow,
} from "./ReportingCommon";

const CATEGORIES: readonly ExpenseCategory[] = [
  "rent",
  "utilities",
  "supplies",
  "marketing",
  "delivery",
  "maintenance",
  "other",
];

type ExpensesClient = Pick<TenantCommerceClient, "recordExpense" | "removeExpense">;

/**
 * Running costs of the shop (SDK 0.79): rent, electricity, bags… They separate "profit on the goods" from
 * what the owner really keeps, so the Reports overview subtracts them.
 */
export function ExpensesScreen({
  adapter,
  client,
  canRead,
  currency,
  onBack,
  generateKey = secureIdempotencyKey,
}: {
  adapter: ReportingAdapter | null;
  client: ExpensesClient;
  canRead: boolean;
  currency: string;
  onBack: () => void;
  generateKey?: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  if (!canRead || !adapter) {
    return <ReportingUnavailable title={t("expenses.title")} canRead={canRead} onBack={onBack} />;
  }
  return (
    <ExpensesContent
      adapter={adapter}
      client={client}
      currency={currency}
      onBack={onBack}
      generateKey={generateKey}
    />
  );
}

function ExpensesContent({
  adapter,
  client,
  currency,
  onBack,
  generateKey,
}: {
  adapter: ReportingAdapter;
  client: ExpensesClient;
  currency: string;
  onBack: () => void;
  generateKey: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [range, setRange] = useState<ReportDateRange>({ preset: "30-days" });
  const load = useCallback(() => adapter.getExpenses({ range }), [adapter, range]);
  const { state, reload } = useAsync<ExpenseListResponse>(load, { live: true });
  const [category, setCategory] = useState<ExpenseCategory>("rent");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(todayIsoDay());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The phone makes the id, so pressing Add again after a lost answer never records it twice.
  const draft = useRef<{ content: string; id: string } | null>(null);
  const money = (minor: number) => formatMoneyMinor(minor, currency);

  async function add() {
    const parsed = parseMoneyInput(amount);
    if (!parsed.ok || parsed.amountMinor <= 0) return setError(t("expenses.errAmount"));
    setError(null);
    const body = {
      category,
      amountMinor: parsed.amountMinor,
      spentOn,
      note: note.trim() || null,
    };
    const content = JSON.stringify(body);
    if (draft.current?.content !== content) draft.current = { content, id: generateKey() };
    setBusy(true);
    try {
      await client.recordExpense({ expenseId: draft.current.id, ...body });
      draft.current = null;
      setAmount("");
      setNote("");
      toast.success(t("expenses.added"));
      reload();
    } catch (caught) {
      toast.error(classifyCommerceError(caught).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await client.removeExpense(id);
      toast.success(t("expenses.removed"));
      reload();
    } catch (caught) {
      toast.error(classifyCommerceError(caught).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ReportPageFrame title={t("expenses.title")} onBack={onBack}>
      <Surface testID="expense-form">
        <SelectField
          label={t("expenses.category")}
          options={CATEGORIES.map((value) => ({ value, label: t(`expenses.cat.${value}`) }))}
          selected={category}
          onSelect={(value) => setCategory(value as ExpenseCategory)}
          testIDPrefix="expense-category"
        />
        <NumberField
          label={t("expenses.amount", { currency })}
          value={amount}
          onChangeText={setAmount}
          testID="expense-amount"
          error={error}
          required
        />
        <DateField
          label={t("expenses.day")}
          value={spentOn}
          max={todayIsoDay()}
          onChange={setSpentOn}
          testID="expense-day"
        />
        <TextField
          label={t("invOps.noteOptional")}
          value={note}
          onChangeText={setNote}
          testID="expense-note"
        />
        <PrimaryButton
          label={busy ? t("common.saving") : t("expenses.add")}
          icon="plus"
          testID="expense-add"
          disabled={busy || amount.trim() === ""}
          onPress={() => void add()}
        />
      </Surface>
      <DateRangeControls value={range} onChange={setRange} />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) => data.items.length === 0}
        emptyMessage={t("expenses.empty")}
      >
        {(data) => (
          <View style={{ gap: 12 }}>
            <KpiGrid>
              <KpiTile
                icon="cash-minus"
                label={t("expenses.total")}
                value={money(data.totalMinor)}
              />
            </KpiGrid>
            {data.items.map((item) => (
              <View key={item.id} style={{ gap: 4 }}>
                <ReportRow
                  testID={`expense-${item.id}`}
                  title={t(`expenses.cat.${item.category}`)}
                  meta={[formatDate(item.spentOn), item.note, item.byName]}
                  value={money(item.amountMinor)}
                />
                <ConfirmButton
                  label={t("expenses.remove")}
                  confirmLabel={t("expenses.remove")}
                  disabled={busy}
                  testID={`expense-remove-${item.id}`}
                  onConfirm={() => void remove(item.id)}
                />
              </View>
            ))}
            <Body>{t("expenses.hint")}</Body>
          </View>
        )}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}
