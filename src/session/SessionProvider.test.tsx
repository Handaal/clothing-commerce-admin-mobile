// @vitest-environment jsdom
import type { MeTenantsResponse } from "@shifted/clothing-commerce-sdk";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MEMBERSHIP_A,
  MEMBERSHIP_B,
  TENANT_A,
  TENANT_B,
  meContext,
  tenant,
} from "../test-support/fixtures";
import { createMemoryTenantStorage, type TenantStorage } from "../tenant/storage";

// Shared, hoisted test doubles. `vi.mock` factories run before the module body, so the spies they
// close over must be created inside `vi.hoisted`.
const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  constructClient: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(async () => ({ ok: true })),
  createBusiness: vi.fn(),
  createRecoveryCode: vi.fn(),
}));

// The Commerce client factory returns a fresh object each call (so we can count constructions) but
// backs it with shared spies (so we can count bootstrap calls regardless of client identity).
vi.mock("../commerce/client", () => ({
  createConfiguredCommerceClient: (opts: unknown) => {
    mocks.constructClient(opts);
    return {
      getMyTenants: mocks.getMyTenants,
      login: mocks.login,
      logout: mocks.logout,
      createBusiness: mocks.createBusiness,
      withTenant: () => ({
        getContext: mocks.getContext,
        createRecoveryCode: mocks.createRecoveryCode,
      }),
    };
  },
}));

// The default (device) storage pulls in expo-secure-store → react-native (Flow), which the test
// bundler cannot parse. Tests always inject storage, so stub this factory to keep it out of the graph.
vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => {
    let value: string | null = null;
    return {
      readSelectedTenantId: async () => value,
      writeSelectedTenantId: async (id: string) => {
        value = id;
      },
      clearSelectedTenantId: async () => {
        value = null;
      },
    };
  },
}));

// Tests inject where the sign-in is kept; the device store needs native modules.
vi.mock("../auth/session-store", () => ({ createDeviceSessionStore: vi.fn() }));

// Imported after the mocks are registered.
import { SessionProvider, useSession } from "./SessionProvider";

let session: ReturnType<typeof useSession>;
let saved: string | null;
const sessionStore = {
  read: async () => saved,
  write: async (token: string) => {
    saved = token;
  },
  clear: async () => {
    saved = null;
  },
};
/** What the real client factory receives: where tokens come from, and what to do when one is refused. */
const clientOptions = () =>
  mocks.constructClient.mock.calls[0]![0] as {
    getToken: () => Promise<string | null>;
    onUnauthorized: (authorization: string) => void;
  };

function Probe() {
  // eslint-disable-next-line react-hooks/globals -- the tests drive the session through its public value
  session = useSession();
  const { state } = session;
  const count =
    state.phase === "choosing" || state.phase === "loading-context" || state.phase === "ready"
      ? `:${state.tenants.length}`
      : "";
  return <span data-testid="phase">{`${state.phase}${count}`}</span>;
}

function renderProvider(storage: TenantStorage) {
  // A fresh element every time: passing the identical element reference makes React bail out of
  // re-rendering, which would hide auth-change driven effects.
  const element = () => (
    <SessionProvider storage={storage} sessionStore={sessionStore}>
      <Probe />
    </SessionProvider>
  );
  const result = render(element());
  const rerender = () => result.rerender(element());
  return { ...result, rerender };
}

const phase = () => screen.getByTestId("phase").textContent;
const flush = () => act(async () => {});

beforeEach(() => {
  vi.clearAllMocks();
  saved = "test-token";
  mocks.login.mockResolvedValue({ accessToken: "new-token", account: { tenantId: TENANT_A } });
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
  mocks.getContext.mockResolvedValue(meContext(TENANT_A));
});

afterEach(() => cleanup());

describe("SessionProvider authenticated bootstrap stability", () => {
  it("bootstraps tenants exactly once on an authenticated render (no update loop)", async () => {
    renderProvider(createMemoryTenantStorage());

    await waitFor(() => expect(phase()).toBe("ready:1"));

    expect(mocks.getMyTenants).toHaveBeenCalledTimes(1);
    expect(mocks.constructClient).toHaveBeenCalledTimes(1);
    expect(await clientOptions().getToken()).toBe("test-token");
  });

  it("the bootstrap-start dispatch alone does not retrigger the effect", async () => {
    // Never-resolving bootstrap keeps state at `bootstrapping` after its own dispatch.
    mocks.getMyTenants.mockReturnValue(new Promise<MeTenantsResponse>(() => {}));

    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("bootstrapping"));

    await flush();
    await flush();

    expect(mocks.getMyTenants).toHaveBeenCalledTimes(1);
  });

  it("a bootstrap failure settles into one stable error state and never auto-retries", async () => {
    mocks.getMyTenants.mockRejectedValue(new Error("boom"));

    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("error"));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    expect(phase()).toBe("error");
    expect(mocks.getMyTenants).toHaveBeenCalledTimes(1);
  });

  it("re-rendering with unchanged auth/session does not bootstrap again", async () => {
    const storage = createMemoryTenantStorage();
    const { rerender } = renderProvider(storage);
    await waitFor(() => expect(phase()).toBe("ready:1"));

    rerender();
    rerender();
    await flush();

    expect(mocks.getMyTenants).toHaveBeenCalledTimes(1);
    expect(mocks.constructClient).toHaveBeenCalledTimes(1);
  });

  it("no saved sign-in asks for one, and signing in opens the business with the same client", async () => {
    saved = null;
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("signed-out"));
    expect(mocks.getMyTenants).not.toHaveBeenCalled();
    await act(() => session.signIn({ username: "owner", password: "secret" }));
    await waitFor(() => expect(phase()).toBe("ready:1"));
    expect(saved).toBe("new-token");
    expect(await clientOptions().getToken()).toBe("new-token");
    expect(mocks.constructClient).toHaveBeenCalledTimes(1);
  });

  it("a refused sign-in stays signed out and saves nothing", async () => {
    saved = null;
    mocks.login.mockRejectedValueOnce(new Error("no"));
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("signed-out"));
    await act(async () => {
      await expect(session.signIn({ username: "owner", password: "bad" })).rejects.toThrow();
    });
    expect(phase()).toBe("signed-out");
    expect(saved).toBeNull();
  });

  it("signing out cancels the session and forgets it, even when the service is unreachable", async () => {
    mocks.logout.mockRejectedValueOnce(new Error("offline"));
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("ready:1"));
    await act(() => session.signOut());
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(phase()).toBe("signed-out");
    expect(saved).toBeNull();
    expect(await clientOptions().getToken()).toBeNull();
  });

  it("an expired session returns to sign-in, but a late answer to an older token does not", async () => {
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("ready:1"));
    await act(async () => clientOptions().onUnauthorized("Bearer older-token"));
    expect(phase()).toBe("ready:1");
    await act(async () => clientOptions().onUnauthorized("Bearer test-token"));
    expect(phase()).toBe("signed-out");
    expect(saved).toBeNull();
  });

  it("creating the business signs the owner in but waits for them to save the recovery code", async () => {
    saved = null;
    mocks.createBusiness.mockResolvedValue({ tenantId: TENANT_A });
    mocks.createRecoveryCode.mockResolvedValue({ recoveryCode: "ABCD" });
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("signed-out"));
    const input = { username: "owner", password: "secret" } as Parameters<
      typeof session.createBusiness
    >[0];
    let result: { recoveryCode: string | null } | undefined;
    await act(async () => {
      result = await session.createBusiness(input);
    });
    expect(result).toEqual({ recoveryCode: "ABCD" });
    expect(phase()).toBe("signed-out");
    expect(saved).toBe("new-token");
    act(() => session.reload());
    await waitFor(() => expect(phase()).toBe("ready:1"));
  });

  it("keeps zero / one / multiple tenant resolution intact", async () => {
    // Zero tenants → explicit no-access.
    mocks.getMyTenants.mockResolvedValue([]);
    const zero = renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("no-access"));
    zero.unmount();

    // Exactly one tenant → auto-selected → context loaded → ready.
    mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
    const one = renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("ready:1"));
    one.unmount();

    // Multiple tenants, no persisted choice → selection required.
    mocks.getMyTenants.mockResolvedValue([
      tenant(TENANT_A, "Acme", MEMBERSHIP_A),
      tenant(TENANT_B, "Beta", MEMBERSHIP_B),
    ]);
    renderProvider(createMemoryTenantStorage());
    await waitFor(() => expect(phase()).toBe("choosing:2"));
  });
});
