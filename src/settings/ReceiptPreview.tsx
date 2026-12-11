import type { ReceiptDesign } from "@shifted/clothing-commerce-sdk";
import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { formatDateTime } from "../i18n/format-date";
import { fonts } from "../ui/theme";
import type { ReceiptSettings } from "./model";
import { RECEIPT_MARK } from "./receipt-mark";
import { Photo } from "../ui/Photo";

// Bar and gap widths of the example order number; only its look matters in a preview.
const BARS = [
  2, 1, 1, 2, 3, 2, 1, 1, 2, 2, 3, 2, 1, 2, 1, 3, 2, 1, 2, 2, 2, 1, 3, 1, 1, 2, 2, 3, 1, 1,
];

/** The printed receipt of an example sale, line for line as the POS composes it (POS `compose.ts`). */
export function ReceiptPreview({
  design,
  settings,
  taxIdentifier,
}: {
  design: ReceiptDesign;
  settings: ReceiptSettings;
  taxIdentifier: string;
}) {
  const { t, isRTL } = useI18n();
  const note = (en: string, ar: string) =>
    isRTL ? ar.trim() || en.trim() : en.trim() || ar.trim();
  const header = note(design.headerNote, design.headerNoteAr);
  const footer = note(design.footerNote, design.footerNoteAr);
  const sameName =
    settings.branchName.toLocaleLowerCase() === settings.businessName.toLocaleLowerCase();

  const line = (text: string, style?: object) =>
    text.trim() ? <Text style={[styles.text, styles.center, style]}>{text.trim()}</Text> : null;
  const pair = (label: string, value: string, style?: object) => (
    <View style={styles.pair}>
      <Text style={[styles.text, styles.label, style]}>{label}</Text>
      {value ? <Text style={[styles.text, style]}>{value}</Text> : null}
    </View>
  );
  const item = (name: string, total: string, extras: (string | false)[]): ReactNode => {
    const detail = extras.filter(Boolean).join(" · ");
    return (
      <View>
        {pair(name, total, styles.bold)}
        {detail ? pair(detail, "", styles.small) : null}
      </View>
    );
  };

  return (
    <View style={styles.paper} testID="receipt-preview">
      {design.showLogo ? (
        <Photo
          uri={RECEIPT_MARK}
          style={styles.logo}
          fit="contain"
          accessibilityLabel={t("receipt.showLogo")}
        />
      ) : null}
      {line(settings.businessName, styles.name)}
      {line(header)}
      {design.showBranch && !sameName ? line(settings.branchName, styles.bold) : null}
      {design.showAddress ? line(settings.addressLines.join(", "), styles.small) : null}
      {design.showPhone && settings.phone
        ? line(`\u2066${settings.phone}\u2069`, styles.small)
        : null}
      {design.showTaxNumber && taxIdentifier.trim()
        ? line(t("receipt.taxId", { id: `\u2066${taxIdentifier.trim()}\u2069` }), styles.small)
        : null}
      <View style={styles.rule} />
      {design.showOrderNumber ? pair(t("receipt.order"), "100125", styles.bold) : null}
      {design.showDateTime ? pair(t("receipt.date"), formatDateTime(SAMPLE_DATE)) : null}
      {design.showCashier ? pair(t("receipt.cashier"), t("receipt.sampleCashier")) : null}
      {design.showCustomer ? pair(t("receipt.customer"), t("receipt.sampleCustomer")) : null}
      {design.showOrderNumber ||
      design.showDateTime ||
      design.showCashier ||
      design.showCustomer ? (
        <View style={styles.rule} />
      ) : null}
      {item(t("receipt.sampleItem1"), "900.00", [
        "2 × 450.00",
        design.showItemDetails && t("receipt.sampleDetail1"),
        design.showSku && "LS-WHT-M",
      ])}
      {item(t("receipt.sampleItem2"), "650.00", [
        design.showItemDetails && t("receipt.sampleDetail2"),
        design.showSku && "CH-BEI-32",
      ])}
      <View style={styles.rule} />
      {pair(t("receipt.items"), "3")}
      {pair(t("receipt.subtotal"), "1,550.00")}
      {pair(t("receipt.discount"), "\u2066-150.00\u2069")}
      {pair(t("receipt.total"), `1,400.00 ${t("receipt.currency")}`, styles.total)}
      <View style={styles.rule} />
      {pair(t("receipt.cash"), "1,400.00")}
      {pair(t("receipt.received"), "1,500.00")}
      {pair(t("receipt.change"), "100.00", styles.bold)}
      {footer || design.showBarcode ? <View style={styles.rule} /> : null}
      {line(footer)}
      {design.showBarcode ? (
        <View style={styles.barcode} testID="receipt-preview-barcode">
          {BARS.map((width, index) => (
            <View
              key={index}
              style={{ width: width * 2, backgroundColor: index % 2 ? "#fff" : "#000" }}
            />
          ))}
        </View>
      ) : null}
      {line("Powered by Shifted", styles.small)}
    </View>
  );
}

const SAMPLE_DATE = "2026-12-03T16:30:00+02:00";

// Black on white in both themes: this is paper.
const styles = StyleSheet.create({
  paper: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 302,
    paddingHorizontal: 16,
    paddingVertical: 20,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#e5dfd8",
    backgroundColor: "#fff",
  },
  text: {
    color: "#000",
    fontFamily: fonts.sans,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "500",
    fontVariant: ["tabular-nums"],
  },
  center: { textAlign: "center" },
  label: { flexShrink: 1 },
  small: { fontSize: 11.5, lineHeight: 16 },
  bold: { fontWeight: "800" },
  name: { fontSize: 22, lineHeight: 28, fontWeight: "800" },
  total: { fontSize: 18, lineHeight: 25, fontWeight: "800" },
  pair: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  rule: { marginVertical: 9, borderTopWidth: 1.5, borderStyle: "dashed", borderColor: "#000" },
  logo: { alignSelf: "center", width: 74, height: 64, marginBottom: 8 },
  barcode: {
    flexDirection: "row",
    alignSelf: "center",
    height: 40,
    marginTop: 8,
    marginBottom: 6,
  },
});
