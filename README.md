# Clothing Commerce Admin Mobile

[First-business setup](docs/first-business-setup.md): an installation has one business, created once here or
on the POS with a one-time setup code, followed by five saved stages (Business, Shop, Tills, Team, Review).
The API repository's `docs/development/guided-shop-setup.md` has the whole workflow (SDK 0.65.0).

Expo / React Native management app for a business's authorized owners and managers. The Commerce API
owns all business rules, authorization, and persistence. This app uses the packed SDK; it is not
a cashier/POS, shopping app, platform super-admin, or visual website layout builder.

**Current local baseline: 2026-12-09, SDK 0.72.0.** Work through SDK 0.69.0 (cash drawer report) is
merged into `main` (PR #24); 0.70.0 (shifts per cashier, business day setting) and 0.72.0 (shop licence: activation key in setup, "activate on the POS" screen, Home notice, Business settings rows) and 0.71.0 (shift number, cash in/out and summary in the drawer report; discount limit and refund approval settings; payroll leave deductions) are local and uncommitted.
New collaborators: read the API repository's
[hand-over guide](https://github.com/Handaal/clothing-commerce-api/blob/feat/pos-pin-provider/docs/platform/handover.md) first. [Current client work](docs/current-client-work.md) describes the recent UI,
workflows, source locations, tests, and known issues. The API repository's
`docs/platform/current-v1-state.md` and `docs/platform/recent-work.md` are the cross-repository
implementation snapshot. [Earlier delivery notes](docs/history/readme-before-2026-12-02.md)
preserve historical phase scope; their old deferrals and SDK pins are not current limitations.

## Current workflows

| Area            | Current behavior                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Home/navigation | Today signals, owner overview, overdue balances, order/stock badges, grouped global search               |
| Catalog         | Create/edit/lifecycle, variants/options/prices, photos, publication, categories, collections, vendors    |
| Inventory       | Location balances, receive/adjust/transfer, new-stock workflow, business low-stock threshold             |
| Orders          | Read/filter/detail, authorized fulfillment/cancellation and online COD collection                        |
| Returns         | Eligibility, return creation/history and permitted refund settlement; public requests handled separately |
| Customers       | Details/history, installment balances, paydowns with method, promised dates/reminders                    |
| Suppliers       | Supplier records, receipts/purchases, money owed, payments and follow-up                                 |
| Staff           | Staff without sign-in or POS PIN accounts, compensation, role/scope assignment, attendance/payroll       |
| Website         | Catalog publication, sales/promotions, hero product/images, site text, delivery, requests and sign-ups   |
| Reporting       | Summary/domain reports, profitability, insights, sales per day, cash drawer by shift and CSV exports     |
| Settings        | Existing business/brand/branch/location/register, return/storefront and device configuration             |

Mutations are capability-gated UX and always reauthorized by the server. A read-only account keeps
the appropriate read views. Fulfillment/COD collection and return/refund management are existing
management operations; the older read-only phase description no longer defines the app.
New staff are not created by entering email: use staff without sign-in or a POS username/PIN account,
with salary/compensation saved through the current workflow.

## Authentication and SDK

Sign-in uses the platform's own accounts (ADR-045): username + password, an opaque session token kept in
SecureStore on phones (`sessionStorage` on web), and a recovery code for a forgotten password. There is no
Clerk. `SessionProvider` bootstraps `getMyTenants`,
selects/revalidates the business, loads `getContext`, and supplies a stable tenant-scoped SDK client.
No client visibility check replaces API authorization, and no server secret or direct Supabase
business-table access belongs in this repository.

- SDK: `file:vendor/shifted-clothing-commerce-sdk-0.72.0.tgz`.
- The exact SHA-256 is frozen in `src/sdk-artifact.test.ts` and verified against the vendored file.
- `src/sdk-artifact.test.ts` checks the pinned artifact. A standalone checkout installs without
  importing a sibling API source tree.

```powershell
Get-FileHash vendor/shifted-clothing-commerce-sdk-0.72.0.tgz -Algorithm SHA256
```

## Configuration and startup

Node >= 24 and pnpm 10.33.1 are required. Populate the ignored `.env` from `.env.example` with
public client values:

| Variable                       | Purpose                                                 |
| ------------------------------ | ------------------------------------------------------- |
| `EXPO_PUBLIC_COMMERCE_API_URL` | Required reachable API origin; no mock fallback         |
| `EXPO_PUBLIC_MEDIA_BASE_URL`   | Optional public preview media base                      |
| `EXPO_PUBLIC_STOREFRONT_URL`   | Optional website origin for confirmation/tracking links |

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

For a phone on the same Wi-Fi, set the API/media/website variables to the computer's current LAN
address, not phone `localhost`. Start `pnpm dev --lan --port 8081 --web` and open the advertised
`exp://<PC-IP>:8081` address in Expo Go. The current app uses Expo SDK 58. The API must authorize
the exact admin web origin for CORS; signed-upload storage URLs must also be reachable
from the phone. The API's `docs/development/lan-development.md` is the complete four-component guide.

## UI and source map

English/Arabic layout and System/Light/Dark appearance are persisted. Native motion respects Reduce
Motion. Use semantic colors and `createThemedStyles` rather than hardcoded palette values.

| Concern                      | Files                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| Auth/tenant lifecycle        | `src/auth/`, `src/session/SessionProvider.tsx`, `src/tenant/`                      |
| Persistent navigation        | `src/navigation/ManagementShell.tsx`, `useNavBadges.ts`                            |
| Home/search                  | `src/home/`, `src/search/GlobalSearchScreen.tsx`                                   |
| SDK DTO adapters             | Domain `adapter.ts` files; `src/commerce/` for transport/error/pagination helpers  |
| Shared UI                    | `src/ui/components.tsx`, `theme.ts`, `useTheme.ts`, `DatePicker.tsx`, `charts.tsx` |
| Translations/date formatting | `src/i18n/`                                                                        |
| Website forms                | `src/storefront/`, `src/catalog/device-image-picker.ts`                            |

## Verification

```powershell
pnpm exec expo install --check
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test --maxWorkers=2
pnpm build
pnpm integration:check
```

December 2 evidence: TypeScript and lint passed; the complete unit suite passed **993 tests in
142 files** with two workers. The initial high-concurrency run had two timing-sensitive order-screen
failures. Native-device acceptance, Expo dependency checks, and production export/build were not
rerun in that review; historical phase evidence does not prove a fresh runtime acceptance.

Notification follow-up: badge counts now belong to the active tenant client/access scope and clear
immediately when it changes. Each scope silently baselines its first successful order read; late old
responses cannot update counts or alert. Regression tests cover switches, failed reads, sign-out and
access changes. Global search showing no results after a failed read remains an open issue.

Related stock/order actions now trigger immediate badge rereads after SDK-confirmed success, including
inventory journal recovery. Cached summaries are cleared first and older in-flight results cannot
restore stale counts. See [badge refresh](docs/badge-refresh.md) for the action map and fallback polling.

After these follow-ups, the full suite passes **1,016 tests in 145 files**; TypeScript, lint and web
export also pass. The Expo compatibility check flags five existing dependency-version mismatches;
see [current client work](docs/current-client-work.md) for the recorded versions.

## Troubleshooting and limits

- Missing API/key values produce explicit configuration errors; do not substitute fake data.
- After changing LAN addresses, restart Metro so public environment values are rebuilt.
- For stale Metro cache/unknown modules, restart this app with `--clear`.
- Typed routes are generated in ignored `.expo/types/router.d.ts`. Regenerate with Expo after a
  route change; do not disable typed routes or commit the generated file.
- CSV export downloads in web or opens the native share sheet through `expo-file-system` and
  `expo-sharing`. This is not a PDF/Excel report generator.
- POS checkout, local offline sales, tax/fiscal processing, payment-provider integration, visual
  layout authoring, and historical COGS are outside this app's implemented scope.

Domain/phase design and historical acceptance are indexed under `docs/`. Read
[current client work](docs/current-client-work.md) before treating an older phase restriction as
the present feature set.
