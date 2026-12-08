import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

const launchImageLibraryAsync = vi.fn();
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: (...args: unknown[]) => launchImageLibraryAsync(...args),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
}));

import { contentTypeFor, deviceImagePicker, nativeImagePicker } from "./device-image-picker";
import { UnsupportedImageError } from "./media";

describe("device image picker", () => {
  it("uses the gallery picker on phones", () => {
    expect(deviceImagePicker).toBe(nativeImagePicker);
  });

  it("takes the type from the picker's MIME when present", () => {
    expect(contentTypeFor("image/png", "photo.jpg")).toBe("image/png");
  });

  it("falls back to the file extension when the MIME is missing (Android)", () => {
    expect(contentTypeFor(undefined, "file:///data/cache/IMG_0042.JPEG")).toBe("image/jpeg");
    expect(contentTypeFor(null, "shot.webp?x=1")).toBe("image/webp");
  });

  it("returns nothing when the gallery is cancelled", async () => {
    launchImageLibraryAsync.mockResolvedValue({ canceled: true, assets: null });
    await expect(nativeImagePicker()).resolves.toBeNull();
  });

  it("raises UnsupportedImageError for a photo type the catalog does not accept", async () => {
    launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///x/IMG_1.HEIC", mimeType: "image/heic", fileName: "IMG_1.HEIC" }],
    });
    await expect(nativeImagePicker()).rejects.toBeInstanceOf(UnsupportedImageError);
  });

  it("rejects types the catalog does not accept", () => {
    expect(contentTypeFor("image/heic", "IMG_1.HEIC")).toBeNull();
    expect(contentTypeFor(undefined, "notes.txt")).toBeNull();
  });
});
