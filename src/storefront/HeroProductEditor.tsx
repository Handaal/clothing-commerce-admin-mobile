import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";

import { getPublicMediaBaseUrl } from "../config/env";
import { useI18n } from "../i18n";
import {
  AsyncBlock,
  MultiPicker,
  productWebsiteHint,
  type ProductItem,
} from "../merchandising/pickers";
import { Body, Checkbox, TextField } from "../ui/components";
import type { AsyncState } from "../ui/useAsync";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import type { StorefrontContentErrors, StorefrontContentForm } from "./content-form";
import { PressableScale } from "../ui/PressableScale";
import { Photo as CachedPhoto } from "../ui/Photo";

type Photo = { id: string; bucket: string; path: string; altText: string | null };

export type HeroProductClient = Pick<TenantCommerceClient, "listProductMedia">;

/**
 * The product shown beside the copy in the "text + product" hero (SDK 0.60): which product (none =
 * the website picks a best seller), which of its photos, the name-tag text and whether the price shows.
 */
export function HeroProductEditor({
  client,
  form,
  errors,
  products,
  reloadProducts,
  update,
}: {
  client: HeroProductClient;
  form: StorefrontContentForm;
  errors: StorefrontContentErrors;
  products: AsyncState<ProductItem[]>;
  reloadProducts: () => void;
  update: <K extends keyof StorefrontContentForm>(key: K, value: StorefrontContentForm[K]) => void;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  const mediaBase = getPublicMediaBaseUrl();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const productId = form.heroProductId;

  useEffect(() => {
    if (!productId) return;
    let cancelled = false;
    client
      .listProductMedia(productId)
      .then(({ media }) => {
        if (!cancelled) setPhotos(media);
      })
      .catch(() => {
        if (!cancelled) setPhotos([]);
      });
    return () => {
      cancelled = true;
    };
  }, [client, productId]);
  const visiblePhotos = productId ? photos : [];

  return (
    <View style={styles.wrap} testID="hero-product-editor">
      <Text style={styles.title}>{t("sfContent.heroProduct")}</Text>
      <Body>{t("sfContent.heroProductHint")}</Body>
      <AsyncBlock
        state={products}
        reload={reloadProducts}
        loadingLabel={t("merch.loadingProducts")}
      >
        {(items) => (
          <MultiPicker
            items={items}
            selected={productId ? [productId] : []}
            onChange={(next) => {
              // Single choice: the newest tick wins; unticking goes back to the automatic pick.
              const id = next.find((value) => value !== productId) ?? "";
              update("heroProductId", id);
              update("heroProductMediaId", "");
            }}
            describe={productWebsiteHint}
            testIDPrefix="hero-product"
          />
        )}
      </AsyncBlock>
      {!productId ? <Body>{t("sfContent.heroProductAuto")}</Body> : null}

      {productId && visiblePhotos.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          <Text style={styles.caption}>{t("sfContent.heroProductPhoto")}</Text>
          <ScrollView horizontal contentContainerStyle={styles.photos}>
            {visiblePhotos.map((photo, index) => {
              const selected = form.heroProductMediaId
                ? form.heroProductMediaId === photo.id
                : index === 0;
              return (
                <PressableScale
                  key={photo.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={
                    photo.altText ?? t("sfContent.heroProductPhotoN", { n: index + 1 })
                  }
                  onPress={() => update("heroProductMediaId", index === 0 ? "" : photo.id)}
                  style={[styles.photo, selected ? styles.photoSelected : null]}
                  testID={`hero-product-photo-${photo.id}`}
                >
                  {mediaBase ? (
                    <CachedPhoto
                      uri={`${mediaBase}/${photo.bucket}/${photo.path}`}
                      style={styles.photoFill}
                      accessibilityLabel={photo.altText ?? undefined}
                    />
                  ) : (
                    <Text style={styles.caption}>{index + 1}</Text>
                  )}
                </PressableScale>
              );
            })}
          </ScrollView>
          {form.image ? <Body>{t("sfContent.heroProductImageWins")}</Body> : null}
        </View>
      ) : null}

      {productId ? (
        <>
          <TextField
            label={t("sfContent.heroProductLabel")}
            value={form.heroProductLabel}
            onChangeText={(v) => update("heroProductLabel", v)}
            hint={t("sfContent.heroProductLabelHint")}
            testID="hero-product-label"
            error={errors.heroProductLabel}
          />
          <Checkbox
            checked={form.heroProductShowPrice}
            onChange={(v) => update("heroProductShowPrice", v)}
            label={t("sfContent.heroProductShowPrice")}
            testID="hero-product-show-price"
          />
        </>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    wrap: { gap: spacing.sm },
    title: { ...typography.label, color: colors.ink },
    caption: { ...typography.caption, color: colors.inkMuted },
    photos: { gap: spacing.sm, paddingVertical: spacing.xs },
    photo: {
      width: 72,
      aspectRatio: 4 / 5,
      borderRadius: radius.md,
      overflow: "hidden",
      borderWidth: 2,
      borderColor: "transparent",
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    photoSelected: { borderColor: colors.brand },
    photoFill: { width: "100%", height: "100%" },
  });
  return { colors, styles };
});
