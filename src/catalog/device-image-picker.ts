import { Platform } from "react-native";

import {
  toImageContentType,
  UnsupportedImageError,
  webImagePicker,
  type ImagePicker,
  type ImageContentType,
} from "./media";

const EXTENSION_TYPES: Record<string, ImageContentType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

/** Resolve the image type from the picker's MIME, falling back to the file extension (Android can omit it). */
export function contentTypeFor(
  mimeType: string | null | undefined,
  nameOrUri: string | null | undefined,
): ImageContentType | null {
  const fromMime = toImageContentType(mimeType);
  if (fromMime) return fromMime;
  const extension = (nameOrUri ?? "").split("?")[0]?.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_TYPES[extension] ?? null;
}

/**
 * Phone gallery picker (Expo Go / native builds) via expo-image-picker. The module is loaded on demand so
 * web bundles and unit tests never evaluate native code. The system photo picker needs no media-library
 * permission prompt. iOS photos (often HEIC) are re-encoded to a compatible JPEG.
 */
export const nativeImagePicker: ImagePicker = async () => {
  const ImagePicker = await import("expo-image-picker");
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: false,
    quality: 0.85,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  const contentType = contentTypeFor(asset.mimeType, asset.fileName ?? asset.uri);
  if (!contentType) throw new UnsupportedImageError(asset.mimeType ?? null);
  // React Native's fetch reads a local file:// URI into a Blob, which the signed-URL PUT accepts.
  const body = await (await fetch(asset.uri)).blob();
  return {
    body,
    contentType,
    ...(asset.fileName ? { fileName: asset.fileName } : {}),
    previewUri: asset.uri,
  };
};

/** The default picker for this device: the browser file dialog on web, the photo gallery on phones. */
export const deviceImagePicker: ImagePicker =
  Platform.OS === "web" ? webImagePicker : nativeImagePicker;
