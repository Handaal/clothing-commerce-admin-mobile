// Public runtime configuration embedded into the Admin Mobile bundle.
//
// Only EXPO_PUBLIC_* values are read here. These are compiled into the client and are NOT secrets.
// Server secrets (service-role keys, the setup code, signing secrets) must never be read
// by the mobile app and must never use the EXPO_PUBLIC_ prefix.

/**
 * The Commerce API base URL the SDK talks to.
 *
 * There is intentionally no localhost/mock fallback: a missing URL fails loudly so the app can never
 * silently serve fake or local data in place of the authoritative Commerce API.
 */
export function getCommerceApiBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_COMMERCE_API_URL?.trim();
  if (!value) {
    throw new Error(
      "EXPO_PUBLIC_COMMERCE_API_URL is not configured. Admin Mobile will not start without a real " +
        "Commerce API URL and never falls back to mock or local data. Set it in your .env file.",
    );
  }
  return value;
}

/**
 * Optional public object-storage base (e.g. "https://<project>.supabase.co/storage/v1/object/public"),
 * used only to PREVIEW already-saved images such as the storefront hero. Unset → the editor shows the
 * stored path instead of a thumbnail. Same value as the Storefront's STOREFRONT_MEDIA_BASE_URL.
 */
export function getPublicMediaBaseUrl(): string | undefined {
  return process.env.EXPO_PUBLIC_MEDIA_BASE_URL?.trim().replace(/\/$/, "") || undefined;
}

/**
 * Optional public website address (e.g. "https://zee-store.com"). When set, order confirmation messages
 * include the website's tracking page ("<url>/track?order=<number>"). Unset → no link in the message.
 */
export function getStorefrontPublicUrl(): string | undefined {
  const value = process.env.EXPO_PUBLIC_STOREFRONT_URL?.trim().replace(/\/$/, "");
  return value && /^https?:\/\//u.test(value) ? value : undefined;
}
