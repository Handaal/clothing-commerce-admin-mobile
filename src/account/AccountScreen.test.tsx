// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountScreen } from "./AccountScreen";

vi.mock("expo-crypto", () => ({ randomUUID: () => "uuid" }));

afterEach(() => cleanup());

const makeClient = () => ({
  changePassword: vi.fn(),
  createRecoveryCode: vi.fn(),
  setPosLoginPin: vi.fn().mockResolvedValue({}),
});
const fill = (pin: string, again: string) => {
  fireEvent.change(screen.getByTestId("account-pin"), { target: { value: pin } });
  fireEvent.change(screen.getByTestId("account-pin-again"), { target: { value: again } });
  fireEvent.click(screen.getByTestId("account-save-pin"));
};

describe("AccountScreen till PIN", () => {
  it("changes the person's own PIN, after checking it", async () => {
    const client = makeClient();
    render(
      <AccountScreen
        client={client}
        pinMembershipId="me"
        generateKey={() => "K1"}
        onBack={() => undefined}
      />,
    );
    fill("12", "12");
    expect(await screen.findByText("Use digits only, at least 4.")).toBeTruthy();
    fill("482193", "482194");
    expect(await screen.findByText("The two PINs are not the same.")).toBeTruthy();
    expect(client.setPosLoginPin).not.toHaveBeenCalled();
    fill("482193", "482193");
    expect(await screen.findByText("PIN changed. Use the new one on the POS.")).toBeTruthy();
    expect(client.setPosLoginPin).toHaveBeenCalledExactlyOnceWith({
      membershipId: "me",
      pin: "482193",
      idempotencyKey: "K1",
    });
  });

  it("offers no PIN change to someone who cannot manage staff", () => {
    render(<AccountScreen client={makeClient()} onBack={() => undefined} />);
    expect(screen.queryByTestId("account-pin")).toBeNull();
  });
});
