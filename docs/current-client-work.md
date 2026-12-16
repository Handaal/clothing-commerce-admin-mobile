# Current mobile work — December 14, 2026

This guide describes the SDK `0.82.0` app (sections below are dated by the change that added them). [README](../README.md) is the startup and capability
map; API-owned money, lifecycle, and reporting definitions remain in the API repository.
All work is in Git (PR #29); nothing is released.

## Home, search, and attention signals

`src/home/HomeToday.tsx` and `OwnerOverview.tsx` show existing SDK facts: orders waiting to ship,
stock attention, customer/supplier balances and report summaries. `signals.ts` shares in-flight/
short-lived reads through a per-owner WeakMap cache (20 seconds); mutation/pull refresh paths can
invalidate it. The cache is presentation state, never inventory or payment truth.

`src/navigation/useNavBadges.ts` polls pending website orders every minute while foregrounded and
stock every five minutes. It emits an in-app new-order toast after its initial baseline. There
is no background push-notification service implied by this hook.

Related SDK-confirmed mutations now immediately invalidate the client's read cache and refresh the
affected badges. The shared client observes stock/receipt, product lifecycle, business threshold,
order/return/payment actions; screen and journal-recovery callers use the same behavior. Request
sequences prevent an older read from overwriting the fresh count. Foreground return refreshes both
badges; timers are fallback for external changes. See [badge refresh](badge-refresh.md) for the full
action map and data flow. Ordinary read requests do not emit a mutation event.

`src/search/GlobalSearchScreen.tsx` groups up to five results per domain. Order/product data uses
bounded paginated reads and local matching; customer queries are server searches debounced by
350 milliseconds. Routes open the underlying record. Access remains server-authoritative.

**Notification fix:** badge snapshots are tagged with the active client/access scope, so previous
counts disappear immediately during a switch or sign-out, even if the new reads fail. The order
polling effect owns its own seen-order baseline; only orders appearing after its first successful
read trigger a toast. Cleanup rejects late previous-scope results. Returning to the same cached client
after sign-out or an access change establishes a fresh silent baseline.

Twelve regression tests in `src/navigation/useNavBadges.test.tsx` cover new-order deduplication,
pending/failed first reads, switches, late responses, sign-out/re-entry, capability changes,
immediate action refresh and equivalent-context renders with the latest callback.
The hook/shell suite has 20 tests; the SDK/cache/hook suite in [badge refresh](badge-refresh.md)
adds end-to-end state coverage with controlled API responses:

```powershell
pnpm exec vitest run src/navigation/useNavBadges.test.tsx src/navigation/ManagementShell.test.tsx --maxWorkers=2
```

**Known follow-up:** search errors currently become empty results. That separate issue remains open.

## Shared controls and layout

- `src/ui/DatePicker.tsx` and `date-picker-model.ts` provide themed day, range, and date/time
  sheets. Day values stay `YYYY-MM-DD`; date/time values become ISO instants. Reporting still uses
  server-defined tenant dates/timezones.
- `charts.tsx`, `insight.tsx`, `StepProgress.tsx`, `SwipeRow.tsx` and contact helpers reuse the
  shared palette, spacing and translations. `src/reporting/trend-fill.ts` fills missing daily
  chart points for presentation.
- `app/_layout.tsx` restores theme/locale before screens mount and respects Reduce Motion.
  `ThemedStatusBar` owns native status styling; avoid per-screen native-stack status overrides.
- `src/ui/overflow-guard.ts` runs only in development web, flags clipped/overflowing text, and
  exposes `window.__zeeOverflow()` for a narrow-screen audit. It is absent from native/production.

## Operational additions

**Customer balances:** `src/customers/CustomerBalance.tsx` supports method-labelled paydowns,
promised dates and local WhatsApp reminders. The server merges eligible same-phone customer rows
and resolves alias IDs; the UI must not create its own duplicate-merging policy.

**Reporting:** profitability, insights and sales-per-day screens use `src/reporting/adapter.ts`.
Estimated profit uses current unit costs, missing costs stay explicit, and currencies stay separate.
`ReportExportAction.tsx` and `export-document.ts` save/share the API's supported CSV documents.
No client PDF/Excel reporting engine is introduced.

**Stock:** `src/inventory/load.ts` returns the business `lowStockThreshold` alongside all fetched
inventory rows. Home/stock signals use the same threshold; product status maps exclude archived
items when catalog access is available. Threshold editing is currently provided by the POS.

**Staff:** `src/staff/AddStaffFlow.tsx` creates staff without sign-in or POS PIN accounts and saves
compensation with separate idempotency keys and partial-completion recovery. `StaffMemberField.tsx`
chooses existing staff by name for compensation, payroll and attendance forms.

**Orders/returns:** authorized management can fulfill/cancel, confirm online COD collection, create
eligible returns and perform permitted manual refund settlement. Creating a public return request
itself moves no money or stock. None of these screens is a cashier sale or offline checkout.

**Website:** `src/storefront/HeroProductEditor.tsx` edits the fixed hero contract: product/photo,
label, price visibility, split/full-image layout and portrait image. Device media selection lives in
`src/catalog/device-image-picker.ts`. Uploads use API-issued destinations; public preview URLs and
signed upload URLs both need phone-reachable hosts. No visual page-layout editor is added.

## Verification and maintenance

December 2: `pnpm typecheck` and `pnpm lint` passed. All **993 tests / 142 files** passed with:

```powershell
pnpm test --maxWorkers=2
```

Two order-screen tests failed on the initial run under heavier concurrent load; the complete rerun
passed without application changes. The subsequent notification fix adds tenant-switch/failure coverage;
failed-search coverage remains to be added with its separate fix. Device/runtime acceptance for the new staff flow and the full
current app remains to be refreshed.

After the scope and immediate-action fixes, the complete mobile suite passes **1,016 tests / 145 files**
with `pnpm test --maxWorkers=2`. Notification follow-up validation also passes TypeScript, lint and
the web export (`pnpm build`).
`expo install --check` flags existing version mismatches: expo 58.0.26 (expected ~58.1.0),
expo-crypto 58.0.8 (~58.0.9), expo-file-system 58.0.14 (~58.0.15), expo-router 58.0.32
(~58.0.33), and expo-sharing 58.0.23 (~58.0.24). Dependency upgrades are separate from this state fix.

When changing UI, use shared controls/translations and validate narrow phone widths, Arabic,
light/dark themes, and native interaction. Keep DTO conversion in adapters and use SDK methods;
client code must not import the API source or handle its server credentials.

## Receipt, order confirmation and live lists (SDK 0.66.0, December 3)

Settings › Receipt (`src/settings/ReceiptForm.tsx`, `ReceiptPreview.tsx`) edits the business-wide receipt
design with a live preview; printers are connected on each till. Online orders need Confirm with the
customer before they can ship. Lists and Home figures use `useAsync(load, { live: true })`, which rereads
quietly on return to the app, after writes and every two minutes. Never use `live` for a form.

## Cashier shifts and the business day (SDK 0.70.0, December 9)

Settings → Business has "Business day starts at" (24 hours; 12:00 AM is the calendar day). A day is the
24 hours from that hour: report presets ("today", 7 and 30 days) resolve to business dates
(`setBusinessDayStartHour` in `src/reporting/date-range.ts`, learned from the business settings) and every
cashier must end their shift by then. The cash drawer report shows each shift by cashier (till and branch
above) and "Day ended, not closed" for a shift still open after its business day. Needs API migration
`20261209120000_cashier_shifts_business_day.sql`.

## Cash drawer report (SDK 0.69.0, December 8)

Reports → Shifts (`src/reporting/CashDrawerScreen.tsx`, route `app/reports/drawer.tsx`) lists every
till shift started in the period from `getCashShiftReport`: who started and ended it, the cash counted at
the start and end, what should have been in the drawer (start + cash sales + cash paid on customer
balances − cash given back for returns), and Matches / Over by / Short by / Not counted / Still open,
with totals short and over. Tap a shift for the breakdown and the closing note. The counting itself
happens on the POS; this app only reads. Needs `reports.read` and API migration
`20261208120000_pos_cash_shifts.sql`.

## Phone features (SDK 0.76.0, December 11 and 12)

- **Scanning:** `src/ui/BarcodeScanner.tsx`; a scan opens the product or its stock row.
- **Lists:** `ScrollScreen list={screenList(...)}` uses FlashList on phones. The customer list still uses plain rows.
- **Offline:** `src/network/online.ts` and `OfflineBanner`; failed loads retry on reconnect.
- **App lock:** `src/auth/biometrics.ts`, `AppLock.tsx`. Expo Go on iPhone shows the passcode; Face ID needs an installed build.
- **Alerts:** `src/notifications/`; Android needs an installed build. Photos are cached by `src/ui/Photo.tsx`.
- ESLint rejects raw text outside a text component, because only a phone shows that error.

## Role audit fixes (SDK 0.79.0, December 14)

The server side and the reasons are in the API's `docs/platform/recent-work.md`. In this app:

| Area    | Where                                                           | What changed                                                                                                               |
| ------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Home    | `src/home/HomeToday.tsx`, `src/reporting/adapter.ts`            | Sales after refunds; "today" follows the shop's day start, also just after midnight                                        |
| Reports | `src/reporting/ActivityScreen.tsx`, `ExpensesScreen.tsx`        | Shop activity with "worth a look" items; expenses; large amounts shrink to fit                                             |
| Orders  | `src/orders/OrderOperations.tsx`, `OrderShipmentCard.tsx`       | Came back undelivered, courier and tracking number, customer messages that match the order's state and use the shop's name |
| Returns | `src/returns/CreateReturnScreen.tsx`, `refund.ts`               | Shows the refund before confirming, puts items back on sale by default like the till, one refund per way of paying         |
| Stock   | `src/inventory/StockItemSheet.tsx`, `ReceiveNewStockScreen.tsx` | Corrections need a reason; colour in the quick form                                                                        |
| Alerts  | `src/notifications/push.ts`                                     | Cash differences and the end-of-day summary                                                                                |

Open: a till sign-in for someone added without one can only be given on the POS. Not yet tried on a real phone.

## Shift length and shifts per day (SDK 0.80.0, December 14)

Settings → Business has "Shift length" and "Shifts per day" beside the start of the business day
(`src/settings/SettingsForms.tsx`). The POS applies them; the rules are in the API's
`docs/pos/cash-drawer-shifts.md`.
