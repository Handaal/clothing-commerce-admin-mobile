import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

const launchImageLibraryAsync = vi.fn();
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: (...args: unknown[]) => launchImageLibraryAsync(...args),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: "compatible" },
}));

const readFile = vi.fn();
vi.mock("expo-file-system", () => ({
  File: class {
    constructor(readonly uri: string) {}
    arrayBuffer = () => readFile(this.uri);
  },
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

  it("reads the chosen photo from its file, never through fetch", async () => {
    // The path Expo Go gives on Android; fetch answers "File not found" for it.
    const uri = "file:///data/cache/%2540owner%252Fcommerce-admin/ImagePicker/1.jpeg";
    const photo = new Uint8Array([0xff, 0xd8, 0xff]).buffer;
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    readFile.mockResolvedValue(photo);
    launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri, mimeType: "image/jpeg", fileName: "IMG_1.jpg" }],
    });
    await expect(nativeImagePicker()).resolves.toEqual({
      body: photo,
      contentType: "image/jpeg",
      fileName: "IMG_1.jpg",
      previewUri: uri,
    });
    expect(readFile).toHaveBeenCalledWith(uri);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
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
