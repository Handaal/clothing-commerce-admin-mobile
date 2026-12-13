import { describe, expect, it } from "vitest";

import { ar, en } from "../i18n/catalog";

describe("describeActivity wording", () => {
  it("has English and Arabic text for every key it names", () => {
    // Resolve Node's fs without adding Node types to the app (same as sdk-artifact.test.ts).
    const { readFileSync } = (
      globalThis as unknown as { process: { getBuiltinModule: (name: string) => unknown } }
    ).process.getBuiltinModule("fs") as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    const source = readFileSync(new URL("./describe-activity.ts", import.meta.url), "utf8");
    const keys = [...source.matchAll(/"((?:act)\.[A-Za-z_.]+)"/g)].map((match) => match[1]!);
    expect(keys.length).toBeGreaterThan(10);
    for (const key of keys) {
      expect(en, key).toHaveProperty([key]);
      expect(ar, key).toHaveProperty([key]);
    }
  });
});
