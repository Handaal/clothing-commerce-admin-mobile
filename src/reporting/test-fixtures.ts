import type { ReportInsightsResponse } from "@shifted/clothing-commerce-sdk";
import type { ReportingAdapter } from "./adapter";
import type {
  CurrencySalesGroup,
  DashboardReport,
  InventoryReport,
  ProductSalesReport,
  PromotionsReport,
  ReportMeta,
  ReturnsReport,
  SalesReport,
  ProfitabilityReport,
  SuppliersReport,
} from "./model";

export const REPORT_META: ReportMeta = {
  timezone: "Africa/Cairo",
  fromInclusive: "2026-09-01T00:00:00+03:00",
  toExclusive: "2026-09-08T00:00:00+03:00",
};

const breakdown = {
  id: "row-1",
  label: "Downtown",
  grossMinor: 12_000,
  discountMinor: 2_000,
  netMinor: 10_000,
  orders: 4,
};

export function currencySales(currency = "USD"): CurrencySalesGroup {
  return {
    currency,
    sales: {
      grossMinor: 12_000,
      discountMinor: 2_000,
      netMinor: 10_000,
      orders: 4,
      averageOrderValueMinor: 2_500,
    },
    returns: {
      acceptedReturnedMinor: 1_200,
      succeededRefundedMinor: 900,
      pendingRefundMinor: 300,
      returnCount: 1,
    },
    trend: [
      {
        label: "1 Sept 2026",
        fromInclusive: "2026-09-01T00:00:00+03:00",
        netMinor: 10_000,
        orders: 4,
      },
    ],
    channels: [
      { ...breakdown, id: "pos", label: "POS" },
      { ...breakdown, id: "online", label: "Online" },
    ],
    brands: [{ ...breakdown, id: "brand-1", label: "North Star" }],
  };
}

export function dashboardReport(): DashboardReport {
  return {
    meta: REPORT_META,
    insights: null,
    payrollNetMinor: null,
    currencies: [currencySales("USD"), currencySales("EUR")],
    stock: { totalOnHand: 73, variantCount: 3, locationCount: 2, asOf: "2026-09-08T10:00:00Z" },
    topProducts: [
      {
        id: "p1",
        productName: "Linen Shirt",
        currency: "USD",
        unitsSold: 4,
        grossMinor: 12_000,
        discountMinor: 2_000,
        netMinor: 10_000,
      },
      {
        id: "p2",
        productName: "Canvas Tote",
        currency: "EUR",
        unitsSold: 2,
        grossMinor: 6_000,
        discountMinor: 1_000,
        netMinor: 5_000,
      },
    ],
    noSalesWithCurrentStock: [
      { id: "v1", productName: "Linen Shirt", variantId: "v1", sku: "LS-M", currentOnHand: 9 },
    ],
    noSalesHasMore: false,
  };
}

export function fakeReportingAdapter(overrides: Partial<ReportingAdapter> = {}): ReportingAdapter {
  return {
    getDashboard: async () => dashboardReport(),
    getExpenses: async () => ({ items: [], totalMinor: 0, currency: "USD" }),
    getActivity: async () => ({
      items: [],
      totalCount: 0,
      attentionCount: 0,
      period: {
        timezone: REPORT_META.timezone,
        fromInclusive: REPORT_META.fromInclusive,
        toExclusive: REPORT_META.toExclusive,
      },
      pageInfo: { hasMore: false, nextCursor: null },
    }),
    getSales: async (_query, view): Promise<SalesReport> => ({
      meta: REPORT_META,
      view,
      currencies: [
        {
          currency: "USD",
          trend: view === "trend" ? currencySales().trend : [],
          rows: view === "trend" ? [] : [{ ...breakdown, label: "Downtown" }],
        },
      ],
    }),
    getProductSales: async (_query, ranking, view): Promise<ProductSalesReport> => ({
      meta: REPORT_META,
      ranking,
      view,
      items: {
        items:
          view === "sales"
            ? [
                {
                  id: "p1",
                  productName: "Linen Shirt",
                  variantId: ranking === "variant" ? "variant-1" : undefined,
                  sku: ranking === "variant" ? "LS-M" : undefined,
                  currency: "USD",
                  unitsSold: 4,
                  grossMinor: 12_000,
                  discountMinor: 2_000,
                  netMinor: 10_000,
                },
              ]
            : [
                {
                  id: "p1",
                  productName: "Linen Shirt",
                  variantId: "variant-1",
                  sku: "LS-M",
                  currentOnHand: 9,
                },
              ],
        nextCursor: "page-2",
      },
    }),
    getInventory: async (_query, view): Promise<InventoryReport> => ({
      meta: view === "balances" ? null : REPORT_META,
      asOf: view === "balances" ? "2026-09-08T10:00:00Z" : null,
      view,
      items: {
        items:
          view === "balances"
            ? [
                {
                  id: "b1",
                  productName: "Linen Shirt",
                  variantId: "variant-1",
                  sku: "LS-M",
                  inventoryLocationName: "Flagship Stockroom",
                  onHand: 9,
                },
              ]
            : [
                {
                  id: "op1",
                  operationType: view,
                  occurredAt: "2026-09-02T10:00:00Z",
                  supplierName: view === "receipts" ? "Nile Textiles" : undefined,
                  lineCount: 1,
                  unitsIn: view === "receipts" || view === "transfers" ? 5 : 0,
                  unitsOut: view === "transfers" || view === "adjustments" ? 2 : 0,
                },
              ],
        nextCursor: "next-inventory",
      },
    }),
    getReturns: async (_query, ranking): Promise<ReturnsReport> => ({
      meta: REPORT_META,
      ranking,
      currencies: [{ currency: "USD", metrics: currencySales().returns }],
      dispositions: [{ disposition: "restock", returnedUnits: 1 }],
      products: {
        items: [
          {
            id: "p1",
            productName: "Linen Shirt",
            currency: "USD",
            returnedUnits: 1,
            acceptedReturnedMinor: 1_200,
          },
        ],
        nextCursor: "next-returns",
      },
    }),
    getPromotions: async (): Promise<PromotionsReport> => ({
      meta: REPORT_META,
      promotions: [
        {
          id: "promo-1",
          promotionName: "Autumn offer",
          currency: "USD",
          redemptions: 3,
          discountMinor: 1_500,
          associatedOrders: 3,
          grossMinor: 10_000,
          netMinor: 8_500,
          cancelledOrders: 1,
        },
      ],
    }),
    getDailySales: async () => ({
      period: {
        startDate: "2026-09-20",
        endDate: "2026-09-20",
        timezone: "UTC",
        startAt: "2026-09-20T00:00:00.000Z",
        endAt: "2026-09-21T00:00:00.000Z",
      } as never,
      days: [],
    }),
    getCashShifts: async () => ({
      period: {
        timezone: "UTC",
        fromInclusive: "2026-09-20T00:00:00.000Z",
        toExclusive: "2026-09-21T00:00:00.000Z",
      },
      shifts: [],
    }),
    getProfitability: async (): Promise<ProfitabilityReport> => ({
      items: {
        items: [
          {
            id: "v1:USD",
            productName: "Linen Shirt",
            variantName: "M",
            sku: "LS-M",
            currency: "USD",
            sellingPriceMinor: 5000,
            unitCostMinor: 3000,
            profitMinor: 2000,
            marginBasisPoints: 4000,
          },
        ],
        nextCursor: null,
      },
    }),
    getSuppliers: async (): Promise<SuppliersReport> => ({
      meta: REPORT_META,
      suppliers: {
        items: [
          {
            id: "supplier-1",
            supplierName: "Nile Textiles",
            receiptCount: 2,
            unitsReceived: 40,
            lastReceiptAt: "2026-09-05T10:00:00Z",
          },
        ],
        nextCursor: "next-suppliers",
      },
    }),
    exportReport: async (request) => ({
      body: `dataset,level\r\n${request.dataset},${"level" in request ? request.level : ""}\r\n`,
      mediaType: "text/csv",
      filename: `${request.dataset}.csv`,
    }),
    ...overrides,
  };
}

export function insightsReport(): ReportInsightsResponse {
  return {
    period: {
      timezone: "Africa/Cairo",
      fromInclusive: "2026-08-31T21:00:00.000Z",
      toExclusive: "2026-09-30T21:00:00.000Z",
    },
    sales: [
      {
        currency: "EGP",
        orderCount: 4,
        netSalesMinor: 100_000,
        deliveryFeesMinor: 5_000,
        unitsSold: 9,
        costOfGoodsMinor: 40_000,
        estimatedGrossProfitMinor: 50_000,
        netSalesWithCostMinor: 90_000,
        unitsWithoutCost: 1,
        netSalesWithoutCostMinor: 10_000,
      },
    ],
    paymentMethods: [
      { currency: "EGP", method: "cash", amountMinor: 70_000, paymentCount: 3 },
      { currency: "EGP", method: "cash_on_delivery", amountMinor: 30_000, paymentCount: 1 },
    ],
    byHour: [{ hour: 18, currency: "EGP", orderCount: 3, netSalesMinor: 80_000 }],
    byWeekday: [{ weekday: 5, currency: "EGP", orderCount: 4, netSalesMinor: 100_000 }],
    categories: [
      {
        categoryId: null,
        categoryName: null,
        currency: "EGP",
        unitsSold: 9,
        netSalesMinor: 100_000,
        orderCount: 4,
      },
    ],
    customers: {
      identifiedCustomers: 2,
      newCustomers: 1,
      returningCustomers: 1,
      identifiedOrders: 3,
      walkInOrders: 1,
    },
    topCustomers: [
      {
        customerId: "11111111-1111-4111-8111-111111111111",
        customerName: "Mona Adel",
        customerPhone: "+201000000001",
        currency: "EGP",
        orderCount: 2,
        netSalesMinor: 60_000,
      },
    ],
    online: { ordersPlaced: 2, awaitingShipment: 1, shipped: 1, cashCollected: 0, cancelled: 0 },
    onlineMoney: [{ currency: "EGP", codAwaitingCollectionMinor: 30_000, orderCount: 1 }],
    cancellations: [],
    stock: {
      itemsInStock: 10,
      outOfStockItems: 2,
      runningLowItems: 1,
      lowStockThreshold: 3,
      unitsOnHand: 120,
    },
    stockValue: [
      { currency: "EGP", retailValueMinor: 900_000, costValueMinor: 400_000, unitsWithoutCost: 0 },
    ],
    balances: {
      currency: "EGP",
      customersOweMinor: 0,
      customersWithBalance: 0,
      suppliersOwedMinor: 1_000,
      suppliersWithBalance: 1,
      supplierPurchasesMinor: 5_000,
      supplierPurchaseCount: 1,
      supplierPaymentsMinor: 4_000,
      customerPaymentsMinor: 0,
    },
    customerPaymentMethods: [
      { currency: "EGP", method: "cash", amountMinor: 30000, paymentCount: 2 },
    ],
    inventoryAsOf: "2026-09-30T10:00:00.000Z",
  };
}
