import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { Redirect } from "expo-router";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { HomeToday } from "../src/home/HomeToday";
import { cellKey } from "../src/inventory/colour-size-grid";
import { ColourSizeGrid } from "../src/inventory/stock-form-parts";
import { useI18n } from "../src/i18n";
import { ReportsDashboardScreen } from "../src/reporting/ReportsDashboardScreen";
import { dashboardReport, fakeReportingAdapter } from "../src/reporting/test-fixtures";
import { GlobalSearchScreen } from "../src/search/GlobalSearchScreen";
import { SiteTextScreen, type SiteTextClient } from "../src/storefront/SiteTextScreen";
import { ReceiptForm } from "../src/settings/ReceiptForm";
import { receipt } from "../src/settings/test-fixtures";
import {
  TENANT_A,
  inventoryItem,
  inventoryList,
  meContext,
  orderList,
  orderListItem,
  productList,
  productListItem,
} from "../src/test-support/fixtures";
import {
  FilterChips,
  FormSection,
  LoadingBlock,
  PageHeader,
  PressableRow,
  ScrollScreen,
  StatusBadge,
  TextField,
} from "../src/ui/components";
import { contactActions } from "../src/ui/contact";
import { LanguageToggle } from "../src/ui/LanguageToggle";
import { StepProgress } from "../src/ui/StepProgress";
import { SwipeRow } from "../src/ui/SwipeRow";
import { ThemeToggle } from "../src/ui/ThemeToggle";
import { DateField, DateRangeField, DateTimeField } from "../src/ui/DatePicker";

type Panel = "home" | "reports" | "search" | "parts" | "receipt" | "sitetext" | "grid";

/**
 * Development-only layout gallery (not reachable in production builds). Renders the owner-facing
 * building blocks with sample data and no sign-in, so a layout can be checked at a narrow phone width
 * and in Arabic quickly — the dev overflow guard outlines anything that escapes the screen.
 */
export default function DevGalleryRoute() {
  if (typeof __DEV__ !== "undefined" && !__DEV__) return <Redirect href="/" />;
  return <Gallery />;
}

function sampleClient(): TenantCommerceClient {
  return {
    listOrders: async () =>
      orderList([
        orderListItem({
          id: "o1",
          orderNumber: "2003",
          customerName: "Ahmed Mostafa Abdelrahman El-Sayed",
          customerPhone: "+201012345678",
          currency: "EGP",
          totalMinor: 1_249_900,
          fulfillmentStatus: "unfulfilled",
        }),
        orderListItem({
          id: "o2",
          orderNumber: "2004",
          customerName: "Mona",
          currency: "EGP",
          fulfillmentStatus: "unfulfilled",
        }),
      ]),
    listInventory: async () =>
      inventoryList([
        inventoryItem({ onHand: 0, barcode: "6221234567890" }),
        inventoryItem({ variantId: "v2", sku: "LS-001-L", onHand: 3 }),
      ]),
    listCustomerDues: async () => ({
      items: [
        {
          customerId: "c1",
          customerName: "Mona",
          phone: "+201000000000",
          currency: "EGP",
          purchasedMinor: 5_000_000,
          paidMinor: 1_000_000,
          outstandingMinor: 4_000_000,
          lastPaymentAt: null,
          nextDueDate: null,
          isOverdue: true,
        },
      ],
    }),
    listReturnRequests: async () => ({ requests: [], awaitingDecision: 3 }),
    listPosSyncConflicts: async () => ({ items: [{}] }),
    listProducts: async () =>
      productList([
        productListItem("p1", "Oversized Linen Resort Shirt With Very Long Name", {
          styleCode: "LS-2026-SUMMER-01",
        }),
      ]),
    listCustomers: async () => ({ items: [], pageInfo: { hasMore: false, nextCursor: null } }),
    listCollections: async () => ({
      collections: [
        { id: "col1", name: "Linen Summer Edit", slug: "linen-summer", status: "active" },
      ],
    }),
    listVendors: async () => ({
      vendors: [{ id: "b1", name: "Linenworks", slug: "linenworks", status: "active" }],
    }),
    listCategories: async () => ({ categories: [] }),
  } as unknown as TenantCommerceClient;
}

/** Site text with nothing saved (Arabic website off); saving just echoes the document back. */
const siteTextClient: SiteTextClient = {
  getStorefrontSiteText: async () => ({ siteText: {}, updatedAt: null }),
  updateStorefrontSiteText: async ({ siteText }) => ({ siteText, updatedAt: null }),
} as SiteTextClient;

function Gallery() {
  const { t } = useI18n();
  const [panel, setPanel] = useState<Panel>("home");
  const client = useMemo(() => sampleClient(), []);
  const adapter = useMemo(
    () =>
      fakeReportingAdapter({
        getDashboard: async () => dashboardReport(),
      }),
    [],
  );
  const context = useMemo(
    () => meContext(TENANT_A, { inventory: { canRead: true }, orders: { tenantWide: true } }),
    [],
  );

  const tabs = (
    <FilterChips<Panel>
      options={[
        { value: "home", label: "Home" },
        { value: "reports", label: "Reports" },
        { value: "search", label: "Search" },
        { value: "parts", label: "Parts" },
        { value: "receipt", label: "Receipt" },
        { value: "sitetext", label: "Site text" },
        { value: "grid", label: "Colours" },
      ]}
      selected={panel}
      onSelect={setPanel}
    />
  );

  if (panel === "reports") {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ padding: 12 }}>{tabs}</View>
        <ReportsDashboardScreen
          adapter={adapter}
          canRead
          onOpen={() => undefined}
          onBack={() => setPanel("home")}
        />
      </View>
    );
  }
  if (panel === "sitetext") {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ padding: 12 }}>
          <ThemeToggle />
          <LanguageToggle />
          {tabs}
        </View>
        <SiteTextScreen
          client={siteTextClient}
          canManage
          onBack={() => setPanel("home")}
          generateIdempotencyKey={() => "gallery"}
        />
      </View>
    );
  }
  if (panel === "grid") {
    return (
      <ScrollScreen>
        <LanguageToggle />
        {tabs}
        <GridSample />
      </ScrollScreen>
    );
  }
  if (panel === "search") {
    return (
      <View style={{ flex: 1 }}>
        <View style={{ padding: 12 }}>{tabs}</View>
        <GlobalSearchScreen
          client={client}
          context={context}
          onOpen={() => undefined}
          onBack={() => setPanel("home")}
        />
      </View>
    );
  }

  return (
    <ScrollScreen wide>
      <PageHeader title="Layout gallery" eyebrow="Development only" />
      <ThemeToggle />
      <LanguageToggle />
      {tabs}
      {panel === "home" ? (
        <HomeToday
          client={client}
          context={context}
          adapter={adapter}
          refreshKey={0}
          onOpenSalesToday={() => undefined}
          onOpenOrdersToShip={() => undefined}
          onOpenLowStock={() => undefined}
          onOpenCustomersOwing={() => undefined}
          onOpenCustomersOverdue={() => undefined}
          onOpenReturnRequests={() => undefined}
          onOpenSyncConflicts={() => undefined}
          onOpenDrawer={() => undefined}
        />
      ) : panel === "receipt" ? (
        <ReceiptForm value={receipt} onSave={async (draft) => ({ ...receipt, ...draft })} />
      ) : (
        <>
          <StepProgress
            title={t("pm.setupTitle")}
            steps={[
              { key: "a", label: t("pm.stepDetails"), done: true, onPress: () => undefined },
              { key: "b", label: t("pm.stepSizesPrices"), done: false, onPress: () => undefined },
              { key: "c", label: t("pm.stepPhotos"), done: false, onPress: () => undefined },
            ]}
            nextLabel={(step) => t("pm.stepNext", { step: step.label })}
          />
          <FormSection title="Loading">
            <LoadingBlock variant="page" label="Whole-screen wait" />
            <LoadingBlock label="Small section" />
          </FormSection>
          <SwipeRow actions={contactActions("+201012345678", t)}>
            <PressableRow onPress={() => undefined} density="compact">
              <Text>Swipe me sideways · 2003 · Ahmed Mostafa Abdelrahman El-Sayed</Text>
              <StatusBadge status="partially_fulfilled" />
            </PressableRow>
          </SwipeRow>
          <FormSection title="Form section" description="Guidance appears behind the info icon.">
            <TextField
              label="Web address"
              value=""
              onChangeText={() => undefined}
              hint="Lowercase words with dashes, e.g. summer-edit."
            />
          </FormSection>
          <FormSection title="Date pickers">
            <PickerSamples />
          </FormSection>
        </>
      )}
    </ScrollScreen>
  );
}

/** The themed calendars, so their look can be checked without signing in. */
function PickerSamples() {
  const [day, setDay] = useState("2026-12-05");
  const [range, setRange] = useState({ from: "", to: "" });
  const [when, setWhen] = useState("");
  return (
    <>
      <DateField label="Promised by" value={day} onChange={setDay} testID="gallery-day" />
      <DateRangeField
        label="Custom period"
        from={range.from}
        to={range.to}
        onChange={setRange}
        testID="gallery-range"
      />
      <DateTimeField
        label="Starts"
        value={when}
        onChange={setWhen}
        clearable
        testID="gallery-when"
      />
    </>
  );
}

/** A jacket that already has Black M and L, with Navy being added (colour × size grid, 2026-12-17). */
function GridSample() {
  const [colours, setColours] = useState(["Black", "Navy"]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  return (
    <ColourSizeGrid
      colours={colours}
      onColoursChange={setColours}
      lockedColours={["Black"]}
      sizes={["M", "L", "XL"]}
      quantities={quantities}
      onQuantityChange={(key, value) => setQuantities((c) => ({ ...c, [key]: value }))}
      existingCells={new Set([cellKey("Black", "M"), cellKey("Black", "L")])}
    />
  );
}
