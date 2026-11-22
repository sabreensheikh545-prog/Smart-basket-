import { OrderStatus } from '../types';

export type AppLanguage = 'en' | 'hi';

const TRANSLATIONS: Record<string, { en: string; hi: string }> = {
  // Navigation
  home: { en: 'Home', hi: 'होम' },
  categories: { en: 'Categories', hi: 'श्रेणियाँ' },
  shop: { en: 'Shop', hi: 'शॉप' },
  orders: { en: 'Orders', hi: 'ऑर्डर' },
  account: { en: 'Account', hi: 'अकाउंट' },
  cart: { en: 'Cart', hi: 'कार्ट' },
  login: { en: 'Login', hi: 'लॉगिन' },
  logout: { en: 'Logout', hi: 'लॉगआउट' },
  wishlist: { en: 'Wishlist', hi: 'विशलिस्ट' },
  coupons: { en: 'Coupons', hi: 'कूपन' },
  helpCenter: { en: 'Help Center', hi: 'सहायता केंद्र' },
  myOrders: { en: 'My Orders', hi: 'मेरे ऑर्डर' },
  allCategories: { en: 'All Categories', hi: 'सभी श्रेणियाँ' },
  searchPlaceholder: { en: 'Search for products, brands and more', hi: 'उत्पाद, ब्रांड और बहुत कुछ खोजें' },

  // Actions & Shopping
  addToCart: { en: 'Add to Cart', hi: 'कार्ट में जोड़ें' },
  buyNow: { en: 'Buy Now', hi: 'अभी खरीदें' },
  checkout: { en: 'Checkout', hi: 'चेकआउट' },
  placeOrder: { en: 'Place Order', hi: 'ऑर्डर करें' },
  freeDelivery: { en: 'Free Delivery', hi: 'मुफ़्त डिलीवरी' },
  inStock: { en: 'In Stock', hi: 'स्टॉक में उपलब्ध' },
  outOfStock: { en: 'Out of Stock', hi: 'स्टॉक समाप्त' },
  priceDetails: { en: 'Price Details', hi: 'मूल्य विवरण' },
  totalPayable: { en: 'Total Payable', hi: 'कुल देय राशि' },
  trackOrder: { en: 'Track Order', hi: 'ऑर्डर ट्रैक करें' },
  cancelOrder: { en: 'Cancel Order', hi: 'ऑर्डर रद्द करें' },
  returnOrder: { en: 'Return / Replace', hi: 'रिटर्न / रिप्लेस' },

  // Preferences, Support & Security
  appPreferences: { en: 'App Preferences & Security', hi: 'ऐप सेटिंग्स और सुरक्षा' },
  languageLabel: { en: 'App Language', hi: 'ऐप की भाषा' },
  themeLabel: { en: 'Appearance Mode', hi: 'थीम मोड' },
  lightMode: { en: 'Light', hi: 'लाइट' },
  darkMode: { en: 'Dark', hi: 'डार्क' },
  twoFactorLabel: { en: 'Two-Factor Auth (2FA)', hi: 'टू-फैक्टर सुरक्षा (2FA)' },
  twoFactorDesc: {
    en: 'Require a 6-digit verification code for Admin Portal, Seller Payouts & password changes',
    hi: 'एडमिन पोर्टल, सेलर पेआउट और पासवर्ड बदलने के लिए 6-अंकों का सत्यापन कोड अनिवार्य करें',
  },
  enabled: { en: 'Enabled', hi: 'चालू' },
  disabled: { en: 'Off', hi: 'बंद' },
  whatsappSupport: { en: 'WhatsApp Support', hi: 'व्हाट्सएप सहायता' },
  liveChatSupport: { en: 'Live Chat Support', hi: 'लाइव चैट सहायता' },
  aiAssistant: { en: 'AI Shopping Assistant', hi: 'AI शॉपिंग असिस्टेंट' },
  notifications: { en: 'Notifications', hi: 'सूचनाएँ' },
  markAllRead: { en: 'Mark all read', hi: 'सभी पढ़ा चिह्नित करें' },
  enablePush: { en: 'Enable Push Alerts', hi: 'पुश अलर्ट चालू करें' },
  pushEnabled: { en: 'Push Alerts On', hi: 'पुश अलर्ट चालू हैं' },
  noNotifications: { en: 'No notifications yet', hi: 'अभी कोई सूचना नहीं है' },
  savedAddresses: { en: 'My Saved Addresses', hi: 'मेरे सहेजे गए पते' },
  manage: { en: 'Manage', hi: 'प्रबंधित करें' },
  accountDetails: { en: 'Account Details', hi: 'अकाउंट विवरण' },
  saveProfile: { en: 'Save Profile Changes', hi: 'प्रोफ़ाइल सहेजें' },
  changePassword: { en: 'Change Password', hi: 'पासवर्ड बदलें' },
  updatePassword: { en: 'Update Password', hi: 'पासवर्ड अपडेट करें' },
  storeManagement: { en: 'Store Management · Partner & Admin', hi: 'स्टोर प्रबंधन · पार्टनर और एडमिन' },
  adminPortal: { en: 'Admin Portal', hi: 'एडमिन पोर्टल' },
  sellerHub: { en: 'Seller Hub', hi: 'सेलर हब' },
  deliveryPartner: { en: 'Delivery Partner Login', hi: 'डिलीवरी पार्टनर लॉगिन' },
  joinDeliveryPartner: { en: 'Join as Delivery Partner', hi: 'डिलीवरी पार्टनर बनें' },
};

const ORDER_STATUS_HI: Record<OrderStatus, string> = {
  Placed: 'ऑर्डर दर्ज',
  Confirmed: 'ऑर्डर कन्फर्म',
  Packed: 'पैक किया गया',
  Shipped: 'शिप किया गया',
  Dispatched: 'डिस्पैच किया गया',
  'Out for Delivery': 'डिलीवरी के लिए निकला',
  Delivered: 'डिलीवर हो गया',
  'Return Requested': 'रिटर्न अनुरोधित',
  'Return Approved': 'रिटर्न स्वीकृत',
  Refunded: 'रिफंड पूरा हुआ',
  Cancelled: 'रद्द किया गया',
};

export function t(lang: AppLanguage, key: keyof typeof TRANSLATIONS): string {
  const entry = TRANSLATIONS[key];
  if (!entry) return String(key);
  return lang === 'hi' ? entry.hi : entry.en;
}

export function getLocalizedOrderStatus(status: OrderStatus, lang: AppLanguage): string {
  if (lang === 'hi') {
    return ORDER_STATUS_HI[status] || status;
  }
  return status === 'Placed' ? 'Order Confirmed' : status;
}

export function getStoredLanguage(userKey?: string): AppLanguage {
  try {
    const specific = userKey ? localStorage.getItem(`sb_lang_${userKey}`) : null;
    const raw = specific || localStorage.getItem('sb_lang_default');
    return raw === 'hi' ? 'hi' : 'en';
  } catch {
    return 'en';
  }
}

export function saveStoredLanguage(lang: AppLanguage, userKey?: string): void {
  try {
    localStorage.setItem('sb_lang_default', lang);
    if (userKey) {
      localStorage.setItem(`sb_lang_${userKey}`, lang);
    }
  } catch {
    // ignore storage errors
  }
}

export type AppTheme = 'light' | 'dark';

export function getStoredTheme(userKey?: string): AppTheme {
  try {
    const specific = userKey ? localStorage.getItem(`sb_theme_${userKey}`) : null;
    const raw = specific || localStorage.getItem('sb_theme_default');
    return raw === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveStoredTheme(theme: AppTheme, userKey?: string): void {
  try {
    localStorage.setItem('sb_theme_default', theme);
    if (userKey) {
      localStorage.setItem(`sb_theme_${userKey}`, theme);
    }
  } catch {
    // ignore storage errors
  }
}
