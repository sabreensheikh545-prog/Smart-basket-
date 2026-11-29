import {
  CartEntry,
  CheckoutAdminSettings,
  DeliveryMethodOption,
  DeliverySettings,
  Product,
  SellerDeliveryBreakdownItem,
  checkPincodeServiceability,
  getCartEntryKey,
  getEffectiveMrp,
} from '../types';

export const PLATFORM_SELLER_ID = 'smart_basket_official';
export const PLATFORM_SELLER_NAME = 'Smart Basket Official';

export interface SellerCartGroup {
  sellerId: string;
  sellerName: string;
  sellerEmail?: string;
  entries: CartEntry[];
  itemCount: number;
  mrpTotal: number;
  subtotal: number;
  productDiscount: number;
  deliveryCharge: number;
  freeDeliveryThreshold: number;
}

export interface CartStockIssue {
  entryKey: string;
  productId: number;
  productName: string;
  requestedQty: number;
  availableStock: number;
  reason: 'out_of_stock' | 'insufficient_stock';
}

export interface CartPincodeValidationResult {
  pincode: string;
  validFormat: boolean;
  serviceable: boolean;
  blocked: boolean;
  unserviceableProductNames: string[];
  zoneLabel?: string;
  estimatedDelivery?: string;
  warning?: string;
}

export interface CartPricingSummary {
  sellerGroups: SellerCartGroup[];
  sellerDeliveryBreakdown: SellerDeliveryBreakdownItem[];
  itemCount: number;
  mrpTotal: number;
  subtotal: number;
  productDiscount: number;
  couponDiscount: number;
  smartCoinsDiscount: number;
  taxRatePercent: number;
  taxInclusive: boolean;
  taxAmount: number;
  deliveryCharge: number;
  baseDeliveryCharge: number;
  deliveryMethod: DeliveryMethodOption | null;
  platformFee: number;
  finalPayable: number;
  totalSavings: number;
}

export function resolveActiveDeliveryMethods(
  checkoutSettings: CheckoutAdminSettings,
  deliverySettings: DeliverySettings
): DeliveryMethodOption[] {
  const configured = Array.isArray(checkoutSettings.deliveryMethods)
    ? checkoutSettings.deliveryMethods.filter((m) => m && m.active)
    : [];
  if (configured.length > 0) {
    return configured;
  }
  return [
    {
      id: 'standard',
      label: 'Standard Delivery',
      description: 'Storefront delivery configured by Admin',
      charge: Math.max(0, Number(deliverySettings.deliveryCharge ?? 40)),
      freeAbove: Math.max(0, Number(deliverySettings.freeDeliveryThreshold ?? 499)),
      estimatedWindow: 'Configured by hub',
      active: true,
    },
  ];
}

export function resolveSelectedDeliveryMethod(
  checkoutSettings: CheckoutAdminSettings,
  deliverySettings: DeliverySettings,
  selectedMethodId?: string
): DeliveryMethodOption {
  const methods = resolveActiveDeliveryMethods(checkoutSettings, deliverySettings);
  if (selectedMethodId) {
    const matched = methods.find((m) => m.id === selectedMethodId);
    if (matched) return matched;
  }
  return methods[0];
}

export function computeSellerCartGroups(params: {
  entries: CartEntry[];
  checkoutSettings: CheckoutAdminSettings;
  deliverySettings: DeliverySettings;
  selectedDeliveryMethodId?: string;
}): {
  groups: SellerCartGroup[];
  deliveryMethod: DeliveryMethodOption;
  totalDeliveryCharge: number;
  baseDeliveryTotal: number;
} {
  const { entries, checkoutSettings, deliverySettings, selectedDeliveryMethodId } = params;
  const deliveryMethod = resolveSelectedDeliveryMethod(
    checkoutSettings,
    deliverySettings,
    selectedDeliveryMethodId
  );

  const methodCharge = Math.max(0, Number(deliveryMethod.charge ?? deliverySettings.deliveryCharge ?? 0));
  const methodFreeAbove =
    deliveryMethod.freeAbove !== undefined && deliveryMethod.freeAbove !== null
      ? Math.max(0, Number(deliveryMethod.freeAbove))
      : Math.max(0, Number(deliverySettings.freeDeliveryThreshold ?? 0));

  const groupMap = new Map<string, SellerCartGroup>();

  entries.forEach((entry) => {
    const sellerId = (entry.product.sellerId || '').trim() || PLATFORM_SELLER_ID;
    const sellerName =
      (entry.product.sellerName || '').trim() ||
      (sellerId === PLATFORM_SELLER_ID ? PLATFORM_SELLER_NAME : 'Verified Marketplace Seller');
    const sellerEmail = (entry.product.sellerEmail || '').trim().toLowerCase() || undefined;
    const qty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
    const unitPrice = Math.max(0, Number(entry.product.price) || 0);
    const unitMrp = getEffectiveMrp(unitPrice, entry.product.mrp);
    const lineSubtotal = Math.round(unitPrice * qty * 100) / 100;
    const lineMrp = Math.round(unitMrp * qty * 100) / 100;

    const existing = groupMap.get(sellerId);
    if (existing) {
      existing.entries.push(entry);
      existing.itemCount += qty;
      existing.mrpTotal = Math.round((existing.mrpTotal + lineMrp) * 100) / 100;
      existing.subtotal = Math.round((existing.subtotal + lineSubtotal) * 100) / 100;
      existing.productDiscount = Math.max(0, Math.round((existing.mrpTotal - existing.subtotal) * 100) / 100);
    } else {
      groupMap.set(sellerId, {
        sellerId,
        sellerName,
        sellerEmail,
        entries: [entry],
        itemCount: qty,
        mrpTotal: lineMrp,
        subtotal: lineSubtotal,
        productDiscount: Math.max(0, Math.round((lineMrp - lineSubtotal) * 100) / 100),
        deliveryCharge: 0,
        freeDeliveryThreshold: methodFreeAbove,
      });
    }
  });

  const groups = Array.from(groupMap.values());
  if (groups.length === 0) {
    return {
      groups: [],
      deliveryMethod,
      totalDeliveryCharge: 0,
      baseDeliveryTotal: 0,
    };
  }

  const combinedSubtotal = groups.reduce((sum, g) => sum + g.subtotal, 0);
  let totalDeliveryCharge = 0;
  let baseDeliveryTotal = 0;

  if (checkoutSettings.perSellerDeliveryEnabled) {
    groups.forEach((group) => {
      baseDeliveryTotal += methodCharge;
      const isFree = methodFreeAbove === 0 || group.subtotal >= methodFreeAbove;
      group.deliveryCharge = isFree ? 0 : Math.round(methodCharge);
      totalDeliveryCharge += group.deliveryCharge;
    });
  } else {
    baseDeliveryTotal = methodCharge;
    const isFree = methodFreeAbove === 0 || combinedSubtotal >= methodFreeAbove;
    totalDeliveryCharge = isFree ? 0 : Math.round(methodCharge);
    // Attribute combined delivery charge proportionally to first seller group for clear display
    groups.forEach((group, idx) => {
      group.deliveryCharge = idx === 0 ? totalDeliveryCharge : 0;
    });
  }

  return {
    groups,
    deliveryMethod,
    totalDeliveryCharge: Math.round(totalDeliveryCharge),
    baseDeliveryTotal: Math.round(baseDeliveryTotal),
  };
}

export function computeCartPricingSummary(params: {
  entries: CartEntry[];
  checkoutSettings: CheckoutAdminSettings;
  deliverySettings: DeliverySettings;
  selectedDeliveryMethodId?: string;
  couponDiscount?: number;
  smartCoinsDiscount?: number;
}): CartPricingSummary {
  const {
    entries,
    checkoutSettings,
    deliverySettings,
    selectedDeliveryMethodId,
    couponDiscount = 0,
    smartCoinsDiscount = 0,
  } = params;

  const { groups, deliveryMethod, totalDeliveryCharge, baseDeliveryTotal } = computeSellerCartGroups({
    entries,
    checkoutSettings,
    deliverySettings,
    selectedDeliveryMethodId,
  });

  const itemCount = groups.reduce((sum, g) => sum + g.itemCount, 0);
  const mrpTotal = Math.round(groups.reduce((sum, g) => sum + g.mrpTotal, 0) * 100) / 100;
  const subtotal = Math.round(groups.reduce((sum, g) => sum + g.subtotal, 0) * 100) / 100;
  const productDiscount = Math.max(0, Math.round((mrpTotal - subtotal) * 100) / 100);
  const cleanCouponDiscount = Math.min(subtotal, Math.max(0, Math.round(couponDiscount * 100) / 100));
  const taxableBase = Math.max(0, Math.round((subtotal - cleanCouponDiscount) * 100) / 100);

  const taxRatePercent = Math.min(28, Math.max(0, Number(checkoutSettings.taxRatePercent || 0)));
  const taxInclusive = checkoutSettings.taxInclusive !== false;
  let taxAmount = 0;
  if (taxRatePercent > 0 && taxableBase > 0) {
    if (taxInclusive) {
      // Tax already included inside selling price — compute informational GST component
      taxAmount = Math.round((taxableBase - taxableBase / (1 + taxRatePercent / 100)) * 100) / 100;
    } else {
      // Tax added on top of discounted subtotal
      taxAmount = Math.round(((taxableBase * taxRatePercent) / 100) * 100) / 100;
    }
  }

  const platformFee = entries.length > 0 ? Math.max(0, Math.round(Number(deliverySettings.platformFee ?? 0))) : 0;
  const extraTaxToAdd = taxInclusive ? 0 : taxAmount;
  const beforeCoins = Math.max(0, taxableBase + extraTaxToAdd + totalDeliveryCharge + platformFee);
  const cleanCoinsDiscount = Math.min(beforeCoins, Math.max(0, Math.round(smartCoinsDiscount)));
  const finalPayable = Math.max(0, Math.round((beforeCoins - cleanCoinsDiscount) * 100) / 100);
  const deliverySaved = Math.max(0, baseDeliveryTotal - totalDeliveryCharge);
  const totalSavings = Math.max(
    0,
    Math.round((productDiscount + cleanCouponDiscount + cleanCoinsDiscount + deliverySaved) * 100) / 100
  );

  return {
    sellerGroups: groups,
    sellerDeliveryBreakdown: groups.map((g) => ({
      sellerId: g.sellerId,
      sellerName: g.sellerName,
      sellerEmail: g.sellerEmail,
      itemCount: g.itemCount,
      subtotal: g.subtotal,
      deliveryCharge: g.deliveryCharge,
    })),
    itemCount,
    mrpTotal,
    subtotal,
    productDiscount,
    couponDiscount: cleanCouponDiscount,
    smartCoinsDiscount: cleanCoinsDiscount,
    taxRatePercent,
    taxInclusive,
    taxAmount,
    deliveryCharge: totalDeliveryCharge,
    baseDeliveryCharge: baseDeliveryTotal,
    deliveryMethod: entries.length > 0 ? deliveryMethod : null,
    platformFee,
    finalPayable,
    totalSavings,
  };
}

/**
 * Merges Guest Cart (`localStorage`) with Cloud Cart (`carts/{uid}`) on login:
 * - Prevents duplicate rows for identical product + variant combinations (sums quantities).
 * - Respects real-time available stock from Firestore `products`.
 */
export function mergeGuestAndCloudCart(
  guestCart: CartEntry[],
  cloudCart: CartEntry[],
  liveProducts: Product[] = []
): CartEntry[] {
  const liveMap = new Map<number, Product>(liveProducts.map((p) => [p.id, p]));
  const merged = new Map<string, CartEntry>();

  const upsert = (entry: CartEntry) => {
    if (!entry?.product || typeof entry.product.id !== 'number') return;
    const liveProd = liveMap.get(entry.product.id) || entry.product;
    const cleanVariant = entry.selectedVariant?.trim() || undefined;
    const key = getCartEntryKey(liveProd.id, cleanVariant);
    const addQty = Math.max(1, Math.floor(Number(entry.quantity) || 1));
    const stockCap =
      typeof liveProd.stock === 'number' && Number.isFinite(liveProd.stock) && liveProd.stock > 0
        ? Math.floor(liveProd.stock)
        : 99;

    const existing = merged.get(key);
    if (existing) {
      merged.set(key, {
        product: liveProd,
        selectedVariant: cleanVariant,
        quantity: Math.min(stockCap, existing.quantity + addQty),
      });
    } else {
      merged.set(key, {
        product: liveProd,
        selectedVariant: cleanVariant,
        quantity: Math.min(stockCap, addQty),
      });
    }
  };

  cloudCart.forEach(upsert);
  guestCart.forEach(upsert);
  return Array.from(merged.values());
}

/**
 * Validates every cart item against live Firestore product inventory (combining quantities across variants of the same product).
 */
export function validateCartStock(entries: CartEntry[], liveProducts: Product[]): CartStockIssue[] {
  const liveMap = new Map<number, Product>(liveProducts.map((p) => [p.id, p]));
  const totalQtyByProductId = new Map<number, number>();
  entries.forEach((e) => {
    const qty = Math.max(1, Math.floor(Number(e.quantity) || 1));
    totalQtyByProductId.set(e.product.id, (totalQtyByProductId.get(e.product.id) || 0) + qty);
  });

  const issues: CartStockIssue[] = [];
  entries.forEach((entry) => {
    const live = liveMap.get(entry.product.id) || entry.product;
    const availableStock = Math.max(0, Math.floor(Number(live.stock ?? 0)));
    const combinedQty = totalQtyByProductId.get(entry.product.id) || entry.quantity;
    if (availableStock <= 0) {
      issues.push({
        entryKey: getCartEntryKey(entry.product.id, entry.selectedVariant),
        productId: entry.product.id,
        productName: live.name,
        requestedQty: entry.quantity,
        availableStock: 0,
        reason: 'out_of_stock',
      });
    } else if (entry.quantity > availableStock || combinedQty > availableStock) {
      issues.push({
        entryKey: getCartEntryKey(entry.product.id, entry.selectedVariant),
        productId: entry.product.id,
        productName: live.name,
        requestedQty: combinedQty,
        availableStock,
        reason: 'insufficient_stock',
      });
    }
  });
  return issues;
}

/**
 * Validates 6-digit Indian PIN code against platform serviceability + blocked PINs + per-product serviceablePincodes.
 */
export function validateCartPincodeServiceability(params: {
  pincode: string;
  entries: CartEntry[];
  extraServiceablePincodes?: string[];
  blockedPincodes?: string[];
}): CartPincodeValidationResult {
  const { pincode, entries, extraServiceablePincodes = [], blockedPincodes = [] } = params;
  const base = checkPincodeServiceability(pincode, {
    extraServiceablePincodes,
    blockedPincodes,
  });

  if (!base.validFormat || !base.serviceable) {
    return {
      pincode: base.pincode,
      validFormat: base.validFormat,
      serviceable: false,
      blocked: base.blocked,
      unserviceableProductNames: [],
      zoneLabel: base.zoneLabel,
      estimatedDelivery: base.estimatedDelivery,
      warning: base.warning,
    };
  }

  const unserviceableProducts: string[] = [];
  entries.forEach((entry) => {
    const allowedPins = Array.isArray(entry.product.serviceablePincodes)
      ? entry.product.serviceablePincodes
          .map((p) => String(p || '').replace(/\D/g, '').slice(0, 6))
          .filter((p) => /^[1-9][0-9]{5}$/.test(p))
      : [];
    if (allowedPins.length > 0 && !allowedPins.includes(base.pincode)) {
      if (!unserviceableProducts.includes(entry.product.name)) {
        unserviceableProducts.push(entry.product.name);
      }
    }
  });

  if (unserviceableProducts.length > 0) {
    return {
      pincode: base.pincode,
      validFormat: true,
      serviceable: false,
      blocked: false,
      unserviceableProductNames: unserviceableProducts,
      zoneLabel: base.zoneLabel,
      estimatedDelivery: base.estimatedDelivery,
      warning: `PIN code ${base.pincode} is not serviceable for: ${unserviceableProducts.join(', ')}. Please select another address or remove unavailable items.`,
    };
  }

  return {
    pincode: base.pincode,
    validFormat: true,
    serviceable: true,
    blocked: false,
    unserviceableProductNames: [],
    zoneLabel: base.zoneLabel,
    estimatedDelivery: base.estimatedDelivery,
  };
}

/**
 * Generates human-readable Smart Basket Order ID: SB-YYYYMMDD-XXXX
 */
export function generateHumanReadableOrderNumber(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `SB-${y}${m}${d}-${rand}`;
}
