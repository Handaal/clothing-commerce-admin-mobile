import type { ProductDetailResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import {
  catalogObservations,
  useProductObservation,
  type CatalogObservationStore,
} from "../catalog/observations";
import {
  prepareMediaUpload,
  MediaStorageUnavailableError,
  MediaUploadFailedError,
  UnsupportedImageError,
  type ImagePicker,
  type PickedImage,
} from "../catalog/media";
import { deviceImagePicker } from "../catalog/device-image-picker";
import {
  archiveProductMedia,
  cleanOptionEntries,
  createVariant,
  publishProduct,
  registerProductMedia,
  setProductStatus,
  setVariantPrice,
  slugify,
  unpublishProduct,
  updateProduct,
  validateProductName,
  validateSku,
  validateSlug,
  validateStyleCode,
  type ProductStatus,
  type VariantOptionEntry,
} from "../catalog/operations";
import { formatMinorToInput, parseAmountToMinor } from "../catalog/money";
import { OPERATING_CURRENCY } from "../commerce/currency";
import { classifyCommerceError } from "../commerce/errors";
import { getPublicMediaBaseUrl } from "../config/env";
import { useI18n } from "../i18n";
import { ArabicTextSection } from "../storefront/ArabicTextSection";
import { colourChoices, type ColourChoice } from "../inventory/colour-size-grid";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import { useSession } from "../session/SessionProvider";
import { AppIcon, type AppIconName } from "../ui/Icon";
import {
  AccordionTrigger,
  Badge,
  StatusBadge,
  Body,
  ConfirmButton,
  Divider,
  Eyebrow,
  InfoRow,
  LoadingBlock,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  SectionHeading,
  SelectField,
  Surface,
  type SelectOption,
  TextButton,
  TextField,
} from "../ui/components";
import { RowMenu } from "../ui/RowMenu";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";
import { useToast } from "../ui/Toast";
import { useMutation } from "../ui/useMutation";
import { StepProgress, type Step } from "../ui/StepProgress";
import { useUndoToast } from "../ui/undo";
import { growIn } from "../ui/motion";
import { CatalogWriteError, useOnSuccess } from "./catalog-write-ui";
import {
  OptionRowsField,
  optionRowsFor,
  ProductCategoriesForm,
  SwatchesForm,
  VariantOptionsForm,
} from "./ProductOptionsSection";
import { AddColoursSizesForm } from "./AddColoursSizesForm";
import { ProductBrandForm } from "./ProductBrandForm";
import { errorHeading, formatMoneyMinor, isRetryable } from "./display";
import { Photo } from "../ui/Photo";

export interface ProductManageScreenProps {
  tenantId: string;
  productId: string;
  onBack: () => void;
  /** Test seams. */
  generateIdempotencyKey?: IdempotencyKeyFactory;
  observationStore?: CatalogObservationStore;
  imagePicker?: ImagePicker;
  uploadFetch?: typeof globalThis.fetch;
  /** Open this section straight away (e.g. "variants" right after creating the product). */
  initialSection?: string;
}

/**
 * Full management surface for one product. `GET /products/{id}` returns id/name/styleCode/status,
 * variants, options and prices — but NOT the storefront publication state, slug, or description, so
 * those are surfaced from this session's observations (see catalog/observations). Every write goes only
 * through the SDK, carries a stable idempotency key, and re-reads the authoritative product on success.
 *
 * Catalog capability data in `/me/context` has only `canRead` — there is no author/publish flag (unlike
 * inventory's `write.*`). So write controls cannot be pre-hidden per capability; the server authorizes
 * every write and a real 403 is surfaced as an explicit "Not authorized" state that says nothing was
 * applied.
 */
export function ProductManageScreen(props: ProductManageScreenProps) {
  const { tenantId, productId, onBack } = props;
  const { getTenantClient } = useSession();
  const { t } = useI18n();
  const client = getTenantClient(tenantId);
  const load = useCallback(() => client.getProduct(productId), [client, productId]);
  const { state, reload } = useAsync<ProductDetailResponse>(load);

  if (state.status === "loading") {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("products.eyebrow")}
          title={t("pm.productTitle")}
          icon="tshirt-crew-outline"
          onBack={onBack}
        />
        <LoadingBlock variant="detail" label={t("pm.loading")} />
      </ScrollScreen>
    );
  }

  if (state.status === "error") {
    return (
      <ScrollScreen>
        <PageHeader
          eyebrow={t("products.eyebrow")}
          title={t("pm.unavailable")}
          icon="alert-circle-outline"
          onBack={onBack}
        />
        <Notice
          tone="danger"
          title={errorHeading(state.error.kind)}
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <TextButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      </ScrollScreen>
    );
  }

  return <ProductManage {...props} client={client} data={state.data} reload={reload} />;
}

const SECTIONS = [
  "details",
  "variants",
  "colours",
  "categories",
  "brand",
  "media",
  "lifecycle",
] as const;
type Section = (typeof SECTIONS)[number];

/** "M · Black" from the variant's selected option values, or null when it has none. */
function variantOptionLabel(data: ProductDetailResponse, variantId: string): string | null {
  const variant = data.variants.find((v) => v.id === variantId);
  const values = (variant?.optionValues ?? [])
    .map((entry) =>
      data.options.find((o) => o.id === entry.optionId)?.values.find((v) => v.id === entry.valueId),
    )
    .filter((value): value is NonNullable<typeof value> => value !== undefined)
    .map((value) => value.value);
  return values.length > 0 ? values.join(" · ") : null;
}

function ProductManage({
  tenantId,
  productId,
  onBack,
  data,
  client,
  reload,
  generateIdempotencyKey,
  observationStore = catalogObservations,
  imagePicker = deviceImagePicker,
  uploadFetch,
  initialSection,
}: ProductManageScreenProps & {
  client: TenantCommerceClient;
  data: ProductDetailResponse;
  reload: () => void;
}) {
  const { productStyles, colors } = useStyles();
  const generateKey = generateIdempotencyKey ?? secureIdempotencyKey;
  const { t } = useI18n();
  const observation = useProductObservation(productId, observationStore);
  // SDK 0.68: the detail read reports publication, so the state is known on open (not only after a
  // publish/unpublish this session). Every reload refreshes it from the server.
  const serverStorefrontStatus = data.product.storefrontStatus;
  useEffect(() => {
    if (serverStorefrontStatus !== undefined) {
      observationStore.record(productId, { storefrontStatus: serverStorefrontStatus });
    }
  }, [observationStore, productId, serverStorefrontStatus]);
  const [section, setSection] = useState<Section | null>(
    SECTIONS.includes(initialSection as Section) ? (initialSection as Section) : null,
  );
  const { product } = data;
  const loadMediaCount = useCallback(
    async () =>
      typeof client.listProductMedia === "function"
        ? (await client.listProductMedia(productId)).media.length
        : 0,
    // Re-count after any reload of the product (a photo upload re-reads the product).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, productId, data],
  );
  const mediaCount = useAsync(loadMediaCount);
  const open = (next: Section) => setSection(next);
  const activeVariants = data.variants.filter((variant) => variant.status === "active").length;
  const setupSteps: Step[] = [
    { key: "details", label: t("pm.stepDetails"), done: true, onPress: () => open("details") },
    {
      key: "variants",
      label: t("pm.stepSizesPrices"),
      done: activeVariants > 0 && data.prices.length > 0,
      onPress: () => open("variants"),
    },
    {
      key: "media",
      label: t("pm.stepPhotos"),
      done: mediaCount.state.status === "success" && mediaCount.state.data > 0,
      onPress: () => open("media"),
    },
    {
      key: "categories",
      label: t("pm.stepCategory"),
      done: (data.categoryIds?.length ?? 0) > 0,
      onPress: () => open("categories"),
    },
    {
      key: "lifecycle",
      label: t("pm.stepActive"),
      done: product.status === "active",
      onPress: () => open("lifecycle"),
    },
    {
      key: "publish",
      label: t("pm.stepOnline"),
      done: observation?.storefrontStatus === "published",
    },
  ];

  return (
    <ScrollScreen>
      <PageHeader
        eyebrow={t("products.eyebrow")}
        title={product.name}
        icon="tshirt-crew-outline"
        onBack={onBack}
      />
      <Surface tone="brand" style={productStyles.summaryCard}>
        <View style={productStyles.summaryTop}>
          <Animated.View entering={growIn()} style={productStyles.summaryIcon}>
            <AppIcon name="tshirt-crew-outline" size={30} color={colors.onBrand} />
          </Animated.View>
          <View style={productStyles.summaryCopy}>
            {/* The name is already the page title; this card carries status at a glance. */}
            <View style={productStyles.badges}>
              <StatusBadge status={product.status} testID="detail-status" />
              {observation?.storefrontStatus ? (
                <Badge
                  label={
                    observation.storefrontStatus === "published"
                      ? t("pm.onWebsite")
                      : t("pm.notOnWebsite")
                  }
                  tone={observation.storefrontStatus === "published" ? "success" : "neutral"}
                  testID="detail-storefront-status"
                />
              ) : null}
            </View>
            <Text style={productStyles.summaryMeta}>
              {product.styleCode ? t("pm.style", { code: product.styleCode }) : t("pm.noStyleCode")}
            </Text>
          </View>
        </View>
      </Surface>

      <StepProgress
        testID="product-setup"
        title={t("pm.setupTitle")}
        steps={setupSteps}
        nextLabel={(step) => t("pm.stepNext", { step: step.label })}
      />

      <PublicationSection
        client={client}
        productId={productId}
        generateKey={generateKey}
        reload={reload}
        observationStore={observationStore}
      />

      <SectionHeading title={t("pm.manageTitle")} />
      <SectionTab
        label={t("pm.editDetails")}
        description={t("pm.editDetailsDesc")}
        icon="pencil-outline"
        testID="section-details"
        active={section === "details"}
        onPress={() => setSection(section === "details" ? null : "details")}
      />
      {section === "details" ? (
        <Surface style={productStyles.expandedSection}>
          <EditDetailsForm
            client={client}
            product={product}
            observedSlug={observation?.slug}
            generateKey={generateKey}
            reload={reload}
            observationStore={observationStore}
          />
          <ArabicTextSection client={client} entityType="product" entityId={productId} />
        </Surface>
      ) : null}

      <SectionTab
        label={t("pm.variantsPrices")}
        description={t("pm.variantsPricesDesc")}
        icon="shape-outline"
        testID="section-variants"
        active={section === "variants"}
        onPress={() => setSection(section === "variants" ? null : "variants")}
      />
      {section === "variants" ? (
        <Surface style={productStyles.expandedSection}>
          <VariantsSection
            tenantId={tenantId}
            client={client}
            data={data}
            generateKey={generateKey}
            reload={reload}
          />
        </Surface>
      ) : null}

      <SectionTab
        label={t("po.sectionColours")}
        description={t("po.sectionColoursDesc")}
        icon="palette-outline"
        testID="section-colours"
        active={section === "colours"}
        onPress={() => setSection(section === "colours" ? null : "colours")}
      />
      {section === "colours" ? (
        <Surface style={productStyles.expandedSection}>
          <SwatchesForm client={client} data={data} generateKey={generateKey} reload={reload} />
        </Surface>
      ) : null}

      <SectionTab
        label={t("po.sectionCategories")}
        description={t("po.sectionCategoriesDesc")}
        icon="file-tree-outline"
        testID="section-categories"
        active={section === "categories"}
        onPress={() => setSection(section === "categories" ? null : "categories")}
      />
      {section === "categories" ? (
        <Surface style={productStyles.expandedSection}>
          <ProductCategoriesForm
            client={client}
            data={data}
            generateKey={generateKey}
            reload={reload}
          />
        </Surface>
      ) : null}

      <SectionTab
        label={t("brand.productTitle")}
        description={t("brand.sectionDesc")}
        icon="tag-multiple-outline"
        testID="section-brand"
        active={section === "brand"}
        onPress={() => setSection(section === "brand" ? null : "brand")}
      />
      {section === "brand" ? (
        <Surface style={productStyles.expandedSection}>
          <ProductBrandForm client={client} data={data} generateKey={generateKey} reload={reload} />
        </Surface>
      ) : null}

      <SectionTab
        label={t("pm.media")}
        description={t("pm.mediaDesc")}
        icon="image-multiple-outline"
        testID="section-media"
        active={section === "media"}
        onPress={() => setSection(section === "media" ? null : "media")}
      />
      {section === "media" ? (
        <Surface style={productStyles.expandedSection}>
          <MediaSection
            client={client}
            productId={productId}
            colours={colourChoices(data)}
            generateKey={generateKey}
            reload={reload}
            imagePicker={imagePicker}
            uploadFetch={uploadFetch}
          />
        </Surface>
      ) : null}

      <SectionTab
        label={t("pm.lifecycle")}
        description={t("pm.lifecycleDesc")}
        icon="timeline-clock-outline"
        testID="section-lifecycle"
        active={section === "lifecycle"}
        onPress={() => setSection(section === "lifecycle" ? null : "lifecycle")}
      />
      {section === "lifecycle" ? (
        <Surface style={productStyles.expandedSection}>
          <LifecycleSection
            client={client}
            productId={productId}
            status={product.status}
            generateKey={generateKey}
            reload={reload}
            observationStore={observationStore}
          />
        </Surface>
      ) : null}
    </ScrollScreen>
  );
}

function SectionTab({
  label,
  description,
  icon,
  testID,
  active,
  onPress,
}: {
  label: string;
  description: string;
  icon: AppIconName;
  testID: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <AccordionTrigger
      title={label}
      description={description}
      icon={icon}
      expanded={active}
      testID={testID}
      onPress={onPress}
    />
  );
}

/** Run a callback once when a mutation transitions to success (used to re-read the product). */
// ---------------------------------------------------------------------------------------------------
// Publication
// ---------------------------------------------------------------------------------------------------

function PublicationSection({
  client,
  productId,
  generateKey,
  reload,
  observationStore,
}: {
  client: TenantCommerceClient;
  productId: string;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
  observationStore: CatalogObservationStore;
}) {
  const { productStyles, colors } = useStyles();
  const observation = useProductObservation(productId, observationStore);
  const isPublished = observation?.storefrontStatus === "published";
  const toast = useToast();
  const { t } = useI18n();
  // Write failures surface once — through the inline, actionable CatalogWriteError below (retry /
  // refresh / dismiss). We intentionally do NOT also fire an error toast here: a transient toast plus a
  // persistent notice for the same failure crowds the screen and duplicates the message. Success stays
  // a toast (there is no persistent success surface to duplicate).
  const publish = useMutation(
    (_args: Record<string, never>, key) => publishProduct(client, productId, key),
    generateKey,
  );
  const unpublish = useMutation(
    (_args: Record<string, never>, key) => unpublishProduct(client, productId, key),
    generateKey,
  );

  useOnSuccess(publish.state, (data) => {
    observationStore.record(productId, {
      storefrontStatus: data.storefrontStatus,
      publishedAt: data.publishedAt,
    });
    toast.success(t("pm.publishedToast"), { title: t("pm.publishedTitle") });
    reload();
  });
  useOnSuccess(unpublish.state, (data) => {
    observationStore.record(productId, { storefrontStatus: data.storefrontStatus });
    toast.success(t("pm.unpublishedToast"), { title: t("pm.unpublishedTitle") });
    reload();
  });

  const busy = publish.state.status === "submitting" || unpublish.state.status === "submitting";

  return (
    <Surface tone="accent" style={productStyles.publicationCard}>
      <View style={productStyles.sectionIntro}>
        <View style={productStyles.accentIcon}>
          <AppIcon name="storefront-outline" size={23} color={colors.accent} />
        </View>
        <View style={productStyles.sectionIntroCopy}>
          <Text style={productStyles.sectionTitle}>{t("pm.storefrontPublication")}</Text>
          <Text style={productStyles.sectionDescription}>{t("pm.storefrontControl")}</Text>
        </View>
      </View>
      <Body>{t("pm.publishBody")}</Body>
      <PrimaryButton
        label={
          publish.state.status === "submitting"
            ? t("pm.publishing")
            : unpublish.state.status === "submitting"
              ? t("pm.unpublishing")
              : isPublished
                ? t("pm.publishAgain")
                : t("pm.publish")
        }
        icon="web-plus"
        testID="publish-submit"
        disabled={busy}
        onPress={() => publish.submit({})}
      />
      {observation?.storefrontStatus === "published" || isPublished ? (
        <PrimaryButton
          label={t("pm.unpublish")}
          icon="web-remove"
          variant="secondary"
          testID="unpublish-submit"
          disabled={busy}
          onPress={() => unpublish.submit({})}
        />
      ) : null}
      {publish.state.status === "success" ? (
        <Notice tone="success" testID="publish-success" message={t("pm.publishedMsg")} />
      ) : null}
      {unpublish.state.status === "success" ? (
        <Notice tone="success" testID="unpublish-success" message={t("pm.unpublishedMsg")} />
      ) : null}
      {publish.state.status === "error" ? (
        <CatalogWriteError
          state={publish.state}
          mutation={publish}
          onRefresh={reload}
          testID="publish-error"
        />
      ) : null}
      {unpublish.state.status === "error" ? (
        <CatalogWriteError
          state={unpublish.state}
          mutation={unpublish}
          onRefresh={reload}
          testID="unpublish-error"
        />
      ) : null}
    </Surface>
  );
}

// ---------------------------------------------------------------------------------------------------
// Edit details
// ---------------------------------------------------------------------------------------------------

function EditDetailsForm({
  client,
  product,
  observedSlug,
  generateKey,
  reload,
  observationStore,
}: {
  client: TenantCommerceClient;
  product: ProductDetailResponse["product"];
  observedSlug: string | undefined;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
  observationStore: CatalogObservationStore;
}) {
  const { productStyles } = useStyles();
  const { t } = useI18n();
  const [name, setName] = useState(product.name);
  // The read contract returns no slug/description; seed the slug from this session's observation when
  // available, else derive a candidate from the name. `updateProduct` requires a slug either way.
  const [slug, setSlug] = useState(observedSlug ?? slugify(product.name));
  const [styleCode, setStyleCode] = useState(product.styleCode ?? "");
  const [description, setDescription] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const mutation = useMutation(
    (
      args: {
        productId: string;
        name: string;
        slug: string;
        styleCode?: string;
        description?: string;
      },
      key,
    ) => updateProduct(client, args, key),
    generateKey,
  );

  useOnSuccess(mutation.state, () => {
    observationStore.record(product.id, { slug: slug.trim() });
    reload();
  });

  function onSubmit() {
    const problem = validateProductName(name) ?? validateSlug(slug) ?? validateStyleCode(styleCode);
    setLocalError(problem);
    if (problem) return;
    mutation.submit({
      productId: product.id,
      name: name.trim(),
      slug: slug.trim(),
      ...(styleCode.trim() ? { styleCode: styleCode.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
    });
  }

  return (
    <View style={productStyles.sectionBody}>
      {observedSlug === undefined ? <Notice tone="warning" message={t("pm.slugDescNote")} /> : null}
      <TextField label={t("pm.name")} value={name} onChangeText={setName} testID="edit-name" />
      <TextField
        label={t("pm.slug")}
        value={slug}
        onChangeText={setSlug}
        testID="edit-slug"
        autoCapitalize="none"
      />
      <TextField
        label={t("pm.styleCode")}
        value={styleCode}
        onChangeText={setStyleCode}
        testID="edit-style-code"
        autoCapitalize="characters"
      />
      <TextField
        label={t("pm.description")}
        value={description}
        onChangeText={setDescription}
        testID="edit-description"
        multiline
      />
      {localError ? <Notice tone="danger" message={localError} /> : null}
      {mutation.state.status === "success" ? (
        <Notice tone="success" message={t("pm.saved")} testID="edit-success" />
      ) : null}
      {mutation.state.status === "error" ? (
        <CatalogWriteError
          state={mutation.state}
          mutation={mutation}
          onRefresh={reload}
          testID="edit-error"
        />
      ) : null}
      <PrimaryButton
        label={mutation.state.status === "submitting" ? t("pm.saving") : t("pm.saveDetails")}
        icon="content-save-outline"
        testID="edit-submit"
        disabled={mutation.state.status === "submitting"}
        onPress={onSubmit}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Variants & prices
// ---------------------------------------------------------------------------------------------------

function VariantsSection({
  tenantId,
  client,
  data,
  generateKey,
  reload,
}: {
  tenantId: string;
  client: TenantCommerceClient;
  data: ProductDetailResponse;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
}) {
  const { productStyles, colors } = useStyles();
  const { t } = useI18n();
  const { variants, prices } = data;
  const priceByVariant = useMemo(() => {
    const map = new Map<string, { currency: string; amountMinor: number }>();
    for (const price of prices) {
      if (!map.has(price.variantId)) {
        map.set(price.variantId, { currency: price.currency, amountMinor: price.amountMinor });
      }
    }
    return map;
  }, [prices]);

  return (
    <View style={productStyles.sectionBody}>
      <Eyebrow>{t("pm.variantsCount", { count: variants.length })}</Eyebrow>
      {variants.length === 0 ? (
        <Notice tone="warning" message={t("pm.noVariants")} />
      ) : (
        <View style={productStyles.variantList}>
          {variants.map((variant) => {
            const price = priceByVariant.get(variant.id);
            return (
              <Surface
                key={variant.id}
                testID={`variant-${variant.id}`}
                tone="muted"
                style={productStyles.variantCard}
              >
                <View style={productStyles.variantTop}>
                  <View style={productStyles.variantIcon}>
                    <AppIcon name="shape-outline" size={20} color={colors.brand} />
                  </View>
                  <Text style={productStyles.variantName}>
                    {variant.displayName ?? variant.sku}
                  </Text>
                  <StatusBadge status={variant.status} />
                </View>
                {variantOptionLabel(data, variant.id) ? (
                  <InfoRow label={t("po.options")} value={variantOptionLabel(data, variant.id)!} />
                ) : null}
                <InfoRow label="SKU" value={variant.sku} />
                <InfoRow
                  label="Price"
                  value={price ? formatMoneyMinor(price.amountMinor, price.currency) : "Not set"}
                />
              </Surface>
            );
          })}
        </View>
      )}
      <Divider />
      {/* Colours × sizes in one go (owner request 2026-12-17); the one-item form below stays for odd cases. */}
      <AddColoursSizesForm
        tenantId={tenantId}
        client={client}
        data={data}
        generateKey={generateKey}
        reload={reload}
      />
      <Divider />
      <CreateVariantForm client={client} data={data} generateKey={generateKey} reload={reload} />
      <Divider />
      <VariantOptionsForm client={client} data={data} generateKey={generateKey} reload={reload} />
      <Divider />
      <SetPriceForm
        client={client}
        variants={variants}
        priceByVariant={priceByVariant}
        generateKey={generateKey}
        reload={reload}
      />
    </View>
  );
}

function CreateVariantForm({
  client,
  data,
  generateKey,
  reload,
}: {
  client: TenantCommerceClient;
  data: ProductDetailResponse;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
}) {
  const { productStyles } = useStyles();
  const { t } = useI18n();
  const productId = data.product.id;
  const [sku, setSku] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [optionRows, setOptionRows] = useState<VariantOptionEntry[]>(() =>
    optionRowsFor(data, null),
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const mutation = useMutation(
    (
      args: {
        productId: string;
        sku: string;
        displayName?: string;
        options?: VariantOptionEntry[];
      },
      key,
    ) => createVariant(client, args, key),
    generateKey,
  );
  useOnSuccess(mutation.state, () => {
    setSku("");
    setOptionRows(optionRowsFor(data, null));
    reload();
  });

  function onSubmit() {
    const problem = validateSku(sku);
    const { entries, problem: optionProblem } = cleanOptionEntries(optionRows);
    setLocalError(problem ?? optionProblem);
    if (problem || optionProblem) return;
    mutation.submit({
      productId,
      sku: sku.trim(),
      ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      ...(entries.length > 0 ? { options: entries } : {}),
    });
  }

  return (
    <View style={productStyles.sectionBody}>
      <SectionHeading title={t("pm.addVariant")} detail={t("pm.newSku")} />
      <TextField
        label={t("pm.sku")}
        value={sku}
        onChangeText={setSku}
        placeholder={t("pm.skuPlaceholder")}
        testID="variant-sku"
        autoCapitalize="characters"
      />
      <TextField
        label={t("pm.displayName")}
        value={displayName}
        onChangeText={setDisplayName}
        placeholder={t("pm.displayNamePlaceholder")}
        testID="variant-display-name"
      />
      <OptionRowsField rows={optionRows} onChange={setOptionRows} testIDPrefix="variant-option" />
      {localError ? <Notice tone="danger" message={localError} /> : null}
      {mutation.state.status === "success" ? (
        <Notice tone="success" message={t("pm.variantAdded")} testID="variant-success" />
      ) : null}
      {mutation.state.status === "error" ? (
        <CatalogWriteError
          state={mutation.state}
          mutation={mutation}
          onRefresh={reload}
          testID="variant-error"
        />
      ) : null}
      <PrimaryButton
        label={mutation.state.status === "submitting" ? t("pm.adding") : t("pm.addVariantCta")}
        icon="plus"
        testID="variant-submit"
        disabled={mutation.state.status === "submitting"}
        onPress={onSubmit}
      />
    </View>
  );
}

function SetPriceForm({
  client,
  variants,
  priceByVariant,
  generateKey,
  reload,
}: {
  client: TenantCommerceClient;
  variants: ProductDetailResponse["variants"];
  priceByVariant: Map<string, { currency: string; amountMinor: number }>;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
}) {
  const { productStyles } = useStyles();
  const { t } = useI18n();
  const [variantId, setVariantId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  // Currency is locked to the single operating currency; it is submitted as-is and shown read-only.
  const [currency] = useState(OPERATING_CURRENCY);
  const [localError, setLocalError] = useState<string | null>(null);

  // Seed the amount field from the current price when a variant is chosen so an edit starts from
  // today's value. The currency is fixed to the operating currency and never changes per variant.
  const onSelectVariant = (id: string) => {
    setVariantId(id);
    const existing = priceByVariant.get(id);
    setAmount(existing ? formatMinorToInput(existing.amountMinor) : "");
  };

  const mutation = useMutation(
    (args: { variantId: string; currency: string; amountMinor: number }, key) =>
      setVariantPrice(client, args, key),
    generateKey,
  );
  useOnSuccess(mutation.state, () => reload());

  const variantOptions = useMemo<SelectOption[]>(
    () => variants.map((v) => ({ value: v.id, label: v.displayName ?? v.sku })),
    [variants],
  );

  function onSubmit() {
    if (!variantId) {
      setLocalError(t("pm.chooseVariantToPrice"));
      return;
    }
    const normalizedCurrency = currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
      setLocalError(t("pm.currencyCode"));
      return;
    }
    const parsed = parseAmountToMinor(amount);
    if (!parsed.ok) {
      setLocalError(parsed.error);
      return;
    }
    setLocalError(null);
    mutation.submit({ variantId, currency: normalizedCurrency, amountMinor: parsed.amountMinor });
  }

  return (
    <View style={productStyles.sectionBody}>
      <SectionHeading title={t("pm.setPrice")} detail={t("pm.currentPrice")} />
      {variants.length === 0 ? (
        <Notice message={t("pm.addVariantFirst")} />
      ) : (
        <>
          <SelectField
            label={t("pm.variant")}
            options={variantOptions}
            selected={variantId}
            onSelect={onSelectVariant}
            testIDPrefix="price-variant"
          />
          <InfoRow label={t("pm.currency")} value={currency} testID="price-currency" />
          <TextField
            label={t("pm.amount")}
            value={amount}
            onChangeText={setAmount}
            placeholder={t("pm.amountPlaceholder")}
            testID="price-amount"
          />
          {localError ? <Notice tone="danger" message={localError} /> : null}
          {mutation.state.status === "success" ? (
            <Notice
              tone="success"
              testID="price-success"
              message={t("pm.priceSetMsg", {
                amount: formatMoneyMinor(
                  mutation.state.data.amountMinor,
                  mutation.state.data.currency,
                ),
              })}
            />
          ) : null}
          {mutation.state.status === "error" ? (
            <CatalogWriteError
              state={mutation.state}
              mutation={mutation}
              onRefresh={reload}
              testID="price-error"
            />
          ) : null}
          <PrimaryButton
            label={mutation.state.status === "submitting" ? t("pm.saving") : t("pm.setPriceCta")}
            icon="cash-check"
            testID="price-submit"
            disabled={mutation.state.status === "submitting"}
            onPress={onSubmit}
          />
        </>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------------------------------

const ALL_COLOURS = "all";

interface PhotoRow {
  mediaId: string;
  isPrimary: boolean;
  /** SDK 0.85: the item (so the colour) the photo shows; null = every colour. */
  variantId?: string | null;
  previewUri?: string;
  altText?: string;
}

function MediaSection({
  client,
  productId,
  colours,
  generateKey,
  reload,
  imagePicker,
  uploadFetch,
}: {
  client: TenantCommerceClient;
  productId: string;
  /** SDK 0.85: the product's colours; a photo can be given one (the website shows it for that colour). */
  colours: readonly ColourChoice[];
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
  imagePicker: ImagePicker;
  uploadFetch?: typeof globalThis.fetch;
}) {
  const { productStyles } = useStyles();
  const { t } = useI18n();
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [altText, setAltText] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  // SDK 0.53: the product's existing photos come from the API (main photo first), so photos uploaded
  // earlier — from any app — can be described, reordered, made main or removed.
  const [photos, setPhotos] = useState<PhotoRow[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyPhoto, setBusyPhoto] = useState(false);
  const mediaBase = getPublicMediaBaseUrl();

  const loadPhotos = useCallback(async () => {
    if (typeof client.listProductMedia !== "function") return;
    try {
      const { media } = await client.listProductMedia(productId);
      setPhotos(
        media.map((m) => ({
          mediaId: m.id,
          isPrimary: m.isPrimary,
          variantId: m.variantId,
          ...(mediaBase ? { previewUri: `${mediaBase}/${m.bucket}/${m.path}` } : {}),
          ...(m.altText ? { altText: m.altText } : {}),
        })),
      );
      setDrafts({});
    } catch (error) {
      setPhotoError(classifyCommerceError(error).message);
    }
  }, [client, productId, mediaBase]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial read of the product's photos
    void loadPhotos();
  }, [loadPhotos]);

  const register = useMutation(
    (
      args: {
        productId: string;
        bucket: string;
        path: string;
        altText?: string;
        isPrimary?: boolean;
      },
      key,
    ) => registerProductMedia(client, args, key),
    generateKey,
  );
  const archive = useMutation(
    (args: { productId: string; mediaId: string }, key) => archiveProductMedia(client, args, key),
    generateKey,
  );

  useOnSuccess(register.state, (data) => {
    setPhotos((prev) => [
      ...prev,
      {
        mediaId: data.mediaId,
        isPrimary: data.isPrimary,
        ...(picked?.previewUri ? { previewUri: picked.previewUri } : {}),
        ...(altText.trim() ? { altText: altText.trim() } : {}),
      },
    ]);
    setPicked(null);
    setAltText("");
    setIsPrimary(false);
    void loadPhotos();
  });
  useOnSuccess(archive.state, (data) => {
    setPhotos((prev) => prev.filter((m) => m.mediaId !== data.mediaId));
    void loadPhotos();
  });

  async function runPhotoChange(change: () => Promise<unknown>) {
    setBusyPhoto(true);
    setPhotoError(null);
    try {
      await change();
      await loadPhotos();
    } catch (error) {
      setPhotoError(classifyCommerceError(error).message);
    } finally {
      setBusyPhoto(false);
    }
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const order = photos.map((p) => p.mediaId);
    [order[index], order[target]] = [order[target]!, order[index]!];
    void runPhotoChange(() =>
      client.reorderProductMedia({ productId, mediaIds: order, idempotencyKey: generateKey() }),
    );
  }

  async function onPick() {
    setPrepareError(null);
    try {
      const image = await imagePicker();
      if (image) setPicked(image);
    } catch (error) {
      if (error instanceof UnsupportedImageError) setPrepareError(t("pm.unsupportedImage"));
    }
  }

  async function onUpload() {
    if (!picked) return;
    setPreparing(true);
    setPrepareError(null);
    try {
      const prepared = await prepareMediaUpload(
        client,
        { productId, image: picked },
        uploadFetch ?? globalThis.fetch,
      );
      register.submit({
        productId,
        bucket: prepared.bucket,
        path: prepared.path,
        ...(altText.trim() ? { altText: altText.trim() } : {}),
        isPrimary,
      });
    } catch (error) {
      if (error instanceof MediaStorageUnavailableError) {
        setPrepareError(t("pm.uploadUnavailable"));
      } else if (error instanceof MediaUploadFailedError) {
        setPrepareError(t("pm.uploadFailed"));
      } else {
        setPrepareError(classifyCommerceError(error).message);
      }
    } finally {
      setPreparing(false);
    }
  }

  return (
    <View style={productStyles.sectionBody}>
      <Eyebrow>{t("pm.productMedia")}</Eyebrow>
      {photos.length > 0 ? <Body>{t("pm.photoOrderHint")}</Body> : null}
      {photos.length > 0 ? (
        <View style={productStyles.mediaList}>
          {photos.map((media, index) => {
            const draft = drafts[media.mediaId];
            return (
              <Surface
                key={media.mediaId}
                testID={`media-${media.mediaId}`}
                tone="muted"
                style={productStyles.mediaCard}
              >
                {media.previewUri ? (
                  // Photos grow in one after another as the page arrives.
                  <Animated.View entering={growIn(80 + Math.min(index, 6) * 50)}>
                    <Photo
                      uri={media.previewUri}
                      style={productStyles.mediaThumbnail}
                      accessibilityLabel={media.altText ?? t("pm.productImageAlt")}
                    />
                  </Animated.View>
                ) : null}
                <View style={productStyles.mediaMeta}>
                  {media.isPrimary ? <Badge label={t("pm.primary")} /> : null}
                  <TextField
                    label={t("pm.altText")}
                    value={draft ?? media.altText ?? ""}
                    onChangeText={(v) => setDrafts((d) => ({ ...d, [media.mediaId]: v }))}
                    testID={`media-alt-${media.mediaId}`}
                  />
                  {colours.length > 0 ? (
                    <SelectField
                      variant="chips"
                      label={t("pm.photoColour")}
                      testIDPrefix={`media-colour-${media.mediaId}`}
                      options={[
                        { value: ALL_COLOURS, label: t("pm.allColours") },
                        ...colours.map((c) => ({ value: c.colour, label: c.colour })),
                      ]}
                      selected={
                        colours.find(
                          (c) => media.variantId && c.variantIds.includes(media.variantId),
                        )?.colour ?? (media.variantId ? null : ALL_COLOURS)
                      }
                      onSelect={(value) => {
                        const choice = colours.find((c) => c.colour === value);
                        void runPhotoChange(() =>
                          client.updateProductMedia({
                            productId,
                            mediaId: media.mediaId,
                            variantId: choice?.variantIds[0] ?? null,
                            idempotencyKey: generateKey(),
                          }),
                        );
                      }}
                    />
                  ) : null}
                  {draft !== undefined && draft.trim() !== (media.altText ?? "") ? (
                    <TextButton
                      label={t("pm.saveDescription")}
                      icon="content-save-outline"
                      testID={`media-alt-save-${media.mediaId}`}
                      onPress={() =>
                        void runPhotoChange(() =>
                          client.updateProductMedia({
                            productId,
                            mediaId: media.mediaId,
                            altText: draft.trim() || null,
                            idempotencyKey: generateKey(),
                          }),
                        )
                      }
                    />
                  ) : null}
                </View>
                <View style={[productStyles.mediaMeta, { alignItems: "flex-end" }]}>
                  <RowMenu
                    testID={`media-menu-${media.mediaId}`}
                    disabled={archive.state.status === "submitting" || busyPhoto}
                    items={[
                      !media.isPrimary && {
                        key: "main",
                        label: t("pm.makeMain"),
                        icon: "star-outline",
                        testID: `media-main-${media.mediaId}`,
                        onPress: () =>
                          void runPhotoChange(() =>
                            client.updateProductMedia({
                              productId,
                              mediaId: media.mediaId,
                              isPrimary: true,
                              idempotencyKey: generateKey(),
                            }),
                          ),
                      },
                      index > 0 && {
                        key: "up",
                        label: t("pm.moveEarlier"),
                        icon: "arrow-up",
                        testID: `media-up-${media.mediaId}`,
                        onPress: () => move(index, -1),
                      },
                      index < photos.length - 1 && {
                        key: "down",
                        label: t("pm.moveLater"),
                        icon: "arrow-down",
                        testID: `media-down-${media.mediaId}`,
                        onPress: () => move(index, 1),
                      },
                      {
                        key: "remove",
                        label: t("pm.removeImage"),
                        icon: "trash-can-outline",
                        danger: true,
                        testID: `media-archive-${media.mediaId}`,
                        confirm: {
                          title: t("pm.removeImageTitle"),
                          message: t("pm.removeImageMessage"),
                          confirmLabel: t("pm.removeImage"),
                        },
                        onPress: () => archive.submit({ productId, mediaId: media.mediaId }),
                      },
                    ]}
                  />
                </View>
              </Surface>
            );
          })}
        </View>
      ) : null}
      {photoError ? <Notice tone="danger" message={photoError} testID="media-photo-error" /> : null}

      <Divider />
      <SectionHeading title={t("pm.addImage")} detail={t("pm.imageFormats")} />
      <PrimaryButton
        label={picked ? t("pm.chooseDifferent") : t("pm.chooseImage")}
        icon="image-plus"
        variant="secondary"
        testID="media-pick"
        onPress={() => void onPick()}
      />
      {picked ? (
        <>
          {picked.previewUri ? (
            <Animated.View entering={growIn()}>
              <Photo
                uri={picked.previewUri}
                style={productStyles.mediaPreview}
                accessibilityLabel={t("pm.selectedPreview")}
              />
            </Animated.View>
          ) : null}
          <Body testID="media-picked">
            {t("pm.selected", { name: picked.fileName ?? picked.contentType })}
          </Body>
          <TextField
            label={t("pm.altText")}
            value={altText}
            onChangeText={setAltText}
            testID="media-alt"
          />
          <SelectField
            label={t("pm.primaryImage")}
            options={[
              { value: "no", label: t("pm.primaryNo") },
              { value: "yes", label: t("pm.primaryYes") },
            ]}
            selected={isPrimary ? "yes" : "no"}
            onSelect={(v) => setIsPrimary(v === "yes")}
            testIDPrefix="media-primary"
          />
          <PrimaryButton
            label={
              preparing
                ? t("pm.uploading")
                : register.state.status === "submitting"
                  ? t("pm.registering")
                  : t("pm.uploadRegister")
            }
            icon="cloud-upload-outline"
            testID="media-upload"
            disabled={preparing || register.state.status === "submitting"}
            onPress={() => void onUpload()}
          />
        </>
      ) : null}
      {prepareError ? (
        <Notice
          tone="danger"
          title={t("pm.imageNotUploaded")}
          message={prepareError}
          testID="media-prepare-error"
        />
      ) : null}
      {register.state.status === "success" ? (
        <Notice tone="success" message={t("pm.imageRegistered")} testID="media-success" />
      ) : null}
      {register.state.status === "error" ? (
        <CatalogWriteError
          state={register.state}
          mutation={register}
          onRefresh={reload}
          testID="media-error"
        />
      ) : null}
      {archive.state.status === "error" ? (
        <CatalogWriteError
          state={archive.state}
          mutation={archive}
          onRefresh={reload}
          testID="media-archive-error"
        />
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------------------------------

/** Valid internal status transitions, mirrored from the contract's draft/active/archived model. The
 * server remains authoritative and rejects anything invalid with INVALID_LIFECYCLE_TRANSITION. */
function nextStatuses(status: ProductStatus): ProductStatus[] {
  switch (status) {
    case "draft":
      return ["active", "archived"];
    case "active":
      return ["draft", "archived"];
    case "archived":
      // Archive is reversible (API migration 20261202120000): reactivate straight to active, or to draft.
      return ["active", "draft"];
  }
}

function LifecycleSection({
  client,
  productId,
  status,
  generateKey,
  reload,
  observationStore,
}: {
  client: TenantCommerceClient;
  productId: string;
  status: ProductStatus;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
  observationStore: CatalogObservationStore;
}) {
  const { productStyles } = useStyles();
  const { t } = useI18n();
  const undoToast = useUndoToast();
  const [archiveReason, setArchiveReason] = useState("");
  // The status a product had before it was archived, so the toast's Undo can put it back.
  const [archivedFrom, setArchivedFrom] = useState<ProductStatus | null>(null);
  const mutation = useMutation(
    (args: { productId: string; status: ProductStatus; archiveReason?: string }, key) =>
      setProductStatus(client, args, key),
    generateKey,
  );
  useOnSuccess(mutation.state, (data) => {
    observationStore.record(productId, {
      status: data.status,
      storefrontStatus: data.storefrontStatus,
    });
    reload();
    if (data.status === "archived" && archivedFrom) {
      const restoreTo = archivedFrom;
      setArchivedFrom(null);
      // Archiving is reversible, so offer a one-tap undo (a normal, server-checked status change).
      undoToast(
        t("pm.archivedToast"),
        () => setProductStatus(client, { productId, status: restoreTo }, generateKey()),
        reload,
      );
    }
  });

  const targets = nextStatuses(status);
  const busy = mutation.state.status === "submitting";

  return (
    <View style={productStyles.sectionBody}>
      <Eyebrow>{t("pm.lifecycle")}</Eyebrow>
      <Notice message={t("pm.currentStatusArchive", { status })} />
      {targets.includes("active") ? (
        <PrimaryButton
          label={status === "archived" ? t("pm.reactivate") : t("pm.activate")}
          icon={status === "archived" ? "restore" : "check-circle-outline"}
          testID="lifecycle-active"
          disabled={busy}
          onPress={() => mutation.submit({ productId, status: "active" })}
        />
      ) : null}
      {targets.includes("draft") ? (
        <PrimaryButton
          label={status === "archived" ? t("pm.restoreToDraft") : t("pm.moveToDraft")}
          icon="file-document-edit-outline"
          variant="secondary"
          testID="lifecycle-draft"
          disabled={busy}
          onPress={() => mutation.submit({ productId, status: "draft" })}
        />
      ) : null}
      {targets.includes("archived") ? (
        <>
          <TextField
            label={t("pm.archiveReason")}
            value={archiveReason}
            onChangeText={setArchiveReason}
            testID="lifecycle-archive-reason"
          />
          <ConfirmButton
            label={t("pm.archiveProduct")}
            confirmLabel={t("pm.confirmArchive")}
            testID="lifecycle-archive"
            disabled={busy}
            onConfirm={() => {
              setArchivedFrom(status);
              mutation.submit({
                productId,
                status: "archived",
                ...(archiveReason.trim() ? { archiveReason: archiveReason.trim() } : {}),
              });
            }}
          />
        </>
      ) : null}
      {mutation.state.status === "success" ? (
        <Notice
          tone="success"
          testID="lifecycle-success"
          message={t("pm.statusNow", { status: mutation.state.data.status })}
        />
      ) : null}
      {mutation.state.status === "error" ? (
        <CatalogWriteError
          state={mutation.state}
          mutation={mutation}
          onRefresh={reload}
          testID="lifecycle-error"
        />
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const productStyles = StyleSheet.create({
    summaryCard: { gap: spacing.lg },
    summaryTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    summaryIcon: {
      width: 56,
      height: 56,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.lg,
      backgroundColor: colors.brand,
    },
    summaryCopy: { flex: 1, gap: spacing.xs },
    summaryMeta: { color: colors.inkMuted, ...typography.caption },
    badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    publicationCard: { gap: spacing.lg },
    sectionIntro: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    accentIcon: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.surface,
    },
    sectionIntroCopy: { flex: 1, gap: 2 },
    sectionTitle: { color: colors.ink, ...typography.sectionTitle },
    sectionDescription: { color: colors.inkMuted, ...typography.caption },
    expandedSection: { borderColor: colors.brandSoftStrong, gap: spacing.lg },
    sectionBody: { gap: spacing.md },
    variantList: { gap: spacing.md },
    variantCard: { gap: spacing.sm, shadowOpacity: 0, elevation: 0 },
    variantTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    variantIcon: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
      backgroundColor: colors.brandSoft,
    },
    variantName: { flex: 1, color: colors.ink, ...typography.cardTitle },
    mediaList: { gap: spacing.md },
    mediaCard: { gap: spacing.md, shadowOpacity: 0, elevation: 0 },
    mediaThumbnail: { width: 112, height: 112, borderRadius: radius.md },
    mediaPreview: { width: 152, height: 152, borderRadius: radius.lg },
    mediaMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  });
  return { colors, productStyles };
});
