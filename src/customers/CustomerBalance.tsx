import type {
  CustomerDetailResponse,
  CustomerPayment,
  CustomerPaymentMethod,
  CustomerReminder,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { balanceReminderMessage, whatsAppLink } from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { Linking, View } from "react-native";

import { parseAmountToMinor } from "../catalog/money";
import { useI18n } from "../i18n";
import { formatDate, formatDateTime } from "../i18n/format-date";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import { formatMoneyMinor } from "../products/display";
import {
  Badge,
  Body,
  FilterChips,
  FormSection,
  InfoRow,
  Notice,
  PrimaryButton,
  SectionHeading,
  Surface,
  SurfaceRow,
  TextField,
  Title,
} from "../ui/components";
import { RowMenu } from "../ui/RowMenu";
import { useAsync } from "../ui/useAsync";
import { DateField } from "../ui/DatePicker";
import { todayIsoDay } from "../ui/date-picker-model";
import { useMutation } from "../ui/useMutation";

const METHODS: readonly CustomerPaymentMethod[] = ["cash", "card", "instapay", "wallet"];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface BalanceData {
  payments: CustomerPayment[];
  reminders: CustomerReminder[];
}

export function todayIso(days = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The installment balance of one customer: amount owed, record a payment (with how it was paid),
 * "promised to pay by" reminders, a WhatsApp reminder, and the payment history. Hidden for a
 * customer who never bought on installments.
 */
export function CustomerBalance({
  client,
  customer,
  storeName,
  onChanged,
  generateKey = secureIdempotencyKey,
  openUrl = (url: string) => Linking.openURL(url),
}: {
  client: TenantCommerceClient;
  customer: CustomerDetailResponse;
  storeName: string;
  onChanged: () => void;
  generateKey?: IdempotencyKeyFactory;
  openUrl?: (url: string) => Promise<unknown>;
}) {
  const { t, locale } = useI18n();
  const load = useCallback(async (): Promise<BalanceData> => {
    const [payments, reminders] = await Promise.all([
      client.listCustomerPayments(customer.id),
      client.listCustomerReminders({ customerId: customer.id }).catch(() => ({ items: [] })),
    ]);
    return { payments: payments.items, reminders: reminders.items };
  }, [client, customer.id]);
  const { state, reload } = useAsync<BalanceData>(load);
  const refreshAll = () => {
    reload();
    onChanged();
  };

  const owes = customer.outstandingMinor > 0;
  const currency = customer.currency ?? "EGP";
  const data = state.status === "success" ? state.data : null;
  const pending = (data?.reminders ?? []).filter((reminder) => reminder.status === "pending");
  const payments = data?.payments ?? [];
  if (!owes && payments.length === 0 && pending.length === 0) return null;

  const firstPending = pending[0] ?? null;
  const whatsApp = whatsAppLink(
    customer.phone,
    balanceReminderMessage({
      storeName: storeName || t("custBal.ourStore"),
      customerName: customer.name,
      balanceLabel: formatMoneyMinor(customer.outstandingMinor, currency),
      dueDateLabel: firstPending ? formatDate(firstPending.dueDate) : null,
      overdue: firstPending?.isOverdue ?? false,
      language: locale.startsWith("ar") ? "ar" : "en",
    }),
  );

  return (
    <FormSection title={t("custBal.section")} icon="cash-clock">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Badge
          label={
            owes
              ? t("custBal.owes", { amount: formatMoneyMinor(customer.outstandingMinor, currency) })
              : t("custBal.paidUp")
          }
          tone={owes ? (pending.some((r) => r.isOverdue) ? "danger" : "warning") : "success"}
          testID="customer-balance-badge"
        />
        {pending.some((reminder) => reminder.isOverdue) ? (
          <Badge label={t("custBal.overdue")} tone="danger" testID="customer-overdue-badge" />
        ) : null}
      </View>

      {owes ? (
        <RecordPaymentForm
          client={client}
          customerId={customer.id}
          outstandingMinor={customer.outstandingMinor}
          currency={currency}
          generateKey={generateKey}
          onRecorded={refreshAll}
        />
      ) : null}

      {owes || pending.length > 0 ? (
        <>
          <SectionHeading title={t("custBal.remindersTitle")} />
          {owes && whatsApp ? (
            <PrimaryButton
              label={t("custBal.remindWhatsApp")}
              icon="whatsapp"
              variant="secondary"
              testID="customer-remind-whatsapp"
              onPress={() => {
                void openUrl(whatsApp);
                if (firstPending) {
                  void client
                    .updateCustomerReminder({
                      reminderId: firstPending.id,
                      idempotencyKey: generateKey(),
                      lastRemindedAt: new Date().toISOString(),
                    })
                    .then(reload, () => undefined);
                }
              }}
            />
          ) : null}
          {pending.length === 0 ? <Body>{t("custBal.noReminders")}</Body> : null}
          {pending.map((reminder) => (
            <ReminderRow
              key={reminder.id}
              client={client}
              reminder={reminder}
              generateKey={generateKey}
              onChanged={reload}
            />
          ))}
          {owes ? (
            <AddReminderForm
              client={client}
              customerId={customer.id}
              generateKey={generateKey}
              onAdded={reload}
            />
          ) : null}
        </>
      ) : null}

      {payments.length > 0 ? (
        <>
          <SectionHeading title={t("custBal.historyTitle")} />
          {payments.map((payment) => (
            <SurfaceRow key={payment.id} testID={`customer-payment-${payment.id}`}>
              <InfoRow
                label={formatDateTime(payment.paidAt)}
                value={formatMoneyMinor(payment.amountMinor, payment.currency)}
              />
              <Body>
                {payment.method ? t(`custBal.method.${payment.method}`) : t("custBal.notRecorded")}
                {payment.notes ? ` · ${payment.notes}` : ""}
              </Body>
            </SurfaceRow>
          ))}
        </>
      ) : null}
      {state.status === "error" ? (
        <Notice tone="danger" message={state.error.message} testID="customer-balance-error" />
      ) : null}
    </FormSection>
  );
}

function RecordPaymentForm({
  client,
  customerId,
  outstandingMinor,
  currency,
  generateKey,
  onRecorded,
}: {
  client: TenantCommerceClient;
  customerId: string;
  outstandingMinor: number;
  currency: string;
  generateKey: IdempotencyKeyFactory;
  onRecorded: () => void;
}) {
  const { t } = useI18n();
  const [amount, setAmount] = useState((outstandingMinor / 100).toFixed(2));
  const [method, setMethod] = useState<CustomerPaymentMethod>("cash");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const mutation = useMutation(
    (args: { amountMinor: number; method: CustomerPaymentMethod; notes: string | null }, key) =>
      client.recordCustomerPayment({ customerId, idempotencyKey: key, ...args }),
    generateKey,
    {
      onSuccess: () => {
        setNote("");
        onRecorded();
      },
    },
  );

  function submit() {
    const parsed = parseAmountToMinor(amount);
    if (!parsed.ok || parsed.amountMinor <= 0) {
      setProblem(t("custBal.errAmount"));
      return;
    }
    if (parsed.amountMinor > outstandingMinor) {
      setProblem(t("custBal.errTooMuch", { amount: formatMoneyMinor(outstandingMinor, currency) }));
      return;
    }
    setProblem(null);
    mutation.submit({ amountMinor: parsed.amountMinor, method, notes: note.trim() || null });
  }

  return (
    <Surface testID="customer-record-payment">
      <Title>{t("custBal.recordTitle")}</Title>
      <TextField
        label={t("custBal.amount")}
        value={amount}
        onChangeText={setAmount}
        numeric
        testID="customer-payment-amount"
        error={problem}
      />
      <Body>{t("custBal.paidBy")}</Body>
      <FilterChips
        options={METHODS.map((value) => ({ value, label: t(`custBal.method.${value}`) }))}
        selected={method}
        onSelect={setMethod}
        testIDPrefix="customer-payment-method"
      />
      <TextField
        label={t("custBal.noteOptional")}
        value={note}
        onChangeText={setNote}
        testID="customer-payment-note"
      />
      {mutation.state.status === "error" ? (
        <Notice tone="danger" message={mutation.state.error.message} />
      ) : null}
      <PrimaryButton
        label={
          mutation.state.status === "submitting" ? t("custBal.recording") : t("custBal.recordCta")
        }
        icon="cash-check"
        testID="customer-payment-submit"
        disabled={mutation.state.status === "submitting"}
        onPress={submit}
      />
    </Surface>
  );
}

function ReminderRow({
  client,
  reminder,
  generateKey,
  onChanged,
}: {
  client: TenantCommerceClient;
  reminder: CustomerReminder;
  generateKey: IdempotencyKeyFactory;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const done = useMutation(
    (_args: null, key) =>
      client.updateCustomerReminder({
        reminderId: reminder.id,
        idempotencyKey: key,
        status: "done",
      }),
    generateKey,
    { onSuccess: onChanged },
  );
  const remove = useMutation(
    (_args: null, key) =>
      client.deleteCustomerReminder({ reminderId: reminder.id, idempotencyKey: key }),
    generateKey,
    { onSuccess: onChanged },
  );
  return (
    <SurfaceRow testID={`customer-reminder-${reminder.id}`}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <Title>{t("custBal.payBy", { date: formatDate(reminder.dueDate) })}</Title>
        {reminder.isOverdue ? (
          <Badge label={t("custBal.overdue")} tone="danger" />
        ) : reminder.isDue ? (
          <Badge label={t("custBal.dueSoon")} tone="warning" />
        ) : null}
      </View>
      {reminder.note ? <Body>{reminder.note}</Body> : null}
      {reminder.lastRemindedAt ? (
        <Body>{t("custBal.remindedAt", { when: formatDateTime(reminder.lastRemindedAt) })}</Body>
      ) : null}
      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <RowMenu
          testID={`customer-reminder-menu-${reminder.id}`}
          items={[
            {
              key: "done",
              label: t("custBal.markDone"),
              icon: "check",
              testID: `customer-reminder-done-${reminder.id}`,
              onPress: () => done.submit(null),
            },
            {
              key: "delete",
              label: t("custBal.delete"),
              icon: "trash-can-outline",
              danger: true,
              testID: `customer-reminder-delete-${reminder.id}`,
              onPress: () => remove.submit(null),
            },
          ]}
        />
      </View>
    </SurfaceRow>
  );
}

function AddReminderForm({
  client,
  customerId,
  generateKey,
  onAdded,
}: {
  client: TenantCommerceClient;
  customerId: string;
  generateKey: IdempotencyKeyFactory;
  onAdded: () => void;
}) {
  const { t } = useI18n();
  const [dueDate, setDueDate] = useState(todayIso(7));
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const mutation = useMutation(
    (args: { dueDate: string; note: string | null }, key) =>
      client.createCustomerReminder({ customerId, idempotencyKey: key, ...args }),
    generateKey,
    {
      onSuccess: () => {
        setNote("");
        onAdded();
      },
    },
  );
  function submit() {
    if (!ISO_DATE.test(dueDate.trim())) {
      setProblem(t("custBal.errDate"));
      return;
    }
    setProblem(null);
    mutation.submit({ dueDate: dueDate.trim(), note: note.trim() || null });
  }
  return (
    <Surface testID="customer-add-reminder">
      <DateField
        label={t("custBal.promisedBy")}
        value={dueDate}
        onChange={(value) => {
          setDueDate(value);
          setProblem(null);
        }}
        // A promise to pay is a future date.
        min={todayIsoDay()}
        error={problem}
        testID="customer-reminder-date"
      />
      <TextField
        label={t("custBal.noteOptional")}
        value={note}
        onChangeText={setNote}
        testID="customer-reminder-note"
      />
      {mutation.state.status === "error" ? (
        <Notice tone="danger" message={mutation.state.error.message} />
      ) : null}
      <PrimaryButton
        label={t("custBal.addReminder")}
        icon="bell-plus-outline"
        variant="secondary"
        testID="customer-reminder-submit"
        disabled={mutation.state.status === "submitting"}
        onPress={submit}
      />
    </Surface>
  );
}
