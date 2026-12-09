import type { SaveShopSetupStepRequest, ShopSetup } from "@shifted/clothing-commerce-sdk";
import { useState } from "react";

import { useI18n } from "../i18n";
import {
  Body,
  Disclosure,
  FormSection,
  NumberField,
  PrimaryButton,
  TextButton,
  TextField,
  Toggle,
} from "../ui/components";

/** Tills a business can create during setup; the API enforces the same limit. */
const MAX_TILLS = 20;

export interface SetupStageProps {
  data: ShopSetup;
  onSave: (input: SaveShopSetupStepRequest) => void;
}

export function BusinessStage({ data, onSave }: SetupStageProps) {
  const { t } = useI18n();
  const { business } = data;
  const [name, setName] = useState(business.displayName);
  const [phone, setPhone] = useState(business.contactPhone ?? "");
  const [legal, setLegal] = useState(business.legalName ?? "");
  const [tax, setTax] = useState(business.taxIdentifier ?? "");
  const [email, setEmail] = useState(business.contactEmail ?? "");
  const [checked, setChecked] = useState(false);
  const missing = checked && !name.trim() ? t("setup.required") : null;
  return (
    <>
      <FormSection title={t("setup.title.business")} icon="storefront-outline">
        <TextField
          label={t("setup.businessName")}
          value={name}
          onChangeText={setName}
          error={missing}
          testID="setup-businessName"
          required
        />
        <TextField label={t("setup.phone")} value={phone} onChangeText={setPhone} />
        <Disclosure label={t("setup.optional")}>
          <TextField label={t("setup.legalName")} value={legal} onChangeText={setLegal} />
          <TextField label={t("setup.tax")} value={tax} onChangeText={setTax} />
          <TextField
            label={t("setup.email")}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
          />
        </Disclosure>
      </FormSection>
      <PrimaryButton
        label={t("setup.continue")}
        testID="setup-save"
        onPress={() => {
          setChecked(true);
          if (!name.trim()) return;
          onSave({
            step: "business",
            expectedVersion: data.version,
            profile: {
              displayName: name.trim(),
              legalName: legal.trim() || null,
              contactPhone: phone.trim() || null,
              contactEmail: email.trim() || null,
              taxIdentifier: tax.trim() || null,
            },
          });
        }}
      />
    </>
  );
}

export function ShopStage({ data, onSave }: SetupStageProps) {
  const { t } = useI18n();
  const [shop, setShop] = useState(data.shop?.displayName ?? t("setup.default.shop"));
  const [brand, setBrand] = useState(data.brand?.displayName ?? data.business.displayName);
  const [address, setAddress] = useState(data.shop?.addressLine1 ?? "");
  const [city, setCity] = useState(data.shop?.city ?? "");
  const [phone, setPhone] = useState(
    (data.shop ? data.shop.contactPhone : data.business.contactPhone) ?? "",
  );
  const [stock, setStock] = useState(data.shopStock?.displayName ?? t("setup.default.stock"));
  const [separate, setSeparate] = useState(data.warehouse !== null);
  const [warehouse, setWarehouse] = useState(
    data.warehouse?.displayName ?? t("setup.default.warehouse"),
  );
  const [checked, setChecked] = useState(false);
  const required = (value: string) => (checked && !value.trim() ? t("setup.required") : null);
  const complete = [shop, brand, stock, ...(separate ? [warehouse] : [])].every((v) => v.trim());
  return (
    <>
      <FormSection title={t("setup.shopSection")} icon="store-outline">
        <TextField
          label={t("setup.shopName")}
          value={shop}
          onChangeText={setShop}
          error={required(shop)}
          testID="setup-shopName"
          required
        />
        <TextField
          label={t("setup.brandName")}
          value={brand}
          onChangeText={setBrand}
          hint={t("setup.brandHint")}
          error={required(brand)}
          testID="setup-brandName"
          required
        />
        <TextField label={t("setup.address")} value={address} onChangeText={setAddress} />
        <TextField label={t("setup.city")} value={city} onChangeText={setCity} />
        <TextField label={t("setup.phone")} value={phone} onChangeText={setPhone} />
      </FormSection>
      <FormSection title={t("setup.stockSection")} icon="warehouse">
        <Body>{t("setup.stockHint")}</Body>
        <TextField
          label={t("setup.stockName")}
          value={stock}
          onChangeText={setStock}
          error={required(stock)}
          required
        />
        <Toggle
          label={t("setup.warehouse")}
          value={separate}
          onValueChange={setSeparate}
          testID="setup-warehouse"
        />
        {separate ? (
          <TextField
            label={t("setup.warehouseName")}
            value={warehouse}
            onChangeText={setWarehouse}
            error={required(warehouse)}
            testID="setup-warehouseName"
            required
          />
        ) : null}
      </FormSection>
      <PrimaryButton
        label={t("setup.continue")}
        testID="setup-save"
        onPress={() => {
          setChecked(true);
          if (!complete) return;
          onSave({
            step: "shop",
            expectedVersion: data.version,
            shopName: shop.trim(),
            brandName: brand.trim(),
            addressLine1: address.trim(),
            city: city.trim(),
            contactPhone: phone.trim(),
            stockName: stock.trim(),
            ...(separate
              ? {
                  warehouseName: warehouse.trim(),
                  warehouseStockName: t("setup.default.warehouseStock"),
                }
              : {}),
          });
        }}
      />
    </>
  );
}

const wholeNumber = (value: string, min: number, max: number): number | null => {
  const text = value.trim();
  if (!/^[0-9]+$/.test(text)) return null;
  const number = Number(text);
  return number >= min && number <= max ? number : null;
};

export function TillsStage({ data, onSave }: SetupStageProps) {
  const { t } = useI18n();
  const [tills, setTills] = useState<{ id?: string; name: string }[]>(() =>
    data.tills.length > 0
      ? data.tills.map((till) => ({ id: till.id, name: till.displayName }))
      : [{ name: t("setup.default.till", { number: 1 }) }],
  );
  const [footer, setFooter] = useState(data.shop?.receiptFooter ?? "");
  const [returns, setReturns] = useState(data.returns.enabled);
  const [days, setDays] = useState(String(data.returns.windowDays ?? 14));
  const [manual, setManual] = useState(data.returns.manualRefundsEnabled);
  const [low, setLow] = useState(String(data.business.lowStockThreshold));
  const [checked, setChecked] = useState(false);

  const names = tills.map((till) => till.name.trim().toLowerCase());
  const tillError = (index: number) =>
    !names[index]
      ? t("setup.required")
      : names.indexOf(names[index]!) !== index
        ? t("setup.err.tillSame")
        : null;
  const windowDays = wholeNumber(days, 0, 3650);
  const lowStock = wholeNumber(low, 1, 1000);
  const addTill = () =>
    setTills((current) => {
      const used = new Set(current.map((till) => till.name.trim()));
      let number = current.length + 1;
      while (used.has(t("setup.default.till", { number }))) number += 1;
      return [...current, { name: t("setup.default.till", { number }) }];
    });
  return (
    <>
      <FormSection title={t("setup.tillsSection")} icon="cash-register">
        {tills.map((till, index) => (
          <TillRow
            // Rows have no id until saved and are only added or removed, so position is the identity.
            key={`${till.id ?? "new"}-${index}`}
            number={index + 1}
            name={till.name}
            error={checked ? tillError(index) : null}
            onChange={(name) =>
              setTills((current) =>
                current.map((item, position) => (position === index ? { ...item, name } : item)),
              )
            }
            onRemove={
              tills.length > 1
                ? () => setTills((current) => current.filter((_, position) => position !== index))
                : undefined
            }
          />
        ))}
        {tills.length < MAX_TILLS ? (
          <TextButton
            label={t("setup.addTill")}
            icon="plus"
            onPress={addTill}
            testID="setup-add-till"
          />
        ) : null}
      </FormSection>
      <FormSection title={t("setup.receiptSection")} icon="receipt-text-outline">
        <TextField
          label={t("setup.receiptFooter")}
          value={footer}
          onChangeText={setFooter}
          multiline
        />
      </FormSection>
      <FormSection title={t("setup.returnsSection")} icon="swap-horizontal">
        <Toggle label={t("setup.returnsEnabled")} value={returns} onValueChange={setReturns} />
        {returns ? (
          <>
            <NumberField
              label={t("setup.returnDays")}
              value={days}
              onChangeText={setDays}
              error={checked && windowDays === null ? t("setup.err.days") : null}
              testID="setup-returnDays"
            />
            <Toggle label={t("setup.manualRefunds")} value={manual} onValueChange={setManual} />
          </>
        ) : null}
        <NumberField
          label={t("setup.lowStock")}
          value={low}
          onChangeText={setLow}
          error={checked && lowStock === null ? t("setup.err.lowStock") : null}
          testID="setup-lowStock"
        />
      </FormSection>
      <PrimaryButton
        label={t("setup.continue")}
        testID="setup-save"
        onPress={() => {
          setChecked(true);
          if (tills.some((_, index) => tillError(index)) || lowStock === null) return;
          if (returns && windowDays === null) return;
          onSave({
            step: "tills",
            expectedVersion: data.version,
            tills: tills.map((till) => ({ ...till, name: till.name.trim() })),
            receiptFooter: footer.trim(),
            returnsEnabled: returns,
            returnWindowDays: windowDays ?? data.returns.windowDays ?? 14,
            manualRefundsEnabled: manual,
            lowStockThreshold: lowStock,
          });
        }}
      />
    </>
  );
}

function TillRow({
  number,
  name,
  error,
  onChange,
  onRemove,
}: {
  number: number;
  name: string;
  error: string | null;
  onChange: (name: string) => void;
  onRemove?: () => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <TextField
        label={t("setup.tillName", { number })}
        value={name}
        onChangeText={onChange}
        error={error}
        testID={`setup-till-${number}`}
        required
      />
      {onRemove ? (
        <TextButton
          label={t("setup.removeTill", { number })}
          icon="close"
          onPress={onRemove}
          testID={`setup-remove-till-${number}`}
        />
      ) : null}
    </>
  );
}
