// @vitest-environment jsdom
import { ApiHttpError, ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import { SignedOutScreen } from "../ui/SignInScreen";

const mocks = vi.hoisted(() => ({
  phase: vi.fn(),
  create: vi.fn(),
  reload: vi.fn(),
  signIn: vi.fn(),
  recover: vi.fn(),
}));
vi.mock("../session/SessionProvider", () => {
  const session = {
    getInstallationSetup: mocks.phase,
    getLicenseStatus: async () => ({
      activated: true,
      machineCode: "AB12C-DE34F-GH56I-JK78L",
      licensedTo: null,
      expiresAt: null,
      expired: false,
      renewSoon: false,
      daysLeft: null,
    }),
    createBusiness: mocks.create,
    reload: mocks.reload,
    signIn: mocks.signIn,
    recoverAccount: mocks.recover,
  };
  return { useSession: () => session };
});
vi.mock("../ui/LanguageToggle", () => ({ LanguageToggle: () => null }));
vi.mock("../inventory/idempotency", () => ({ secureIdempotencyKey: () => "same-key" }));

const type = (id: string, value: string) =>
  fireEvent.change(screen.getByTestId(id), { target: { value } });
const press = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
  mocks.phase.mockResolvedValue({ phase: "new" });
  mocks.create.mockResolvedValue({ recoveryCode: "AAAA-BBBB" });
  mocks.signIn.mockResolvedValue(undefined);
  mocks.recover.mockResolvedValue(undefined);
});
afterEach(cleanup);

async function fill() {
  await screen.findByTestId("setup-activationKey");
  type("setup-activationKey", "payload.signature");
  type("setup-businessName", "My shop");
  press("setup-next");
  type("setup-ownerName", "Shop Owner");
  type("setup-username", "Owner");
  type("setup-password", "a good long one");
  type("setup-passwordAgain", "a good long one");
  type("setup-pin", "2468");
  type("setup-pinAgain", "2468");
}

describe("one-time business setup", () => {
  it("creates the business and its owner, then waits until the recovery code is written down", async () => {
    render(<SignedOutScreen />);
    await fill();
    press("setup-create");
    expect((await screen.findByTestId("recovery-code")).textContent).toBe("AAAA-BBBB");
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        activationKey: "payload.signature",
        businessName: "My shop",
        currency: "EGP",
        countryCode: "EG",
        timezone: "Africa/Cairo",
        username: "owner",
        pin: "2468",
        idempotencyKey: "same-key",
      }),
    );
    expect(mocks.create.mock.calls[0]![0]).not.toHaveProperty("passwordAgain");
    press("setup-after-code");
    expect(mocks.reload).not.toHaveBeenCalled();
    press("setup-code-saved");
    press("setup-after-code");
    expect(mocks.reload).toHaveBeenCalledOnce();
  });

  it("checks both pages before sending anything", async () => {
    render(<SignedOutScreen />);
    await screen.findByTestId("setup-next");
    press("setup-next");
    expect(screen.getByTestId("setup-businessName-error")).toBeTruthy();
    await fill();
    type("setup-password", "owner-password");
    type("setup-pinAgain", "1111");
    press("setup-create");
    expect(screen.getByTestId("setup-password-error")).toBeTruthy();
    expect(screen.getByTestId("setup-pinAgain-error")).toBeTruthy();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("repeats an uncertain request unchanged, and lets a wrong code be corrected", async () => {
    mocks.create
      .mockRejectedValueOnce(new ApiNetworkError("offline"))
      .mockRejectedValueOnce(
        new ApiHttpError("no", 403, "INVALID_ACTIVATION_KEY", null, undefined),
      );
    render(<SignedOutScreen />);
    await fill();
    press("setup-create");
    fireEvent.click(await screen.findByTestId("setup-retry"));
    await screen.findByText(/not valid for this computer/);
    expect(mocks.create.mock.calls[1]).toEqual(mocks.create.mock.calls[0]);
    press("setup-edit");
    expect((screen.getByTestId("setup-activationKey") as HTMLInputElement).value).toBe(
      "payload.signature",
    );
  });

  it("never offers setup once a business exists or while the service can't be reached", async () => {
    mocks.phase.mockResolvedValue({ phase: "in_progress" });
    render(<SignedOutScreen />);
    await screen.findByTestId("sign-in-continue-setup");
    cleanup();
    mocks.phase.mockRejectedValue(new ApiNetworkError("offline"));
    render(<SignedOutScreen />);
    await screen.findByTestId("sign-in-submit");
    expect(screen.queryByTestId("setup-next")).toBeNull();
  });
});

describe("sign in", () => {
  beforeEach(() => mocks.phase.mockResolvedValue({ phase: "completed" }));

  it("signs in with the normalized username and explains a lock", async () => {
    render(<SignedOutScreen />);
    await screen.findByTestId("sign-in-username");
    type("sign-in-username", " Owner ");
    type("sign-in-password", "a good long one");
    press("sign-in-submit");
    await waitFor(() =>
      expect(mocks.signIn).toHaveBeenCalledWith({ username: "owner", password: "a good long one" }),
    );
    mocks.signIn.mockRejectedValueOnce(
      new ApiHttpError("x", 429, "ACCOUNT_LOCKED", null, undefined),
    );
    await waitFor(() => expect(screen.getByText("Sign in")).toBeTruthy());
    press("sign-in-submit");
    await screen.findByText(/Too many wrong tries/);
  });

  it("sets a new password with the recovery code and returns to sign in", async () => {
    render(<SignedOutScreen />);
    await screen.findByTestId("sign-in-switch");
    press("sign-in-switch");
    type("sign-in-username", "owner");
    type("sign-in-recovery-code", "aaaa bbbb");
    type("sign-in-password", "another good one");
    press("sign-in-submit");
    await screen.findByText(/Your password is changed/);
    expect(mocks.recover).toHaveBeenCalledWith({
      username: "owner",
      recoveryCode: "aaaa bbbb",
      newPassword: "another good one",
    });
    expect((screen.getByTestId("sign-in-password") as HTMLInputElement).value).toBe("");
  });
});
