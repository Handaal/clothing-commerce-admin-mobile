import type { StorefrontContent, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

import {
  MediaStorageUnavailableError,
  MediaUploadFailedError,
  UnsupportedImageError,
  type ImagePicker,
  type PickedImage,
} from "../catalog/media";
import { deviceImagePicker } from "../catalog/device-image-picker";
import { getPublicMediaBaseUrl } from "../config/env";
import { useI18n } from "../i18n";
import { ArabicTextSection } from "./ArabicTextSection";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import {
  AsyncBlock,
  MultiPicker,
  productWebsiteHint,
  useCatalogCollections,
  useCatalogProducts,
} from "../merchandising/pickers";
import { errorHeading, isRetryable } from "../products/display";
import { describePromotionWriteError } from "../promotions/write-errors";
import {
  Body,
  FieldError,
  FormSection,
  LoadingBlock,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  SelectField,
  TextButton,
  TextField,
} from "../ui/components";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useToast } from "../ui/Toast";
import { useAsync } from "../ui/useAsync";
import { useMutation } from "../ui/useMutation";
import {
  buildContentRequest,
  contentToForm,
  MAX_FEATURED_COLLECTIONS,
  MAX_FEATURED_PRODUCTS,
  validateContentForm,
  type StorefrontContentErrors,
  type StorefrontContentForm,
} from "./content-form";
import { HeroProductEditor } from "./HeroProductEditor";

export type StorefrontContentClient = Pick<
  TenantCommerceClient,
  | "getStorefrontContent"
  | "updateStorefrontContent"
  | "createStorefrontHeroImageIntent"
  | "listProducts"
  | "listCollections"
  | "listProductMedia"
> &
  // SDK 0.73: the hero's Arabic text (optional so narrow fakes still fit).
  Partial<Pick<TenantCommerceClient, "listStorefrontTranslations" | "updateStorefrontTranslation">>;

/**
 * Home-page editor: the hero (eyebrow, headline, subtitle, button, image) and the curated featured
 * products and collections, in display order. Structured content only — the website owns the layout.
 * Authorized by catalog.author (the API enforces it; the capability flag only guides the UI).
 */
export function StorefrontContentScreen({
  client,
  canManage,
  onBack,
  imagePicker = deviceImagePicker,
  generateIdempotencyKey = secureIdempotencyKey,
  fetchImpl = globalThis.fetch,
}: {
  client: StorefrontContentClient;
  canManage: boolean;
  onBack: () => void;
  imagePicker?: ImagePicker;
  generateIdempotencyKey?: IdempotencyKeyFactory;
  fetchImpl?: typeof globalThis.fetch;
}) {
  const { t } = useI18n();
  const header = (
    <PageHeader
      eyebrow={t("storefront.title")}
      title={t("sfContent.title")}
      icon="home-edit-outline"
      onBack={onBack}
    />
  );
  const load = useCallback(() => client.getStorefrontContent(), [client]);
  const { state, reload } = useAsync<StorefrontContent>(load);

  if (!canManage) {
    return (
      <ScrollScreen>
        {header}
        <Notice
          tone="warning"
          title={t("sfContent.accessTitle")}
          message={t("sfContent.accessBody")}
        />
      </ScrollScreen>
    );
  }
  if (state.status === "loading") {
    return (
      <ScrollScreen>
        {header}
        <LoadingBlock variant="detail" label={t("sfContent.loading")} />
      </ScrollScreen>
    );
  }
  if (state.status === "error") {
    return (
      <ScrollScreen>
        {header}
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
  return (
    <ContentEditor
      key={state.data.updatedAt ?? "new"}
      header={header}
      onReload={reload}
      initial={state.data}
      client={client}
      imagePicker={imagePicker}
      generateIdempotencyKey={generateIdempotencyKey}
      fetchImpl={fetchImpl}
    />
  );
}

function ContentEditor({
  header,
  onReload,
  initial,
  client,
  imagePicker,
  generateIdempotencyKey,
  fetchImpl,
}: {
  header: React.ReactNode;
  /** Re-read the live home page (after someone else saved it). */
  onReload: () => void;
  initial: StorefrontContent;
  client: StorefrontContentClient;
  imagePicker: ImagePicker;
  generateIdempotencyKey: IdempotencyKeyFactory;
  fetchImpl: typeof globalThis.fetch;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  const toast = useToast();
  const [form, setForm] = useState<StorefrontContentForm>(() => contentToForm(initial));
  // The version this editor started from: a save from an older copy is refused (409) instead of
  // silently replacing a change made meanwhile on the POS or another phone.
  const [version, setVersion] = useState<string | null>(initial.updatedAt);
  const [stale, setStale] = useState(false);
  const [errors, setErrors] = useState<StorefrontContentErrors>({});
  const [preview, setPreview] = useState<string | null>(null);
  const [mobilePreview, setMobilePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState<"image" | "mobileImage" | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const products = useCatalogProducts(client);
  const collections = useCatalogCollections(client);
  const mediaBase = getPublicMediaBaseUrl();

  const producer = useCallback(
    (request: ReturnType<typeof buildContentRequest>, idempotencyKey: string) =>
      client.updateStorefrontContent({ ...request, idempotencyKey }),
    [client],
  );
  const mutation = useMutation(producer, generateIdempotencyKey, {
    onSuccess: (saved) => {
      setVersion(saved.updatedAt);
      setForm(contentToForm(saved));
      toast.success(t("sfContent.savedToast"), { title: t("sfContent.savedTitle") });
      mutation.reset();
    },
    onError: (error) => {
      if (error.code === "STOREFRONT_CONTENT_CHANGED") setStale(true);
      const described = describePromotionWriteError(error);
      toast.error(described.message, { title: described.heading });
    },
  });

  function update<K extends keyof StorefrontContentForm>(key: K, value: StorefrontContentForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function pickImage(target: "image" | "mobileImage" = "image") {
    setUploadError(null);
    let image: PickedImage | null;
    try {
      image = await imagePicker();
    } catch (error) {
      if (error instanceof UnsupportedImageError) setUploadError(t("pm.unsupportedImage"));
      image = null;
    }
    if (!image) return;
    setUploading(target);
    try {
      const intent = await client.createStorefrontHeroImageIntent({
        contentType: image.contentType,
        ...(image.fileName ? { fileName: image.fileName.slice(0, 200) } : {}),
      });
      if (!intent.uploadUrl) throw new MediaStorageUnavailableError();
      const response = await fetchImpl(intent.uploadUrl, {
        method: "PUT",
        headers: { "content-type": intent.contentType },
        body: image.body,
      });
      if (!response.ok) throw new MediaUploadFailedError(response.status);
      update(target, { bucket: intent.bucket, path: intent.path });
      if (target === "image") setPreview(image.previewUri ?? null);
      else setMobilePreview(image.previewUri ?? null);
      toast.success(t("sfContent.imageUploaded"));
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : t("sfContent.imageFailed"));
    } finally {
      setUploading(null);
    }
  }

  function save() {
    const next = validateContentForm(form);
    setErrors(next);
    if (Object.values(next).some(Boolean)) {
      toast.error(t("common.fixHighlightedSave"));
      return;
    }
    mutation.submit(buildContentRequest(form, version));
  }

  const imageUri =
    preview ??
    (form.image && mediaBase ? `${mediaBase}/${form.image.bucket}/${form.image.path}` : null);
  const mobileImageUri =
    mobilePreview ??
    (form.mobileImage && mediaBase
      ? `${mediaBase}/${form.mobileImage.bucket}/${form.mobileImage.path}`
      : null);
  const saving = mutation.state.status === "submitting";

  return (
    <ScrollScreen>
      {header}
      <Notice message={t("sfContent.intro")} />

      <FormSection title={t("sfContent.heroSection")} icon="image-area">
        <SelectField
          label={t("sfContent.layout")}
          selected={form.layout}
          onSelect={(value) => update("layout", value as typeof form.layout)}
          testIDPrefix="hero-layout"
          options={[
            { value: "split", label: t("sfContent.layoutSplit") },
            { value: "full_image", label: t("sfContent.layoutFull") },
          ]}
        />
        <Body>
          {form.layout === "full_image"
            ? t("sfContent.layoutFullHint")
            : t("sfContent.layoutSplitHint")}
        </Body>
        <View
          style={[styles.heroImage, form.layout === "full_image" ? styles.heroImageWide : null]}
          testID="hero-image-preview"
        >
          {imageUri ? (
            <Image
              source={{ uri: imageUri }}
              style={styles.heroImageFill}
              resizeMode="cover"
              accessibilityLabel={form.imageAlt || t("sfContent.heroImage")}
            />
          ) : (
            <Text style={styles.heroPlaceholder}>
              {form.image
                ? t("sfContent.imageSaved", { path: form.image.path })
                : t("sfContent.noImage")}
            </Text>
          )}
        </View>
        <View style={styles.imageActions}>
          <PrimaryButton
            label={
              uploading === "image"
                ? t("sfContent.uploading")
                : form.image
                  ? t("sfContent.replaceImage")
                  : t("sfContent.chooseImage")
            }
            icon="image-plus"
            variant="secondary"
            disabled={uploading !== null || saving}
            testID="hero-image-pick"
            onPress={() => void pickImage("image")}
          />
          {form.image ? (
            <TextButton
              label={t("sfContent.removeImage")}
              testID="hero-image-remove"
              onPress={() => {
                update("image", null);
                setPreview(null);
              }}
            />
          ) : null}
        </View>
        <FieldError message={uploadError ?? errors.image} testID="hero-image-error" />
        {form.layout === "full_image" ? (
          <View style={{ gap: spacing.sm }}>
            <Body>{t("sfContent.mobileImageHint")}</Body>
            {mobileImageUri ? (
              <View style={styles.heroImagePhone} testID="hero-mobile-image-preview">
                <Image
                  source={{ uri: mobileImageUri }}
                  style={styles.heroImageFill}
                  resizeMode="cover"
                  accessibilityLabel={t("sfContent.mobileImage")}
                />
              </View>
            ) : null}
            <View style={styles.imageActions}>
              <PrimaryButton
                label={
                  uploading === "mobileImage"
                    ? t("sfContent.uploading")
                    : form.mobileImage
                      ? t("sfContent.replaceMobileImage")
                      : t("sfContent.chooseMobileImage")
                }
                icon="cellphone"
                variant="secondary"
                disabled={uploading !== null || saving}
                testID="hero-mobile-image-pick"
                onPress={() => void pickImage("mobileImage")}
              />
              {form.mobileImage ? (
                <TextButton
                  label={t("sfContent.removeImage")}
                  testID="hero-mobile-image-remove"
                  onPress={() => {
                    update("mobileImage", null);
                    setMobilePreview(null);
                  }}
                />
              ) : null}
            </View>
          </View>
        ) : null}
        {form.image ? (
          <TextField
            label={t("sfContent.imageAlt")}
            value={form.imageAlt}
            onChangeText={(v) => update("imageAlt", v)}
            hint={t("sfContent.imageAltHint")}
            testID="hero-image-alt"
            error={errors.imageAlt}
          />
        ) : null}
        <TextField
          label={t("sfContent.eyebrow")}
          value={form.eyebrow}
          onChangeText={(v) => update("eyebrow", v)}
          placeholder={t("sfContent.eyebrowPlaceholder")}
          hint={t("sfContent.hideHint")}
          testID="hero-eyebrow"
          error={errors.eyebrow}
        />
        <TextField
          label={t("sfContent.headline")}
          value={form.title}
          onChangeText={(v) => update("title", v)}
          placeholder={t("sfContent.headlinePlaceholder")}
          testID="hero-title"
          error={errors.title}
        />
        <TextField
          label={t("sfContent.subtitle")}
          value={form.subtitle}
          onChangeText={(v) => update("subtitle", v)}
          multiline
          hint={t("sfContent.hideHint")}
          testID="hero-subtitle"
          error={errors.subtitle}
        />
        <TextField
          label={t("sfContent.ctaLabel")}
          value={form.ctaLabel}
          onChangeText={(v) => update("ctaLabel", v)}
          placeholder={t("sfContent.ctaLabelPlaceholder")}
          testID="hero-cta-label"
          error={errors.ctaLabel}
        />
        <TextField
          label={t("sfContent.ctaHref")}
          value={form.ctaHref}
          onChangeText={(v) => update("ctaHref", v)}
          placeholder="/catalog"
          hint={t("sfContent.ctaHrefHint")}
          testID="hero-cta-href"
          error={errors.ctaHref}
        />
        {form.layout === "split" ? (
          <HeroProductEditor
            client={client}
            form={form}
            errors={errors}
            products={products.state}
            reloadProducts={products.reload}
            update={update}
          />
        ) : null}
      </FormSection>
      <ArabicTextSection client={client} entityType="home" entityId="home" />

      <FormSection title={t("sfContent.featuredSection")} icon="star-outline">
        <Body>{t("sfContent.featuredHelp")}</Body>
        <TextField
          label={t("sfContent.featuredHeading")}
          value={form.featuredHeading}
          onChangeText={(v) => update("featuredHeading", v)}
          placeholder={t("sfContent.featuredHeadingPlaceholder")}
          testID="featured-heading"
          error={errors.featuredHeading}
        />
        <AsyncBlock
          state={products.state}
          reload={products.reload}
          loadingLabel={t("merch.loadingProducts")}
        >
          {(items) => (
            <MultiPicker
              items={items}
              selected={form.featuredProductIds}
              onChange={(v) => update("featuredProductIds", v)}
              ordered
              max={MAX_FEATURED_PRODUCTS}
              describe={productWebsiteHint}
              error={errors.featuredProductIds}
              testIDPrefix="featured-products"
            />
          )}
        </AsyncBlock>
      </FormSection>

      <FormSection title={t("sfContent.collectionsSection")} icon="shape-outline">
        <Body>{t("sfContent.collectionsHelp")}</Body>
        <AsyncBlock
          state={collections.state}
          reload={collections.reload}
          loadingLabel={t("merch.loadingCollections")}
        >
          {(items) =>
            items.length === 0 ? (
              <Notice message={t("merch.noCollections")} />
            ) : (
              <MultiPicker
                items={items}
                selected={form.featuredCollectionIds}
                onChange={(v) => update("featuredCollectionIds", v)}
                ordered
                max={MAX_FEATURED_COLLECTIONS}
                describe={(item) => (item.status === "active" ? null : item.status)}
                error={errors.featuredCollectionIds}
                testIDPrefix="featured-collections"
              />
            )
          }
        </AsyncBlock>
      </FormSection>

      {stale ? (
        <Notice
          tone="warning"
          testID="storefront-content-stale"
          title={t("sfContent.changedTitle")}
          message={t("sfContent.changedMsg")}
          action={
            <TextButton label={t("sfContent.reloadLatest")} icon="refresh" onPress={onReload} />
          }
        />
      ) : null}
      <PrimaryButton
        label={saving ? t("common.saving") : t("sfContent.save")}
        icon="content-save-outline"
        disabled={saving || uploading !== null}
        testID="storefront-content-save"
        onPress={save}
      />
    </ScrollScreen>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    heroImage: {
      height: 180,
      borderRadius: radius.md,
      overflow: "hidden",
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    heroImageFill: { width: "100%", height: "100%" },
    heroImageWide: { aspectRatio: 16 / 9 },
    heroImagePhone: {
      width: 140,
      aspectRatio: 9 / 16,
      borderRadius: radius.md,
      overflow: "hidden",
    },
    heroPlaceholder: {
      color: colors.inkMuted,
      ...typography.caption,
      padding: spacing.md,
      textAlign: "center",
    },
    imageActions: { flexDirection: "row", alignItems: "center", gap: spacing.md, flexWrap: "wrap" },
  });
  return { colors, styles };
});
