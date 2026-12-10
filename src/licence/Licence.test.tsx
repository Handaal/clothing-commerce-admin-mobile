// @vitest-environment jsdom
import type { LicenseStatus } from "@shifted/clothing-commerce-sdk";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const licence = vi.hoisted(() => {
  const state = { status: null as unknown };
  // Stable, like the real session's: a new function each render would refetch forever.
  const session = { getLicenseStatus: async () => state.status };
  return { state, session };
});
vi.mock("../session/SessionProvider", () => ({ useSession: () => licence.session }));

import { LicenceNotice, NotActivatedScreen } from "./Licence";

const base: LicenseStatus = {
  activated: true,
  machineCode: "AB12C-DE34F-GH56I-JK78L",
  licensedTo: "Zee Store",
  expiresAt: null,
  expired: false,
  renewSoon: false,
  daysLeft: null,
};

afterEach(cleanup);

describe("licence on Admin Mobile", () => {
  it("shows no notice with no end date", async () => {
    licence.state.status = base;
    render(<LicenceNotice />);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId("licence-notice")).toBeNull();
  });
  it("warns in the last week and says read-only once ended", async () => {
    licence.state.status = {
      ...base,
      expiresAt: "2026-12-14T00:00:00Z",
      renewSoon: true,
      daysLeft: 5,
    };
    render(<LicenceNotice />);
    expect((await screen.findByTestId("licence-notice")).textContent).toMatch(/5 day/);
    cleanup();
    licence.state.status = { ...base, expiresAt: "2026-12-01T00:00:00Z", expired: true };
    render(<LicenceNotice />);
    expect((await screen.findByTestId("licence-notice")).textContent).toMatch(/read-only/);
  });
  it("tells a signed-out owner to activate on the POS, with the machine code", () => {
    render(<NotActivatedScreen status={{ ...base, activated: false }} onRetry={vi.fn()} />);
    expect(screen.getByText(/not activated/)).toBeTruthy();
    expect(screen.getByTestId("licence-gate-code").textContent).toContain(
      "AB12C-DE34F-GH56I-JK78L",
    );
  });
});
