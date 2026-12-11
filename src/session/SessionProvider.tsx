import type {
  CommerceClient,
  TenantCommerceClient,
  TokenProvider,
  AccountLoginRequest,
  AccountRecoverRequest,
  CreateBusinessInput,
  InstallationSetup,
  LicenseStatus,
} from "@shifted/clothing-commerce-sdk";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { createDeviceSessionStore, type SessionStore } from "../auth/session-store";
import { createConfiguredCommerceClient } from "../commerce/client";
import { classifyCommerceError } from "../commerce/errors";
import { bootstrapTenants, loadTenantContext, persistTenantSelection } from "../tenant/bootstrap";
import { createSecureTenantStorage } from "../tenant/secure-storage";
import type { TenantStorage } from "../tenant/storage";
import { initialSessionState, sessionReducer, type SessionState } from "./reducer";
import { runSignOutTasks } from "./sign-out-tasks";

export interface SessionContextValue {
  state: SessionState;
  /** Choose a tenant from the multi-tenant selector. */
  selectTenant: (tenantId: string) => void;
  /** Re-run the authenticated bootstrap (e.g. after a transient error). */
  reload: () => void;
  /** Cancel this device's session and clear all local tenant/session state. */
  signOut: () => Promise<void>;
  /**
   * The single Commerce client, scoped to a resolved tenant. Screens pass the `tenantId` from the
   * resolved session state; the SDK owns the `X-Tenant-Id` header and the server remains the sole
   * authority on what that tenant may read. The returned client is stable per tenant so it is safe
   * to use directly in effect/callback dependencies.
   */
  getTenantClient: (tenantId: string) => TenantCommerceClient;
  /** Rejects with the SDK error when the details are wrong; on success the app opens. */
  signIn: (input: AccountLoginRequest) => Promise<void>;
  recoverAccount: (input: AccountRecoverRequest) => Promise<void>;
  /** Public: whether this installation still needs its one-time setup. */
  getInstallationSetup: () => Promise<InstallationSetup>;
  /** SDK 0.72, public: whether the shop is activated, its end date, and the machine code. */
  getLicenseStatus: () => Promise<LicenseStatus>;
  /**
   * Creates the business and signs its owner in on this device. Safe to repeat with the same key and
   * details. The app stays on the setup screen (so the recovery code can be read) until `reload`.
   */
  createBusiness: (input: CreateBusinessInput) => Promise<{ recoveryCode: string | null }>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export interface SessionProviderProps {
  children: ReactNode;
  /** Test seam: inject an alternate tenant storage. Defaults to secure device storage. */
  storage?: TenantStorage;
  /** Test seam: inject where the sign-in is kept. Defaults to the device keychain. */
  sessionStore?: SessionStore;
}

export function SessionProvider({
  children,
  storage: injectedStorage,
  sessionStore: injectedSessionStore,
}: SessionProviderProps) {
  const [state, dispatch] = useReducer(sessionReducer, initialSessionState);
  const [reloadNonce, setReloadNonce] = useState(0);

  const storage = useMemo(() => injectedStorage ?? createSecureTenantStorage(), [injectedStorage]);

  const sessionStore = useMemo(
    () => injectedSessionStore ?? createDeviceSessionStore(),
    [injectedSessionStore],
  );

  // undefined: the saved sign-in has not been read yet. Kept in a ref so the token provider, and therefore
  // the Commerce client, stays the same object for the app's lifetime.
  const tokenRef = useRef<string | null | undefined>(undefined);
  const tokenProvider = useCallback<TokenProvider>(async () => tokenRef.current ?? null, []);

  const tenantClientsRef = useRef(new Map<string, TenantCommerceClient>());
  const forget = useCallback(async () => {
    tokenRef.current = null;
    // Reads are cached per tenant client; the next person on this phone must not see them.
    tenantClientsRef.current.clear();
    dispatch({ type: "signed-out" });
    await Promise.all([sessionStore.clear(), storage.clearSelectedTenantId()]);
  }, [sessionStore, storage]);

  // An expired or cancelled session returns to sign-in. A late answer to an older token is ignored.
  const onUnauthorized = useCallback(
    (authorization: string) => {
      if (tokenRef.current && authorization === `Bearer ${tokenRef.current}`) void forget();
    },
    [forget],
  );

  // Single, stable Commerce client, built lazily on first use and cached for the app lifetime.
  // Construction happens inside effects (never during render) because it reads the token ref;
  // `tokenProvider` never changes identity, so the client is created exactly once. Construction
  // throws if the API URL is missing — callers translate that into a failed session state.
  const clientRef = useRef<CommerceClient | null>(null);
  const ensureClient = useCallback((): CommerceClient => {
    if (clientRef.current === null) {
      clientRef.current = createConfiguredCommerceClient({
        getToken: tokenProvider,
        onUnauthorized,
      });
    }
    return clientRef.current;
  }, [tokenProvider, onUnauthorized]);

  // `withTenant` returns a fresh immutable client on every call, so we memoise one tenant-scoped
  // client per tenantId. This gives screens a referentially stable client they can pass straight
  // into hook dependencies without retriggering fetches on every render.
  const getTenantClient = useCallback(
    (tenantId: string): TenantCommerceClient => {
      const cache = tenantClientsRef.current;
      const existing = cache.get(tenantId);
      if (existing) return existing;
      const scoped = ensureClient().withTenant(tenantId);
      cache.set(tenantId, scoped);
      return scoped;
    },
    [ensureClient],
  );

  // Bootstrap: read the saved sign-in once, then open its business.
  useEffect(() => {
    let active = true;
    let client: CommerceClient;
    try {
      client = ensureClient();
    } catch (error) {
      dispatch({ type: "failed", error: { kind: "unknown", message: (error as Error).message } });
      return;
    }

    void (async () => {
      try {
        if (tokenRef.current === undefined) {
          const saved = await sessionStore.read();
          // Signing in while the read was still running wins.
          if (tokenRef.current === undefined) tokenRef.current = saved;
        }
        if (!active) return;
        if (!tokenRef.current) {
          dispatch({ type: "signed-out" });
          return;
        }
        dispatch({ type: "bootstrap-start" });
        const resolution = await bootstrapTenants({ client, storage });
        if (active) dispatch({ type: "resolved", resolution });
      } catch (error) {
        if (active && tokenRef.current)
          dispatch({ type: "failed", error: classifyCommerceError(error) });
      }
    })();
    return () => {
      active = false;
    };
    // Keyed on the explicit reload nonce, NOT on `state`, so our own dispatches never retrigger this effect.
    // Everything else here is referentially stable.
  }, [ensureClient, storage, sessionStore, reloadNonce]);

  // Load /me/context once a tenant is resolved.
  useEffect(() => {
    if (state.phase !== "loading-context") return;
    const { tenantId, tenants } = state;
    let active = true;
    void (async () => {
      try {
        const context = await loadTenantContext(ensureClient(), tenantId);
        if (active) dispatch({ type: "context-loaded", tenantId, tenants, context });
      } catch (error) {
        if (active && tokenRef.current)
          dispatch({ type: "failed", error: classifyCommerceError(error) });
      }
    })();
    return () => {
      active = false;
    };
  }, [state, ensureClient]);

  const selectTenant = useCallback(
    (tenantId: string) => {
      if (state.phase !== "choosing") return;
      const { tenants } = state;
      void persistTenantSelection(storage, tenantId);
      dispatch({ type: "context-loading", tenantId, tenants });
    },
    [state, storage],
  );

  const reload = useCallback(() => setReloadNonce((n) => n + 1), []);
  const getInstallationSetup = useCallback(
    async () => ensureClient().getInstallationSetup(),
    [ensureClient],
  );
  const getLicenseStatus = useCallback(
    async () => ensureClient().getLicenseStatus(),
    [ensureClient],
  );
  const openSession = useCallback(
    async (input: AccountLoginRequest) => {
      const session = await ensureClient().login(input);
      tokenRef.current = session.accessToken;
      await sessionStore.write(session.accessToken);
      return session;
    },
    [ensureClient, sessionStore],
  );
  const signIn = useCallback(
    async (input: AccountLoginRequest) => {
      await openSession(input);
      reload();
    },
    [openSession, reload],
  );
  const recoverAccount = useCallback(
    async (input: AccountRecoverRequest) => {
      await ensureClient().recoverAccount(input);
    },
    [ensureClient],
  );
  const createBusiness = useCallback(
    async (input: CreateBusinessInput) => {
      await ensureClient().createBusiness(input);
      const session = await openSession({ username: input.username, password: input.password });
      try {
        const { recoveryCode } = await ensureClient()
          .withTenant(session.account.tenantId)
          .createRecoveryCode({ password: input.password });
        return { recoveryCode };
      } catch {
        // The business exists and the owner is signed in; they can make a code later under My sign-in.
        return { recoveryCode: null };
      }
    },
    [ensureClient, openSession],
  );

  const signOut = useCallback(async () => {
    await runSignOutTasks();
    try {
      await ensureClient().logout();
    } catch {
      // Offline: this device still forgets the session, and the server ends it when it expires.
    }
    await forget();
  }, [ensureClient, forget]);

  const value = useMemo<SessionContextValue>(
    () => ({
      state,
      selectTenant,
      reload,
      signOut,
      getTenantClient,
      signIn,
      recoverAccount,
      getInstallationSetup,
      getLicenseStatus,
      createBusiness,
    }),
    [
      state,
      selectTenant,
      reload,
      signOut,
      getTenantClient,
      signIn,
      recoverAccount,
      getInstallationSetup,
      getLicenseStatus,
      createBusiness,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (value === null) {
    throw new Error("useSession must be used within a SessionProvider");
  }
  return value;
}
