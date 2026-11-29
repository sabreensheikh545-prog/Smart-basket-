import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { auth, db, getFirestoreErrorMessage } from '../firebase';
import {
  DeliveryBoy,
  DeliveryProviderConfig,
  DeliveryProviderKey,
  LogisticsProvidersConfig,
  Order,
  getCourierTrackingUrl,
} from '../types';
import { PRIMARY_STORE_OWNER_EMAIL, logAdminActivityFirestore } from './firestoreService';

const LOGISTICS_CONFIG_STORAGE_KEY = 'smart_basket_logistics_providers_v1';

export const DEFAULT_LOGISTICS_PROVIDERS_CONFIG: LogisticsProvidersConfig = {
  defaultProvider: 'in_house',
  providers: [
    {
      id: 'in_house',
      name: 'In-House Delivery Partners',
      enabled: true,
      isDefault: true,
      mode: 'in_house_qr_otp',
      apiConfigured: false,
      defaultCharge: 0,
      pickupHubPincode: '110039',
      notes: 'Default Smart Basket Bawana fleet with Parcel QR scan + 4-digit doorstep OTP verification.',
    },
    {
      id: 'shiprocket',
      name: 'Shiprocket',
      enabled: true,
      isDefault: false,
      mode: 'manual_booking',
      apiConfigured: false,
      defaultCharge: 49,
      pickupHubPincode: '110039',
      notes: 'Manual / In-House Booking mode active — no Shiprocket API credentials configured.',
    },
    {
      id: 'delhivery',
      name: 'Delhivery',
      enabled: true,
      isDefault: false,
      mode: 'manual_booking',
      apiConfigured: false,
      defaultCharge: 55,
      pickupHubPincode: '110039',
      notes: 'Manual / In-House Booking mode active — no Delhivery API credentials configured.',
    },
    {
      id: 'porter',
      name: 'Porter',
      enabled: true,
      isDefault: false,
      mode: 'manual_booking',
      apiConfigured: false,
      defaultCharge: 65,
      pickupHubPincode: '110039',
      notes: 'Manual / In-House Booking mode active — no Porter API credentials configured.',
    },
  ],
};

export interface DeliveryBookingPayload {
  providerKey: DeliveryProviderKey;
  providerName: string;
  bookingId: string;
  trackingId: string;
  trackingUrl: string;
  deliveryCharge: number;
  deliveryBooked: true;
  bookingMode: 'in_house' | 'manual_external';
  trackingNote: string;
  rider?: DeliveryBoy | null;
}

export interface PrepareDeliveryBookingInput {
  order: Order;
  providerConfig: DeliveryProviderConfig;
  rider?: DeliveryBoy | null;
  customProviderName?: string;
  manualTrackingId?: string;
  manualTrackingUrl?: string;
  deliveryCharge?: number;
  note?: string;
  allowReassign?: boolean;
}

export interface PrepareDeliveryBookingResult {
  success: boolean;
  message: string;
  booking?: DeliveryBookingPayload;
}

export interface DeliveryProviderAdapter {
  key: DeliveryProviderKey;
  displayName: string;
  bookingPrefix: string;
  supportsQrOtp: boolean;
  getTrackingUrl: (trackingId: string, customUrl?: string) => string;
  isManualFallback: (config: DeliveryProviderConfig) => boolean;
  getModeLabel: (config: DeliveryProviderConfig) => string;
  prepareBooking: (input: PrepareDeliveryBookingInput) => PrepareDeliveryBookingResult;
}

export function generateSmartBasketBookingId(
  providerKey: DeliveryProviderKey,
  orderId: number
): string {
  const prefixMap: Record<DeliveryProviderKey, string> = {
    in_house: 'SB-IH',
    shiprocket: 'SB-SR',
    delhivery: 'SB-DL',
    porter: 'SB-PR',
    custom: 'SB-EX',
  };
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefixMap[providerKey] || 'SB-EX'}-${orderId}-${suffix}`;
}

function buildManualExternalAdapter(
  key: Exclude<DeliveryProviderKey, 'in_house'>,
  displayName: string,
  bookingPrefix: string
): DeliveryProviderAdapter {
  return {
    key,
    displayName,
    bookingPrefix,
    supportsQrOtp: false,
    getTrackingUrl: (trackingId: string, customUrl?: string) => {
      if (customUrl && customUrl.trim()) return customUrl.trim();
      return getCourierTrackingUrl(displayName, trackingId);
    },
    isManualFallback: (config: DeliveryProviderConfig) => !config.apiConfigured,
    getModeLabel: (config: DeliveryProviderConfig) =>
      config.apiConfigured
        ? 'External API Endpoint Saved (Manual Fallback Active)'
        : 'Manual / In-House Booking',
    prepareBooking: (input: PrepareDeliveryBookingInput): PrepareDeliveryBookingResult => {
      const { order, providerConfig, allowReassign } = input;
      if (order.deliveryBooked && !allowReassign) {
        return {
          success: false,
          message: `Order #${order.id} is already booked (${order.bookingId || order.providerName || 'Booked'}). Use Reassign / Re-Attempt to change delivery partner.`,
        };
      }
      const cleanName =
        key === 'custom'
          ? (input.customProviderName || providerConfig.name || 'External Courier').trim()
          : (providerConfig.name || displayName).trim();
      if (!cleanName) {
        return { success: false, message: 'Please specify a valid courier provider name.' };
      }

      const rawCharge =
        typeof input.deliveryCharge === 'number' && Number.isFinite(input.deliveryCharge)
          ? input.deliveryCharge
          : providerConfig.defaultCharge;
      if (rawCharge < 0) {
        return { success: false, message: 'Delivery charge cannot be negative.' };
      }
      const charge = Math.round(rawCharge);

      const bookingId = generateSmartBasketBookingId(key, order.id);
      const cleanTrackingId = (input.manualTrackingId || '').trim();
      if (!cleanTrackingId) {
        return {
          success: false,
          message: `Enter the manual AWB / Waybill or Booking Reference from ${cleanName} to confirm booking.`,
        };
      }

      const trackingUrl =
        (input.manualTrackingUrl || '').trim() ||
        getCourierTrackingUrl(cleanName, cleanTrackingId);

      const cleanNote = (input.note || '').trim();
      const trackingNote =
        cleanNote ||
        `Booked via ${cleanName} (Manual Booking · Ref ${bookingId} · AWB ${cleanTrackingId})`;

      return {
        success: true,
        message: `Booked Order #${order.id} via ${cleanName} (${bookingId}).`,
        booking: {
          providerKey: key,
          providerName: cleanName,
          bookingId,
          trackingId: cleanTrackingId,
          trackingUrl,
          deliveryCharge: charge,
          deliveryBooked: true,
          bookingMode: 'manual_external',
          trackingNote,
          rider: null,
        },
      };
    },
  };
}

const inHouseAdapter: DeliveryProviderAdapter = {
  key: 'in_house',
  displayName: 'In-House Delivery Partners',
  bookingPrefix: 'SB-IH',
  supportsQrOtp: true,
  getTrackingUrl: () => '',
  isManualFallback: () => true,
  getModeLabel: () => 'In-House Fleet (QR + 4-Digit OTP)',
  prepareBooking: (input: PrepareDeliveryBookingInput): PrepareDeliveryBookingResult => {
    const { order, rider, providerConfig, allowReassign } = input;
    if (order.deliveryBooked && !allowReassign) {
      return {
        success: false,
        message: `Order #${order.id} already has an active delivery booking (${order.bookingId || order.providerName || 'Booked'}). Use Reassign / Re-Attempt to reassign.`,
      };
    }
    if (!rider) {
      return {
        success: false,
        message: 'Select an active approved In-House Delivery Partner to complete booking.',
      };
    }

    const rawCharge =
      typeof input.deliveryCharge === 'number' && Number.isFinite(input.deliveryCharge)
        ? input.deliveryCharge
        : providerConfig.defaultCharge;
    if (rawCharge < 0) {
      return { success: false, message: 'Delivery charge cannot be negative.' };
    }
    const charge = Math.round(rawCharge);
    const bookingId = generateSmartBasketBookingId('in_house', order.id);
    const trackingId = `SB-ORDER-${order.id}`;
    const cleanNote = (input.note || '').trim();
    const trackingNote =
      cleanNote ||
      `Assigned to In-House Delivery Partner ${rider.name} (QR + 4-digit OTP · Booking ${bookingId})`;

    return {
      success: true,
      message: `Order #${order.id} booked with In-House Partner ${rider.name} (${bookingId}).`,
      booking: {
        providerKey: 'in_house',
        providerName: providerConfig.name || 'In-House Delivery Partners',
        bookingId,
        trackingId,
        trackingUrl: '',
        deliveryCharge: charge,
        deliveryBooked: true,
        bookingMode: 'in_house',
        trackingNote,
        rider,
      },
    };
  },
};

export const DELIVERY_PROVIDER_ADAPTERS: Record<DeliveryProviderKey, DeliveryProviderAdapter> = {
  in_house: inHouseAdapter,
  shiprocket: buildManualExternalAdapter('shiprocket', 'Shiprocket', 'SB-SR'),
  delhivery: buildManualExternalAdapter('delhivery', 'Delhivery', 'SB-DL'),
  porter: buildManualExternalAdapter('porter', 'Porter', 'SB-PR'),
  custom: buildManualExternalAdapter('custom', 'External Courier', 'SB-EX'),
};

export function getDeliveryProviderAdapter(key: DeliveryProviderKey): DeliveryProviderAdapter {
  return DELIVERY_PROVIDER_ADAPTERS[key] || DELIVERY_PROVIDER_ADAPTERS.in_house;
}

export function hasAnyConfiguredExternalApi(config: LogisticsProvidersConfig): boolean {
  return config.providers.some(
    (p) => p.id !== 'in_house' && p.enabled && p.apiConfigured && Boolean(p.apiEndpoint?.trim())
  );
}

export function normalizeLogisticsConfig(raw?: Record<string, unknown> | null): LogisticsProvidersConfig {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_LOGISTICS_PROVIDERS_CONFIG;
  }

  const rawProviders = Array.isArray(raw.providers)
    ? (raw.providers as Record<string, unknown>[])
    : [];

  const mergedProviders: DeliveryProviderConfig[] = DEFAULT_LOGISTICS_PROVIDERS_CONFIG.providers.map(
    (def) => {
      const found = rawProviders.find((p) => p && p.id === def.id);
      if (!found) return { ...def };
      const apiEndpoint =
        typeof found.apiEndpoint === 'string' && found.apiEndpoint.trim()
          ? found.apiEndpoint.trim().slice(0, 200)
          : undefined;
      // Never report fake live API integration for external providers without an endpoint URL
      const apiConfigured =
        def.id === 'in_house' ? false : Boolean(found.apiConfigured && apiEndpoint);
      const mode: DeliveryProviderConfig['mode'] =
        def.id === 'in_house'
          ? 'in_house_qr_otp'
          : apiConfigured
          ? 'api_configured'
          : 'manual_booking';
      const defaultCharge =
        typeof found.defaultCharge === 'number' && Number.isFinite(found.defaultCharge)
          ? Math.max(0, Math.round(found.defaultCharge))
          : def.defaultCharge;
      return {
        id: def.id,
        name:
          typeof found.name === 'string' && found.name.trim()
            ? found.name.trim().slice(0, 80)
            : def.name,
        enabled: def.id === 'in_house' ? true : Boolean(found.enabled),
        isDefault: false,
        mode,
        apiConfigured,
        ...(apiEndpoint ? { apiEndpoint } : {}),
        defaultCharge,
        pickupHubPincode:
          typeof found.pickupHubPincode === 'string' && /^\d{6}$/.test(found.pickupHubPincode.trim())
            ? found.pickupHubPincode.trim()
            : def.pickupHubPincode,
        notes:
          typeof found.notes === 'string' && found.notes.trim()
            ? found.notes.trim().slice(0, 240)
            : def.notes,
      };
    }
  );

  const rawDefault = raw.defaultProvider as DeliveryProviderKey | undefined;
  const validDefault =
    rawDefault && mergedProviders.some((p) => p.id === rawDefault && p.enabled)
      ? rawDefault
      : 'in_house';

  const providersWithDefault = mergedProviders.map((p) => ({
    ...p,
    isDefault: p.id === validDefault,
  }));

  return {
    defaultProvider: validDefault,
    providers: providersWithDefault,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function getLogisticsConfigLocal(): LogisticsProvidersConfig {
  try {
    const raw = localStorage.getItem(LOGISTICS_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_LOGISTICS_PROVIDERS_CONFIG;
    return normalizeLogisticsConfig(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return DEFAULT_LOGISTICS_PROVIDERS_CONFIG;
  }
}

export function saveLogisticsConfigLocal(config: LogisticsProvidersConfig): void {
  try {
    localStorage.setItem(LOGISTICS_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeLogisticsConfigFirestore(
  onData: (config: LogisticsProvidersConfig) => void,
  onError?: (message: string) => void
): () => void {
  onData(getLogisticsConfigLocal());
  const ref = doc(db, 'settings', 'logistics');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const mapped = normalizeLogisticsConfig(snap.data() as Record<string, unknown>);
        saveLogisticsConfigLocal(mapped);
        onData(mapped);
      } else {
        onData(getLogisticsConfigLocal());
      }
    },
    (err) => {
      onError?.(getFirestoreErrorMessage(err));
    }
  );
}

export async function saveLogisticsConfigFirestore(
  nextConfig: LogisticsProvidersConfig
): Promise<{ success: boolean; message: string; config: LogisticsProvidersConfig }> {
  const signedInEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (signedInEmail !== PRIMARY_STORE_OWNER_EMAIL) {
    return {
      success: false,
      message: `Access denied: Only Master Admin (${PRIMARY_STORE_OWNER_EMAIL}) can update logistics provider settings.`,
      config: getLogisticsConfigLocal(),
    };
  }

  const nowIso = new Date().toISOString();
  const normalized = normalizeLogisticsConfig({
    ...nextConfig,
    updatedAt: nowIso,
    updatedBy: signedInEmail,
  } as unknown as Record<string, unknown>);

  saveLogisticsConfigLocal(normalized);

  try {
    await setDoc(doc(db, 'settings', 'logistics'), normalized, { merge: true });
    const enabledNames = normalized.providers
      .filter((p) => p.enabled)
      .map((p) => p.name)
      .join(', ');
    logAdminActivityFirestore({
      action: 'logistics_provider_updated',
      category: 'settings',
      summary: `Updated logistics providers (Default: ${normalized.defaultProvider} · Active: ${enabledNames})`,
      targetId: 'settings/logistics',
      adminEmail: signedInEmail,
    }).catch(() => {});
    return {
      success: true,
      message: 'Logistics provider configuration saved to Firestore.',
      config: normalized,
    };
  } catch (err) {
    return {
      success: false,
      message: `Saved locally (${getFirestoreErrorMessage(err)})`,
      config: normalized,
    };
  }
}

export function bookOrderDeliveryViaAdapter(
  input: PrepareDeliveryBookingInput
): PrepareDeliveryBookingResult {
  const adapter = getDeliveryProviderAdapter(input.providerConfig.id);
  return adapter.prepareBooking(input);
}
