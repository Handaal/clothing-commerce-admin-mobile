import {
  createCommerceClient,
  type CommerceClient,
  type TokenProvider,
} from "@shifted/clothing-commerce-sdk";

import { ADMIN_MOBILE_CLIENT } from "../config/client-metadata";
import { getCommerceApiBaseUrl } from "../config/env";
import { observeTenantClient } from "./observe-client";

export interface ConfiguredCommerceClientParams {
  /**
   * Returns the current sign-in token, or null when signed out. The SDK never sees where it is kept.
   */
  getToken: TokenProvider;
  /** Called when the service no longer accepts the token a request was sent with. */
  onUnauthorized?: (authorization: string) => void;
  /** Override for tests only. Production resolves the URL from EXPO_PUBLIC_COMMERCE_API_URL. */
  baseUrl?: string;
  /** Override for tests only. */
  fetch?: typeof globalThis.fetch;
}

/**
 * Builds the single Commerce SDK client for the app. This is the ONLY place a Commerce client is
 * constructed — there is no hand-rolled fetch client duplicating the SDK, and Authorization,
 * X-Client-*, and X-Tenant-Id headers are all owned by the SDK.
 */
export function createConfiguredCommerceClient({
  getToken,
  onUnauthorized,
  baseUrl,
  fetch,
}: ConfiguredCommerceClientParams): CommerceClient {
  const client = createCommerceClient({
    baseUrl: baseUrl ?? getCommerceApiBaseUrl(),
    client: ADMIN_MOBILE_CLIENT,
    getToken,
    fetch: onUnauthorized
      ? async (input, init) => {
          const response = await (fetch ?? globalThis.fetch)(input, init);
          const authorization =
            response.status === 401 ? new Headers(init?.headers).get("Authorization") : null;
          if (authorization) onUnauthorized(authorization);
          return response;
        }
      : fetch,
  });
  return {
    ...client,
    withTenant: (tenantId) => observeTenantClient(client.withTenant(tenantId)),
  };
}
