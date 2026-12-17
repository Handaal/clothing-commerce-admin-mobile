// @vitest-environment jsdom
import { ApiHttpError, ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createObservationStore } from "../catalog/observations";
import { UnsupportedImageError, type PickedImage } from "../catalog/media";
import {
  BRAND_A,
  MEDIA_A,
  MEMBERSHIP_A,
  PRODUCT_A,
  TENANT_A,
  VARIANT_A,
  createVariantResponse,
  meContext,
  productDetail,
  productWriteResponse,
  publishResponse,
  registerMediaResponse,
  setVariantPriceResponse,
  tenant,
  unpublishResponse,
} from "../test-support/fixtures";
import { createMemoryTenantStorage } from "../tenant/storage";
import { ProductManageScreen } from "./ProductManageScreen";

const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  getProduct: vi.fn(),
  updateProduct: vi.fn(),
  setProductStatus: vi.fn(),
  publishProduct: vi.fn(),
  unpublishProduct: vi.fn(),
  createVariant: vi.fn(),
  setVariantPrice: vi.fn(),
  createProductMediaUploadIntent: vi.fn(),
  registerProductMedia: vi.fn(),
  archiveProductMedia: vi.fn(),
  listProductMedia: vi.fn(),
  updateProductMedia: vi.fn(),
  reorderProductMedia: vi.fn(),
  setVariantOptions: vi.fn(),
  updateOptionValues: vi.fn(),
  listCategories: vi.fn(),
  setProductCategories: vi.fn(),
}));

vi.mock("../auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => "test-token",
    write: async () => {},
    clear: async () => {},
  }),
}));

vi.mock("../commerce/client", () => ({
  createConfiguredCommerceClient: () => ({
    getMyTenants: mocks.getMyTenants,
    withTenant: (tenantId: string) => ({ tenantId, ...mocks }),
  }),
}));

vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

vi.mock("expo-crypto", () => ({ randomUUID: () => "mock-uuid" }));

import { SessionProvider, useSession } from "../session/SessionProvider";

let store = createObservationStore();
let keySeq = 0;
const generateKey = () => `key-${++keySeq}`;
const picker = vi.fn();
const uploadFetch = vi.fn();

const image: PickedImage = { body: "bytes", contentType: "image/jpeg", fileName: "shot.jpg" };

function Harness() {
  const { state } = useSession();
  if (state.phase !== "ready") return <span data-testid="phase">{state.phase}</span>;
  return (
    <ProductManageScreen
      tenantId={state.tenantId}
      productId={PRODUCT_A}
      onBack={() => {}}
      generateIdempotencyKey={generateKey}
      observationStore={store}
      imagePicker={picker}
      uploadFetch={uploadFetch as unknown as typeof globalThis.fetch}
    />
  );
}

function renderScreen() {
  return render(
    <SessionProvider storage={createMemoryTenantStorage()}>
      <Harness />
    </SessionProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listProductMedia.mockResolvedValue({ media: [] });
  store = createObservationStore();
  keySeq = 0;
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
  mocks.getContext.mockResolvedValue(
    meContext(TENANT_A, { catalog: { brands: [{ id: BRAND_A, name: "Acme Brand" }] } }),
  );
  mocks.getProduct.mockResolvedValue(productDetail());
});

afterEach(() => cleanup());

describe("ProductManageScreen", () => {
  it("loads the product and distinguishes internal status from Storefront publication", async () => {
    renderScreen();
    expect(await screen.findByTestId("detail-status")).toBeTruthy();
    expect(screen.getByTestId("detail-status").textContent).toMatch(/active/i);
    // Unknown website state is simply not shown (no "unknown"/"not observed" jargon).
    expect(screen.queryByTestId("detail-storefront-status")).toBeNull();
  });

  it("edits product details through updateProduct", async () => {
    mocks.updateProduct.mockResolvedValue({ productId: PRODUCT_A });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-details"));
    fireEvent.change(screen.getByTestId("edit-name"), { target: { value: "Linen Shirt v2" } });
    fireEvent.click(screen.getByTestId("edit-submit"));
    expect(await screen.findByTestId("edit-success")).toBeTruthy();
    expect(mocks.updateProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: PRODUCT_A,
        name: "Linen Shirt v2",
        idempotencyKey: "key-1",
      }),
    );
  });

  it("creates a variant and maps a SKU_CONFLICT to an editable message", async () => {
    mocks.createVariant.mockRejectedValueOnce(
      new ApiHttpError("dupe", 409, "SKU_CONFLICT", "req-1"),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.change(screen.getByTestId("variant-sku"), { target: { value: "LS-001-M" } });
    fireEvent.click(screen.getByTestId("variant-submit"));
    expect(await screen.findByText("SKU already in use")).toBeTruthy();

    mocks.createVariant.mockResolvedValueOnce(createVariantResponse());
    fireEvent.click(screen.getByText("Dismiss"));
    fireEvent.click(screen.getByTestId("variant-submit"));
    expect(await screen.findByTestId("variant-success")).toBeTruthy();
  });

  it("sets a selling price using safe decimal→minor conversion with explicit currency", async () => {
    mocks.setVariantPrice.mockResolvedValue(setVariantPriceResponse({ amountMinor: 3000 }));
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.click(screen.getByTestId(`price-variant-${VARIANT_A}`));
    // The currency is locked to the single operating currency (EGP) and shown read-only; only the
    // amount seeds from the current value.
    expect(screen.getByTestId("price-currency").textContent).toContain("EGP");
    fireEvent.change(screen.getByTestId("price-amount"), { target: { value: "30.00" } });
    fireEvent.click(screen.getByTestId("price-submit"));
    expect(await screen.findByTestId("price-success")).toBeTruthy();
    expect(mocks.setVariantPrice).toHaveBeenCalledWith({
      variantId: VARIANT_A,
      currency: "EGP",
      amountMinor: 3000,
      idempotencyKey: "key-1",
    });
  });

  it("rejects a malformed price locally before calling the API", async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.click(screen.getByTestId(`price-variant-${VARIANT_A}`));
    fireEvent.change(screen.getByTestId("price-amount"), { target: { value: "25.999" } });
    fireEvent.click(screen.getByTestId("price-submit"));
    expect(screen.getByText(/at most 2 decimal/i)).toBeTruthy();
    expect(mocks.setVariantPrice).not.toHaveBeenCalled();
  });

  it("publishes, records the observed storefront state, then offers unpublish", async () => {
    mocks.publishProduct.mockResolvedValue(publishResponse());
    mocks.unpublishProduct.mockResolvedValue(unpublishResponse());
    renderScreen();
    fireEvent.click(await screen.findByTestId("publish-submit"));
    expect(await screen.findByTestId("publish-success")).toBeTruthy();
    await waitFor(() =>
      expect(store.get(PRODUCT_A)).toMatchObject({ storefrontStatus: "published" }),
    );
    expect(screen.getByTestId("detail-storefront-status").textContent).toBe("On the website");

    fireEvent.click(screen.getByTestId("unpublish-submit"));
    expect(await screen.findByTestId("unpublish-success")).toBeTruthy();
    await waitFor(() =>
      expect(store.get(PRODUCT_A)).toMatchObject({ storefrontStatus: "unpublished" }),
    );
  });

  it("maps PRODUCT_NOT_PUBLISHABLE to a manager-facing prerequisite explanation", async () => {
    mocks.publishProduct.mockRejectedValue(
      new ApiHttpError("no", 409, "PRODUCT_NOT_PUBLISHABLE", "req-1"),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("publish-submit"));
    expect(await screen.findByText("Not ready to publish")).toBeTruthy();
    expect(screen.getByTestId("publish-error").textContent).toMatch(/active size/i);
  });

  it("proves an authorization-denied publish path (403 → not authorized, not applied)", async () => {
    mocks.publishProduct.mockRejectedValue(new ApiHttpError("no", 403, "FORBIDDEN", null));
    renderScreen();
    fireEvent.click(await screen.findByTestId("publish-submit"));
    expect(await screen.findByText("Not allowed")).toBeTruthy();
    expect(screen.getByTestId("publish-error").textContent).toMatch(/nothing was changed/i);
  });

  it("activates a draft product and records the new status", async () => {
    mocks.getProduct.mockResolvedValue(
      productDetail({ product: { ...productDetail().product, status: "draft" } }),
    );
    mocks.setProductStatus.mockResolvedValue(
      productWriteResponse({ status: "active", storefrontStatus: "unpublished" }),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-lifecycle"));
    fireEvent.click(screen.getByTestId("lifecycle-active"));
    expect(await screen.findByTestId("lifecycle-success")).toBeTruthy();
    expect(mocks.setProductStatus).toHaveBeenCalledWith(
      expect.objectContaining({ productId: PRODUCT_A, status: "active" }),
    );
    await waitFor(() => expect(store.get(PRODUCT_A)).toMatchObject({ status: "active" }));
  });

  it("reactivates an archived product straight to active", async () => {
    mocks.getProduct.mockResolvedValue(
      productDetail({ product: { ...productDetail().product, status: "archived" } }),
    );
    mocks.setProductStatus.mockResolvedValue(
      productWriteResponse({ status: "active", storefrontStatus: "unpublished" }),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-lifecycle"));
    expect(screen.getByTestId("lifecycle-active").textContent).toContain("Reactivate");
    expect(screen.getByTestId("lifecycle-draft")).toBeTruthy();
    expect(screen.queryByTestId("lifecycle-archive")).toBeNull();
    fireEvent.click(screen.getByTestId("lifecycle-active"));
    await waitFor(() =>
      expect(mocks.setProductStatus).toHaveBeenCalledWith(
        expect.objectContaining({ productId: PRODUCT_A, status: "active" }),
      ),
    );
  });

  it("requires a two-step confirm to archive (never a one-tap delete)", async () => {
    mocks.setProductStatus.mockResolvedValue(productWriteResponse({ status: "archived" }));
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-lifecycle"));
    // First press only arms the confirm — no API call yet.
    fireEvent.click(screen.getByTestId("lifecycle-archive"));
    expect(mocks.setProductStatus).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("lifecycle-archive"));
    await waitFor(() =>
      expect(mocks.setProductStatus).toHaveBeenCalledWith(
        expect.objectContaining({ status: "archived" }),
      ),
    );
  });

  it("routes INVALID_LIFECYCLE_TRANSITION to a refresh recovery", async () => {
    mocks.getProduct.mockResolvedValue(
      productDetail({ product: { ...productDetail().product, status: "draft" } }),
    );
    mocks.setProductStatus.mockRejectedValue(
      new ApiHttpError("no", 409, "INVALID_LIFECYCLE_TRANSITION", "req-1"),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-lifecycle"));
    fireEvent.click(screen.getByTestId("lifecycle-active"));
    expect(await screen.findByText("Status change not allowed")).toBeTruthy();
    expect(screen.getByTestId("write-refresh")).toBeTruthy();
  });

  it("lists the product's existing photos and edits them (SDK 0.53)", async () => {
    const A = "c1000000-0000-4000-8000-00000000000a";
    const B = "c1000000-0000-4000-8000-00000000000b";
    const photo = (id: string, isPrimary: boolean, altText: string | null, position: number) => ({
      id,
      variantId: null,
      bucket: "product-media",
      path: `t/p/${id}.jpg`,
      altText,
      position,
      isPrimary,
    });
    mocks.listProductMedia.mockResolvedValue({
      media: [photo(A, true, "Front", 0), photo(B, false, null, 1)],
    });
    mocks.updateProductMedia.mockResolvedValue({ mediaId: B, isPrimary: true, altText: null });
    mocks.reorderProductMedia.mockResolvedValue({ productId: PRODUCT_A, mediaCount: 2 });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-media"));
    expect(await screen.findByTestId(`media-${A}`)).toBeTruthy();
    // Each photo's actions sit behind one pencil button that opens a sheet.
    fireEvent.click(screen.getByTestId(`media-menu-${A}`));
    expect(screen.queryByTestId(`media-main-${A}`)).toBeNull(); // already the main photo
    fireEvent.click(screen.getByTestId(`media-menu-${A}-cancel`));

    fireEvent.click(screen.getByTestId(`media-menu-${B}`));
    fireEvent.click(screen.getByTestId(`media-main-${B}`));
    await waitFor(() =>
      expect(mocks.updateProductMedia).toHaveBeenCalledWith(
        expect.objectContaining({ productId: PRODUCT_A, mediaId: B, isPrimary: true }),
      ),
    );

    fireEvent.click(screen.getByTestId(`media-menu-${A}`));
    fireEvent.click(screen.getByTestId(`media-down-${A}`));
    await waitFor(() =>
      expect(mocks.reorderProductMedia).toHaveBeenCalledWith(
        expect.objectContaining({ productId: PRODUCT_A, mediaIds: [B, A] }),
      ),
    );

    const altInput = screen.getByTestId(`media-alt-${B}`);
    fireEvent.change(altInput, { target: { value: "Back view" } });
    fireEvent.click(screen.getByTestId(`media-alt-save-${B}`));
    await waitFor(() =>
      expect(mocks.updateProductMedia).toHaveBeenCalledWith(
        expect.objectContaining({ mediaId: B, altText: "Back view" }),
      ),
    );
    expect(mocks.listProductMedia.mock.calls.length).toBeGreaterThanOrEqual(3); // refreshed after edits
  });

  it("gives a photo one colour so the website shows it for that colour (SDK 0.85)", async () => {
    const A = "c1000000-0000-4000-8000-00000000000a";
    const CAMEL_L = "88888888-8888-4888-8888-888888888888";
    mocks.getProduct.mockResolvedValue(
      productDetail({
        variants: [
          {
            id: VARIANT_A,
            sku: "LS-001-BLACK-M",
            displayName: "M / Black",
            status: "active",
            optionValues: [
              { optionId: "o-size", valueId: "v-m" },
              { optionId: "o-colour", valueId: "v-black" },
            ],
          },
          {
            id: CAMEL_L,
            sku: "LS-001-CAMEL-L",
            displayName: "L / Camel",
            status: "active",
            optionValues: [
              { optionId: "o-size", valueId: "v-l" },
              { optionId: "o-colour", valueId: "v-camel" },
            ],
          },
        ],
        options: [
          {
            id: "o-size",
            name: "Size",
            values: [
              { id: "v-m", value: "M", position: 0 },
              { id: "v-l", value: "L", position: 1 },
            ],
          },
          {
            id: "o-colour",
            name: "Colour",
            values: [
              { id: "v-black", value: "Black", position: 0 },
              { id: "v-camel", value: "Camel", position: 1 },
            ],
          },
        ],
      }),
    );
    mocks.listProductMedia.mockResolvedValue({
      media: [
        {
          id: A,
          variantId: null,
          bucket: "product-media",
          path: `t/p/${A}.jpg`,
          altText: null,
          position: 0,
          isPrimary: true,
        },
      ],
    });
    mocks.updateProductMedia.mockResolvedValue({
      mediaId: A,
      isPrimary: true,
      altText: null,
      variantId: CAMEL_L,
    });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-media"));
    expect(await screen.findByTestId(`media-colour-${A}-all`)).toBeTruthy();
    fireEvent.click(screen.getByTestId(`media-colour-${A}-Camel`));
    await waitFor(() =>
      expect(mocks.updateProductMedia).toHaveBeenCalledWith(
        expect.objectContaining({ productId: PRODUCT_A, mediaId: A, variantId: CAMEL_L }),
      ),
    );
    fireEvent.click(screen.getByTestId(`media-colour-${A}-all`));
    await waitFor(() =>
      expect(mocks.updateProductMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ mediaId: A, variantId: null }),
      ),
    );
  });

  it("runs the media flow: pick → signed upload → register", async () => {
    picker.mockResolvedValue(image);
    uploadFetch.mockResolvedValue({ ok: true, status: 200 });
    mocks.createProductMediaUploadIntent.mockResolvedValue({
      bucket: "product-media",
      path: "tenant/p/photo.jpg",
      contentType: "image/jpeg",
      uploadUrl: "https://storage.example/signed",
      expiresAt: null,
    });
    mocks.registerProductMedia.mockResolvedValue(registerMediaResponse());
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-media"));
    fireEvent.click(screen.getByTestId("media-pick"));
    await screen.findByTestId("media-picked");
    // After registering, the refreshed photo list (SDK 0.53) includes the new photo.
    mocks.listProductMedia.mockResolvedValue({
      media: [
        {
          id: MEDIA_A,
          variantId: null,
          bucket: "product-media",
          path: "tenant/p/photo.jpg",
          altText: null,
          position: 0,
          isPrimary: true,
        },
      ],
    });
    fireEvent.click(screen.getByTestId("media-upload"));

    expect(await screen.findByTestId("media-success")).toBeTruthy();
    // The session media list is appended in a post-success effect — await that re-render.
    expect(await screen.findByTestId(`media-${MEDIA_A}`)).toBeTruthy();
    expect(uploadFetch).toHaveBeenCalledWith(
      "https://storage.example/signed",
      expect.objectContaining({ method: "PUT" }),
    );
    expect(mocks.registerProductMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: PRODUCT_A,
        bucket: "product-media",
        path: "tenant/p/photo.jpg",
      }),
    );
  });

  it("isolates a missing signed URL as a storage gap (no register attempted)", async () => {
    picker.mockResolvedValue(image);
    mocks.createProductMediaUploadIntent.mockResolvedValue({
      bucket: "product-media",
      path: "p",
      contentType: "image/jpeg",
      uploadUrl: null,
      expiresAt: null,
    });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-media"));
    fireEvent.click(screen.getByTestId("media-pick"));
    await screen.findByTestId("media-picked");
    fireEvent.click(screen.getByTestId("media-upload"));
    expect(await screen.findByTestId("media-prepare-error")).toBeTruthy();
    expect(mocks.registerProductMedia).not.toHaveBeenCalled();
  });

  it("explains an unsupported file type when picking a photo", async () => {
    picker.mockRejectedValue(new UnsupportedImageError("image/heic"));
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-media"));
    fireEvent.click(screen.getByTestId("media-pick"));
    expect((await screen.findByTestId("media-prepare-error")).textContent).toMatch(
      /isn't supported/i,
    );
    expect(screen.queryByTestId("media-picked")).toBeNull();
    expect(mocks.createProductMediaUploadIntent).not.toHaveBeenCalled();
  });

  it("surfaces a load error with retry instead of a fake product", async () => {
    mocks.getProduct.mockRejectedValue(new ApiNetworkError("down"));
    renderScreen();
    expect(await screen.findByText("No connection")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });

  it("creates a variant with its size and colour options", async () => {
    mocks.createVariant.mockResolvedValue(createVariantResponse());
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.change(screen.getByTestId("variant-sku"), { target: { value: "LS-001-L-BLK" } });
    fireEvent.change(screen.getByTestId("variant-option-value-0"), { target: { value: "L" } });
    fireEvent.click(screen.getByTestId("variant-option-add"));
    fireEvent.change(screen.getByTestId("variant-option-name-1"), { target: { value: "Colour" } });
    fireEvent.change(screen.getByTestId("variant-option-value-1"), { target: { value: "Black" } });
    fireEvent.click(screen.getByTestId("variant-submit"));
    await waitFor(() =>
      expect(mocks.createVariant).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: PRODUCT_A,
          sku: "LS-001-L-BLK",
          options: [
            { name: "Size", value: "L" },
            { name: "Colour", value: "Black" },
          ],
        }),
      ),
    );
  });

  it("adds a new colour in every size to the same product and names the old pieces' colour", async () => {
    mocks.createVariant.mockResolvedValue(createVariantResponse());
    mocks.setVariantPrice.mockResolvedValue(setVariantPriceResponse());
    mocks.setVariantOptions.mockResolvedValue({});
    mocks.getProduct.mockResolvedValue(
      productDetail({
        variants: [
          {
            id: VARIANT_A,
            sku: "LS-001-M",
            displayName: "M",
            status: "active",
            optionValues: [{ optionId: "o-size", valueId: "v-m" }],
          },
          {
            id: "77777777-7777-4777-8777-777777777777",
            sku: "LS-001-L",
            displayName: "L",
            status: "active",
            optionValues: [{ optionId: "o-size", valueId: "v-l" }],
          },
        ],
        options: [
          {
            id: "o-size",
            name: "Size",
            values: [
              { id: "v-m", value: "M", position: 0 },
              { id: "v-l", value: "L", position: 1 },
            ],
          },
        ],
        prices: [{ variantId: VARIANT_A, currency: "EGP", amountMinor: 95000 }],
      }),
    );
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.change(await screen.findByTestId("grid-existing-colour"), {
      target: { value: "Black" },
    });
    fireEvent.change(screen.getByTestId("product-grid-colour"), { target: { value: "Navy" } });
    fireEvent.click(screen.getByTestId("product-grid-colour-add"));
    // The old pieces now sit under Black and are marked as added; Navy gets a box per size.
    expect(screen.queryByTestId("product-grid-qty-Black-M")).toBeNull();
    expect(screen.getByTestId("product-grid-qty-Navy-M")).toBeTruthy();
    fireEvent.click(screen.getByTestId("grid-save"));

    await waitFor(() => expect(mocks.createVariant).toHaveBeenCalledTimes(2));
    expect(mocks.setVariantOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: PRODUCT_A,
        variantId: VARIANT_A,
        options: [
          { name: "Size", value: "M" },
          { name: "Colour", value: "Black" },
        ],
      }),
    );
    expect(mocks.createVariant).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: PRODUCT_A,
        sku: "LS-001-NAVY-L",
        displayName: "L / Navy",
        options: [
          { name: "Size", value: "L" },
          { name: "Colour", value: "Navy" },
        ],
      }),
    );
    await waitFor(() =>
      expect(mocks.setVariantPrice).toHaveBeenCalledWith(
        expect.objectContaining({ currency: "EGP", amountMinor: 95000 }),
      ),
    );
  });

  it("rejects duplicate option names before calling the API", async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-variants"));
    fireEvent.change(screen.getByTestId("variant-sku"), { target: { value: "LS-001-X" } });
    fireEvent.change(screen.getByTestId("variant-option-value-0"), { target: { value: "L" } });
    fireEvent.click(screen.getByTestId("variant-option-add"));
    fireEvent.change(screen.getByTestId("variant-option-name-1"), { target: { value: "size" } });
    fireEvent.change(screen.getByTestId("variant-option-value-1"), { target: { value: "XL" } });
    fireEvent.click(screen.getByTestId("variant-submit"));
    expect(await screen.findByText("Each option name can only be used once.")).toBeTruthy();
    expect(mocks.createVariant).not.toHaveBeenCalled();
  });

  it("saves a colour swatch chosen from the presets", async () => {
    mocks.getProduct.mockResolvedValue(
      productDetail({
        options: [
          {
            id: "88888888-8888-4888-8888-888888888888",
            name: "Colour",
            values: [
              { id: "99999999-9999-4999-8999-999999999999", value: "Black", swatchHex: null },
            ],
          },
        ],
      }),
    );
    mocks.updateOptionValues.mockResolvedValue({ productId: PRODUCT_A, updatedCount: 1 });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-colours"));
    fireEvent.click(screen.getByTestId("swatch-99999999-9999-4999-8999-999999999999-1a1a1a"));
    fireEvent.click(screen.getByTestId("swatch-submit"));
    await waitFor(() =>
      expect(mocks.updateOptionValues).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: PRODUCT_A,
          values: [{ valueId: "99999999-9999-4999-8999-999999999999", swatchHex: "#1a1a1a" }],
        }),
      ),
    );
  });

  it("puts the product in the chosen categories", async () => {
    mocks.listCategories.mockResolvedValue({
      categories: [
        {
          id: "c1000000-0000-4000-8000-000000000001",
          parentId: null,
          name: "Men",
          slug: "men",
          description: null,
          position: 0,
          status: "active",
          productCount: 0,
        },
        {
          id: "c1000000-0000-4000-8000-000000000002",
          parentId: "c1000000-0000-4000-8000-000000000001",
          name: "Shirts",
          slug: "men-shirts",
          description: null,
          position: 0,
          status: "active",
          productCount: 0,
        },
      ],
    });
    mocks.setProductCategories.mockResolvedValue({ productId: PRODUCT_A, categoryCount: 1 });
    renderScreen();
    fireEvent.click(await screen.findByTestId("section-categories"));
    fireEvent.click(await screen.findByTestId("pc-men-shirts"));
    fireEvent.click(screen.getByTestId("pc-submit"));
    await waitFor(() =>
      expect(mocks.setProductCategories).toHaveBeenCalledWith(
        expect.objectContaining({
          productId: PRODUCT_A,
          categoryIds: ["c1000000-0000-4000-8000-000000000002"],
        }),
      ),
    );
  });
});
