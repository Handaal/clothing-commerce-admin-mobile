# Navigation badge refresh

Stock/order badges reflect authoritative reads for the active tenant client. They refresh immediately
after a related action is confirmed by the SDK, once the fresh summary read completes. The app does
not wait for a timer or subtract a guessed count from the displayed badge.

## Confirmed actions and affected summaries

| Action                                                    | Stock   | Waiting orders |
| --------------------------------------------------------- | ------- | -------------- |
| Receive, adjust, transfer inventory                       | Refresh | —              |
| Record a supplier purchase/receipt                        | Refresh | —              |
| Archive/reactivate a product                              | Refresh | —              |
| Save business settings, including the low-stock threshold | Refresh | —              |
| Fulfill or cancel an order                                | Refresh | Refresh        |
| Create a canonical return                                 | Refresh | Refresh        |
| Collect order payment or settle a refund                  | —       | Refresh        |

These are existing SDK operations, not new API routes. The shared client construction observes their
validated success, covering screens, domain adapters and durable inventory recovery without requiring
each button to remember a badge callback. HTTP failures and invalid success responses do not emit a
confirmed-change event. A broken presentation subscriber cannot turn an accepted write into a
reported mutation failure or change its idempotency key.

## Data flow and boundaries

1. An existing screen calls the stable tenant client from `SessionProvider`.
2. `src/commerce/observe-client.ts` awaits the original SDK method without changing arguments/results.
3. `changes.ts` clears that client's cached reads and notifies only its subscribers.
4. `src/navigation/useNavBadges.ts` immediately rereads the affected summary.
5. Per-domain request sequences reject older responses that arrive after the new read.

Subscriptions and snapshots are scoped to the active client/read capabilities. A business switch,
sign-out or capability reset hides old counts immediately and establishes a silent initial
order baseline. Existing orders do not become new-order alerts. Later change events retain that
baseline, so refreshing after fulfillment does not pretend every remaining order is new.

`src/commerce/read-cache.ts` owns the shared 20-second read cache. Background polling uses silent cache
clearing to avoid recursively publishing refresh events; explicit Home refresh also notifies badges.
Changes clear cache before listeners read, so a still-valid pre-action cache cannot keep the old count.

Foreground return refreshes both badges. Timers remain fallback discovery for changes made by another
app/device: one minute for orders, five minutes for stock. There is no new cross-device push/SSE service.
If a refresh fails, keep the last confirmed count for this business and retry on the next trigger;
do not fabricate a successful decrement.

## Why a count may legitimately stay the same

Stock attention counts low/out-of-stock inventory rows (variant at location), excluding products
known to be archived. An updated row stops counting only when its on-hand quantity exceeds the
business's low-stock threshold. Raising a row from 1 to 4 with threshold 5 still leaves it low.
Several sizes or locations of one product can contribute several rows.

## Verification

`src/navigation/useNavBadges.integration.test.tsx` uses the actual configured SDK, read cache and
badge hook with controlled API responses: it starts at three low rows, keeps three while receipt
confirmation is pending, then becomes two after confirmation without advancing the clock.

`useNavBadges.test.tsx` covers immediate stock/order refreshes, reversed response completion,
tenant isolation and the existing scope/baseline cases. `src/commerce/client.test.ts` covers validated
success, rejected/malformed responses, cache invalidation, tenant/idempotency headers and read-only
calls. `changes.test.ts` covers explicit refresh and subscription cleanup.

```powershell
pnpm exec vitest run src/navigation/useNavBadges.integration.test.tsx src/navigation/useNavBadges.test.tsx src/commerce/client.test.ts src/commerce/changes.test.ts --maxWorkers=2
```

These are local SDK/component tests, not live database or phone acceptance. See [current client
work](current-client-work.md) for the latest complete suite/build results and existing dependency warnings.
