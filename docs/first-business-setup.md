# First-business setup

An installation has exactly one business, and it can be created here or on the POS
([ADR-045](../../clothing-commerce-api/docs/decisions/ADR-045-own-accounts-and-one-time-setup.md) in the API
repository). There is no Clerk: accounts belong to the platform.

## What the owner sees

Before anyone is signed in the app asks `getInstallationSetup()`:

- **`new`**: the setup screen. Stage 1 asks for the one-time setup code, the business name and phone (more
  details are optional; the region is fixed at Egypt · EGP · Cairo time). Next comes the owner's account:
  name, username, a password for this app and a PIN for the tills. **Create my business** creates it, signs
  the owner in and shows the recovery code once; the owner ticks that it is written down and continues.
- **`in_progress`**: sign-in, with a note that the business exists. Signing in as the owner continues setup
  at the first unfinished stage, even if the POS did the earlier ones.
- **`completed`**: the normal sign-in.

The five stages (Business, Shop, Tills, Team, Review) are drawn as one horizontal line that fits a phone
without scrolling. Every stage is saved on the server. If the POS saved a newer version first, the app says
it was changed on another device and reloads. Finishing is permanent; afterwards use Settings. Stock is
added after setup. The website links itself to the business within a minute of finishing.

## Where it lives

| Piece                         | Source                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| Signed-out, sign-in, recovery | `src/ui/SignInScreen.tsx`                                                                         |
| Session, token storage        | `src/session/SessionProvider.tsx`, `src/auth/session-store.ts`                                    |
| Create the business           | `src/onboarding/BusinessSetupScreen.tsx`, `RecoveryCode.tsx`                                      |
| Stages and progress line      | `src/onboarding/ShopSetupWizard.tsx`, `SetupStages.tsx`, `TeamStage.tsx`, `SetupProgressLine.tsx` |
| Team accounts                 | `src/staff/team-account.ts` (`createTeamAccount`, `pickGuidedSetupRole`)                          |
| My sign-in (password, code)   | `src/account/AccountScreen.tsx` (More › My sign-in)                                               |
| English/Arabic text           | `src/onboarding/messages.ts`                                                                      |

Uncertain failures repeat the same request with the same idempotency key, so a business or a person is
never created twice. A wrong setup code can be corrected; a 409 `BUSINESS_SETUP_COMPLETED` sends the owner
to sign in. A 401 on any request returns to sign-in.

## Checks

TypeScript, ESLint and `pnpm test` (unit and screen tests cover creation, retries, the recovery code,
resume, stale saves and Arabic text). Run against a new empty local database:
`.runtime/database.ps1 -Action stop`, then `node .runtime/new-empty-database.mjs` from the Zee root. The
setup code is in `.runtime/SETUP-CODE.txt`. Never reset the archived database.
