import { describe, expect, it, vi } from "vitest";

import { contactActions } from "./contact";

const t = (key: "contact.call" | "contact.whatsApp") =>
  key === "contact.call" ? "Call" : "WhatsApp";

describe("contactActions", () => {
  it("offers Call and WhatsApp for a phone and opens the right links", () => {
    const openUrl = vi.fn<(url: string) => Promise<unknown>>(async () => undefined);
    const actions = contactActions("+20 101 234 5678", t, openUrl);
    expect(actions.map((action) => action.key)).toEqual(["call", "whatsapp"]);
    actions[0]!.onPress();
    expect(openUrl).toHaveBeenCalledWith("tel:+201012345678");
    actions[1]!.onPress();
    expect(String(openUrl.mock.calls[1]?.[0])).toMatch(/wa\.me|whatsapp/);
  });

  it("offers nothing without a phone", () => {
    expect(contactActions(null, t)).toEqual([]);
    expect(contactActions("", t)).toEqual([]);
  });
});
