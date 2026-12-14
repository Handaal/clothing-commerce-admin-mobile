import type { ReceiptDesign } from "@shifted/clothing-commerce-sdk";

export type SettingsStatus = "active" | "inactive" | "archived";

export interface BusinessSettings {
  id: string;
  slug: string;
  displayName: string;
  legalName: string;
  contactEmail: string;
  contactPhone: string;
  timezone: string;
  country: string;
  taxIdentifier: string;
  defaultCurrency: string;
  /** SDK 0.70: the hour (0–23, business time zone) a business day starts; a day is 24 hours from it. */
  businessDayStartHour: number;
  /** SDK 0.80: hours a cashier's shift lasts, never past its business day; null = until the day ends. */
  shiftDurationHours: number | null;
  /** SDK 0.80: a cashier works one shift per business day. */
  oneShiftPerDay: boolean;
  /** SDK 0.71: biggest instant discount (%) a cashier may give without a manager; 100 = no limit. */
  cashierDiscountLimitPercent: number;
  /** SDK 0.71: returns at the till need a manager's username + override password. */
  requireRefundApproval: boolean;
}

export type BusinessSettingsDraft = Omit<BusinessSettings, "id" | "slug">;

export interface BrandSettings {
  id: string;
  code: string;
  displayName: string;
  legalName: string;
  status: SettingsStatus;
}

export type BrandSettingsDraft = Omit<BrandSettings, "id">;

export interface BranchSettings {
  id: string;
  code: string;
  displayName: string;
  timezone: string;
  address: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
  contactEmail: string;
  contactPhone: string;
  fulfillmentEnabled: boolean;
  clickAndCollectEnabled: boolean;
  defaultInventoryLocationId: string | null;
  receiptFooter: string;
  eligibleBrandIds?: string[];
  status: SettingsStatus;
}

export type BranchSettingsDraft = Omit<BranchSettings, "id">;

export interface CapabilityFlags {
  sellable?: boolean;
  receiving: boolean;
  transferOrigin: boolean;
  transferDestination: boolean;
  fulfillment: boolean;
}

export interface WarehouseSettings {
  id: string;
  code: string;
  displayName: string;
  timezone: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  region: string;
  postalCode: string;
  countryCode: string;
  contactEmail: string;
  contactPhone: string;
  status: SettingsStatus;
  capabilities: CapabilityFlags;
}

export type WarehouseSettingsDraft = Omit<WarehouseSettings, "id" | "status">;

export interface InventoryLocationSettings {
  id: string;
  code: string;
  displayName: string;
  parentId: string;
  parentName: string;
  parentKind: "branch" | "warehouse";
  locationType: string;
  status: SettingsStatus;
  capabilities: CapabilityFlags;
}

export interface InventoryLocationSettingsDraft {
  code: string;
  displayName: string;
  parentId: string;
  parentKind: "branch" | "warehouse";
  locationType: string;
  capabilities: CapabilityFlags;
}

export interface RegisterSettings {
  id: string;
  code: string;
  displayName: string;
  branchId: string;
  branchName: string;
  defaultInventoryLocationId: string | null;
  sellingCurrency: string;
  status: SettingsStatus;
}

export type RegisterSettingsDraft = Omit<RegisterSettings, "id" | "branchName">;

export interface DeviceSettings {
  id: string;
  displayName: string;
  installationId: string;
  deviceType: string;
  status: "enrolled" | "active" | "revoked";
  clientVersion: string | null;
  platform: string | null;
  osVersion: string | null;
  registerId: string | null;
  registerName: string | null;
  lastSeenAt: string | null;
}

export interface StorefrontSettings {
  brandId: string;
  brandName: string;
  fulfillmentInventoryLocationId: string;
  currency: string;
  codEnabled: boolean;
  /** SDK 0.68: the brand the website sells under (its delivery fees and COD are the live ones). */
  isWebsiteBrand?: boolean;
}

export interface ReturnsSettings {
  enabled: boolean;
  windowDays: number | null;
  manualRefundsEnabled: boolean;
  maxManualRefundMinor: number | null;
  allowedReasons?: string[];
}

export interface CommerceSettings {
  storefront: StorefrontSettings;
  storefronts: StorefrontSettings[];
  returns: ReturnsSettings;
}

/** The business-wide receipt design plus the details of one branch, for the preview. */
export interface ReceiptSettings {
  design: ReceiptDesign;
  taxIdentifier: string;
  businessName: string;
  branchId: string | null;
  branchName: string;
  addressLines: string[];
  phone: string;
  /** The branch footer from before SDK 0.66; printed only while the design has no bottom line. */
  branchFooter: string;
}

export interface ReceiptSettingsDraft {
  design: ReceiptDesign;
  taxIdentifier: string;
}

export interface SettingsOption {
  id: string;
  label: string;
  parentId?: string;
  parentKind?: "branch" | "warehouse";
}

export interface InventorySettingsOverview {
  warehouses: WarehouseSettings[];
  locations: InventoryLocationSettings[];
}
