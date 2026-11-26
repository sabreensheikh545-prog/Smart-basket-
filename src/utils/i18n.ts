import { OrderStatus } from '../types';

export type AppLanguage = 'en' | 'hi';

const TRANSLATIONS: Record<string, { en: string; hi: string }> = {
  // Navigation & Drawer
  home: { en: 'Home', hi: 'होम' },
  categories: { en: 'Categories', hi: 'कैटेगरी' },
  shop: { en: 'Shop', hi: 'शॉप' },
  orders: { en: 'Orders', hi: 'ऑर्डर' },
  account: { en: 'Account', hi: 'अकाउंट' },
  cart: { en: 'Cart', hi: 'कार्ट' },
  myCart: { en: 'My Cart', hi: 'मेरा कार्ट' },
  myAccount: { en: 'My Account', hi: 'मेरा अकाउंट' },
  login: { en: 'Login', hi: 'लॉगिन' },
  loginOrSignUp: { en: 'Login or Sign Up', hi: 'लॉगिन या साइन अप करें' },
  loginSignUpSlash: { en: 'Login / Sign Up', hi: 'लॉगिन / साइन अप' },
  logout: { en: 'Logout', hi: 'लॉगआउट' },
  welcomeGuest: { en: 'Welcome, Guest', hi: 'स्वागत है, अतिथि' },
  wishlist: { en: 'Wishlist', hi: 'विशलिस्ट' },
  myWishlist: { en: 'My Wishlist', hi: 'मेरी विशलिस्ट' },
  coupons: { en: 'Coupons', hi: 'कूपन' },
  helpCenter: { en: 'Help Center', hi: 'सहायता केंद्र' },
  myOrders: { en: 'My Orders', hi: 'मेरे ऑर्डर' },
  allCategories: { en: 'All Categories', hi: 'सभी कैटेगरी' },
  allProducts: { en: 'All Products', hi: 'सभी प्रोडक्ट्स' },
  searchPlaceholder: {
    en: 'Search for products, brands and more',
    hi: 'प्रोडक्ट्स, ब्रांड्स और कैटेगरी खोजें...',
  },

  // Deliver To & Home Screen
  deliverTo: { en: 'Deliver to:', hi: 'डिलीवरी पता:' },
  deliverToNoColon: { en: 'Deliver to', hi: 'डिलीवरी पता' },
  change: { en: 'Change', hi: 'बदलें' },
  cancel: { en: 'Cancel', hi: 'रद्द करें' },
  check: { en: 'Check', hi: 'जांचें' },
  clear: { en: 'Clear', hi: 'साफ़ करें' },
  clearAll: { en: 'Clear All', hi: 'सभी हटाएं' },
  clearFilter: { en: 'Clear Filter', hi: 'फ़िल्टर हटाएं' },
  clearFilters: { en: 'Clear Filters', hi: 'फ़िल्टर हटाएं' },
  reset: { en: 'Reset', hi: 'रीसेट' },
  apply: { en: 'Apply', hi: 'लागू करें' },
  viewAll: { en: 'View All', hi: 'सभी देखें' },
  showAllProducts: { en: 'Show All Products', hi: 'सभी प्रोडक्ट्स देखें' },
  viewAllProducts: { en: 'View All Products', hi: 'सभी प्रोडक्ट्स देखें' },
  noProductsYet: { en: 'No products listed yet', hi: 'अभी कोई प्रोडक्ट उपलब्ध नहीं है' },
  noProductsYetDesc: {
    en: 'No products listed yet — Add products from Admin or Seller Dashboard to go live',
    hi: 'अभी कोई प्रोडक्ट उपलब्ध नहीं है — लाइव करने के लिए एडमिन या सेलर डैशबोर्ड से प्रोडक्ट जोड़ें',
  },
  sellOnSmartBasket: { en: 'Sell on Smart Basket', hi: 'स्मार्ट बास्केट पर बेचें' },
  openAdminDashboard: { en: 'Open Admin Dashboard', hi: 'एडमिन डैशबोर्ड खोलें' },
  openSellerDashboard: { en: 'Open Seller Dashboard', hi: 'सेलर डैशबोर्ड खोलें' },
  openAdminPanel: { en: 'Open Admin Panel', hi: 'एडमिन पैनल खोलें' },
  openSellerHub: { en: 'Open Seller Hub', hi: 'सेलर हब खोलें' },
  recentlyViewed: { en: 'Recently Viewed', hi: 'हाल ही में देखे गए' },
  recentlyViewedProducts: { en: 'Recently Viewed Products', hi: 'हाल ही में देखे गए प्रोडक्ट्स' },
  pickUpWhereYouLeftOff: { en: 'Pick up where you left off', hi: 'जहाँ आपने छोड़ा था वहीं से शुरू करें' },
  recommendedForYou: { en: 'Recommended For You', hi: 'आपके लिए अनुशंसित' },
  recommendedPersonalizedSub: {
    en: 'Based on your browsing, wishlist & orders',
    hi: 'आपकी पसंद, विशलिस्ट और ऑर्डर के आधार पर',
  },
  recommendedCatalogSub: {
    en: 'Top picks from our live store catalog',
    hi: 'हमारे लाइव स्टोर कैटलॉग से चुनिंदा प्रोडक्ट्स',
  },
  similarProducts: { en: 'Similar Products', hi: 'मिलते-जुलते प्रोडक्ट्स' },
  relatedCatalogPicks: {
    en: 'Related picks from our live catalog',
    hi: 'हमारे लाइव कैटलॉग से संबंधित प्रोडक्ट्स',
  },
  dealsOfTheDay: { en: 'Deals of the Day', hi: 'आज के खास ऑफ़र' },
  newlyAdded: { en: 'Newly Added', hi: 'नए जोड़े गए प्रोडक्ट्स' },
  newArrival: { en: 'New Arrival', hi: 'नया प्रोडक्ट' },
  backToProducts: { en: 'Back to Products', hi: 'प्रोडक्ट्स पर वापस जाएं' },

  // Actions & Shopping
  addToCart: { en: 'Add to Cart', hi: 'कार्ट में जोड़ें' },
  goToCart: { en: 'Go to Cart', hi: 'कार्ट पर जाएं' },
  moveToCart: { en: 'Move to Cart', hi: 'कार्ट में डालें' },
  buyNow: { en: 'Buy Now', hi: 'अभी खरीदें' },
  buyAgain: { en: 'Buy Again', hi: 'फिर से खरीदें' },
  shopNow: { en: 'Shop Now', hi: 'अभी खरीदारी करें' },
  shopMore: { en: 'Shop More', hi: 'और खरीदारी करें' },
  shopGrocery: { en: 'Shop Grocery', hi: 'किराना खरीदें' },
  proceedToBuy: { en: 'Proceed to buy', hi: 'खरीदने के लिए आगे बढ़ें' },
  checkout: { en: 'Checkout', hi: 'चेकआउट' },
  placeOrder: { en: 'Place Order', hi: 'ऑर्डर करें' },
  freeDelivery: { en: 'Free Delivery', hi: 'मुफ़्त डिलीवरी' },
  free: { en: 'FREE', hi: 'मुफ़्त' },
  inStock: { en: 'In Stock', hi: 'स्टॉक में उपलब्ध' },
  inStockOnly: { en: 'In Stock Only', hi: 'केवल स्टॉक में उपलब्ध' },
  outOfStock: { en: 'Out of Stock', hi: 'स्टॉक समाप्त' },
  offLabel: { en: 'off', hi: 'छूट' },
  quantity: { en: 'Quantity', hi: 'मात्रा' },
  remove: { en: 'Remove', hi: 'हटाएं' },
  saveForLater: { en: 'Save for Later', hi: 'बाद के लिए सहेजें' },
  savedForLater: { en: 'Saved for Later', hi: 'बाद के लिए सहेजे गए' },
  fromYourWishlist: { en: 'From Your Wishlist', hi: 'आपकी विशलिस्ट से' },
  compare: { en: 'Compare', hi: 'तुलना करें' },
  addedToCompare: { en: 'Added to Compare', hi: 'तुलना में जोड़ा गया' },
  priceDropAlert: { en: 'Price Drop Alert', hi: 'कीमत कम होने का अलर्ट' },
  priceAlertActive: { en: 'Price Alert Active', hi: 'प्राइस अलर्ट चालू है' },

  // Search & Filters
  recentSearches: { en: 'Recent Searches', hi: 'हाल की खोजें' },
  matchingProducts: { en: 'Matching Products', hi: 'मिलते-जुलते प्रोडक्ट्स' },
  matchingCategories: { en: 'Matching Categories', hi: 'मिलती-जुलती कैटेगरी' },
  browseCategories: { en: 'Browse Categories', hi: 'कैटेगरी ब्राउज़ करें' },
  sort: { en: 'Sort', hi: 'क्रमबद्ध करें' },
  sortBy: { en: 'Sort By', hi: 'क्रमबद्ध करें' },
  filter: { en: 'Filter', hi: 'फ़िल्टर' },
  filters: { en: 'Filters', hi: 'फ़िल्टर' },
  popularity: { en: 'Popularity', hi: 'लोकप्रियता' },
  relevance: { en: 'Relevance', hi: 'प्रासंगिकता' },
  priceLowToHigh: { en: 'Price: Low to High', hi: 'कीमत: कम से ज़्यादा' },
  priceHighToLow: { en: 'Price: High to Low', hi: 'कीमत: ज़्यादा से कम' },
  topRated: { en: 'Top Rated', hi: 'उच्चतम रेटेड' },
  priceRange: { en: 'Price Range', hi: 'कीमत सीमा' },
  category: { en: 'Category', hi: 'कैटेगरी' },
  customerRating: { en: 'Customer Rating', hi: 'ग्राहक रेटिंग' },
  fourStarsAndAbove: { en: '4★ & above', hi: '4★ और अधिक' },
  threeStarsAndAbove: { en: '3★ & above', hi: '3★ और अधिक' },
  allRatings: { en: 'All Ratings', hi: 'सभी रेटिंग' },
  availability: { en: 'Availability', hi: 'उपलब्धता' },
  selectPriceRange: { en: 'Select Price Range', hi: 'कीमत सीमा चुनें' },
  selectCategories: { en: 'Select Categories', hi: 'कैटेगरी चुनें' },
  stockAvailability: { en: 'Stock Availability', hi: 'स्टॉक की उपलब्धता' },
  excludeOutOfStock: {
    en: 'Exclude currently out-of-stock products',
    hi: 'स्टॉक समाप्त हो चुके प्रोडक्ट्स को हटाएं',
  },
  noMatchingProducts: {
    en: 'No products match your search or filters.',
    hi: 'आपकी खोज या फ़िल्टर से कोई प्रोडक्ट मेल नहीं खाता।',
  },
  clearSearchAndFilters: { en: 'Clear Search & Filters', hi: 'खोज और फ़िल्टर हटाएं' },

  // Product Detail
  inclusiveOfTaxes: { en: 'Inclusive of all taxes', hi: 'सभी करों सहित' },
  availableOffers: { en: 'Available Offers', hi: 'उपलब्ध ऑफ़र' },
  productHighlights: { en: 'Product Highlights', hi: 'प्रोडक्ट की मुख्य विशेषताएं' },
  description: { en: 'Description', hi: 'विवरण' },
  productSpecifications: { en: 'Product Specifications', hi: 'प्रोडक्ट स्पेसिफिकेशन' },
  ratingsAndReviews: { en: 'Ratings & Reviews', hi: 'रेटिंग और समीक्षाएं' },
  noVerifiedRatingsYet: { en: 'No verified ratings yet', hi: 'अभी तक कोई सत्यापित रेटिंग नहीं' },
  soldBy: { en: 'Sold by', hi: 'विक्रेता:' },
  verifiedSeller: { en: 'Verified Seller', hi: 'सत्यापित विक्रेता' },
  sevenDayReplacement: { en: '7-Day Replacement', hi: '7-दिन रिप्लेसमेंट' },
  codAvailable: { en: 'Cash on Delivery Available', hi: 'कैश ऑन डिलीवरी उपलब्ध' },
  smartBasketAssured: { en: 'Smart Basket Assured', hi: 'स्मार्ट बास्केट एश्योर्ड' },
  copy: { en: 'Copy', hi: 'कॉपी करें' },
  copied: { en: 'Copied', hi: 'कॉपी हो गया' },

  // Cart & Checkout
  priceDetails: { en: 'Price Details', hi: 'मूल्य विवरण' },
  sellingPrice: { en: 'Selling Price', hi: 'विक्रय मूल्य' },
  sellingPriceInclTax: { en: 'Selling Price (incl. of all taxes)', hi: 'विक्रय मूल्य (सभी करों सहित)' },
  itemPrice: { en: 'Item Price', hi: 'आइटम मूल्य' },
  deliveryCharge: { en: 'Delivery Charge', hi: 'डिलीवरी शुल्क' },
  deliveryCharges: { en: 'Delivery Charges', hi: 'डिलीवरी शुल्क' },
  platformFee: { en: 'Platform Fee', hi: 'प्लेटफ़ॉर्म शुल्क' },
  discount: { en: 'Discount', hi: 'छूट' },
  discounts: { en: 'Discounts', hi: 'कुल छूट' },
  discountOnSellingPrice: { en: 'Discount on Selling Price', hi: 'विक्रय मूल्य पर छूट' },
  couponApplied: { en: 'Coupon applied', hi: 'लागू कूपन' },
  applyPromoCode: { en: 'Apply Promo Code', hi: 'प्रोमो कोड लागू करें' },
  totalAmount: { en: 'Total Amount', hi: 'कुल राशि' },
  totalPayable: { en: 'Total Payable', hi: 'कुल देय राशि' },
  totalPayableAmount: { en: 'Total Payable Amount', hi: 'कुल देय राशि' },
  unlockedFreeDelivery: { en: 'You unlocked FREE Delivery!', hi: 'आपको मुफ़्त डिलीवरी मिल गई है!' },
  cartEmptyTitle: { en: 'Your cart is empty!', hi: 'आपका कार्ट खाली है!' },
  groceryCartEmptyTitle: { en: 'Your Grocery basket is empty!', hi: 'आपकी किराना टोकरी खाली है!' },
  cartEmptyDesc: {
    en: 'Add items from Smart Basket deals to see them here.',
    hi: 'स्मार्ट बास्केट की बेहतरीन डील्स से प्रोडक्ट्स यहाँ जोड़ें।',
  },
  groceryCartEmptyDesc: {
    en: 'Browse live grocery & daily essentials from Smart Basket to add them here.',
    hi: 'यहाँ जोड़ने के लिए स्मार्ट बास्केट से ताज़ा किराना और दैनिक ज़रूरत का सामान देखें।',
  },
  cartTrustBadge: {
    en: 'Safe and secure payments. Easy returns. 100% Authentic products.',
    hi: 'सुरक्षित भुगतान। आसान रिटर्न। 100% असली प्रोडक्ट्स।',
  },
  selectSavedAddress: { en: 'Select Saved Delivery Address', hi: 'सहेजा गया डिलीवरी पता चुनें' },
  addEditAddress: { en: '+ Add / Edit', hi: '+ जोड़ें / संपादित करें' },
  fullName: { en: 'Full Name', hi: 'पूरा नाम' },
  phoneNumber: { en: 'Phone Number', hi: 'मोबाइल नंबर' },
  phone: { en: 'Phone', hi: 'फ़ोन नंबर' },
  email: { en: 'Email', hi: 'ईमेल' },
  emailAddress: { en: 'Email Address', hi: 'ईमेल पता' },
  mobileNumber: { en: 'Mobile Number', hi: 'मोबाइल नंबर' },
  password: { en: 'Password', hi: 'पासवर्ड' },
  deliveryAddress: { en: 'Delivery Address', hi: 'डिलीवरी पता' },
  addressPlaceholder: {
    en: 'House No, Street, City, Pincode',
    hi: 'मकान नंबर, गली, शहर, पिनकोड',
  },
  paymentOptions: { en: 'Payment Options', hi: 'भुगतान के विकल्प' },
  razorpayOptionTitle: {
    en: 'UPI / Cards / NetBanking via Razorpay',
    hi: 'Razorpay से UPI / कार्ड / नेटबैंकिंग',
  },
  razorpayOptionDesc: {
    en: '100% server-verified instant payment via Razorpay',
    hi: 'Razorpay द्वारा 100% सुरक्षित और तुरंत भुगतान',
  },
  verified: { en: 'Verified', hi: 'सत्यापित' },
  verifiedBuyer: { en: 'Verified Buyer', hi: 'सत्यापित खरीदार' },
  upiOptionTitle: {
    en: 'UPI (GPay / PhonePe / Paytm)',
    hi: 'UPI (GPay / PhonePe / Paytm)',
  },
  upiOptionDesc: {
    en: 'Instant zero-fee UPI payment via Razorpay',
    hi: 'Razorpay से तुरंत शून्य-शुल्क UPI भुगतान',
  },
  cardNetbankingTitle: {
    en: 'Credit / Debit Cards & NetBanking',
    hi: 'क्रेडिट / डेबिट कार्ड और नेटबैंकिंग',
  },
  cardNetbankingDesc: {
    en: 'Visa, Mastercard, RuPay & 50+ Indian banks via Razorpay',
    hi: 'Visa, Mastercard, RuPay और 50+ भारतीय बैंक (Razorpay)',
  },
  smartCoinsWallet: { en: 'Smart Coins Wallet', hi: 'स्मार्ट कॉइन्स वॉलेट' },
  referAndEarn: { en: 'Refer & Earn', hi: 'रेफ़र करें और कमाएं' },
  smartBasketPlus: { en: 'Smart Basket Plus', hi: 'स्मार्ट बास्केट प्लस' },
  smartBasketPlusMember: { en: 'Plus Member', hi: 'प्लस सदस्य' },
  abandonedCartTitle: {
    en: 'Complete Your Order — Items Waiting in Cart',
    hi: 'अपना ऑर्डर पूरा करें — कार्ट में आइटम इंतज़ार कर रहे हैं',
  },
  completeOrder: { en: 'Complete Order', hi: 'ऑर्डर पूरा करें' },
  cashOnDelivery: { en: 'Cash on Delivery', hi: 'कैश ऑन डिलीवरी (COD)' },
  gstUnregisteredLabel: {
    en: 'GST Tax (Unregistered / Composition)',
    hi: 'GST कर (अपंजीकृत / कंपोज़िशन)',
  },

  // Orders
  activeOrders: { en: 'Active Orders', hi: 'सक्रिय ऑर्डर' },
  orderHistory: { en: 'Order History', hi: 'ऑर्डर इतिहास' },
  trackOrder: { en: 'Track Order', hi: 'ऑर्डर ट्रैक करें' },
  trackAndDetails: { en: 'Track & Details', hi: 'ट्रैक और विवरण' },
  summary: { en: 'Summary', hi: 'सारांश' },
  gstInvoice: { en: 'GST Invoice', hi: 'GST बिल' },
  viewPrintInvoice: { en: 'View / Print Invoice', hi: 'बिल देखें / प्रिंट करें' },
  whatsappUpdate: { en: 'WhatsApp Update', hi: 'व्हाट्सएप अपडेट' },
  cancelOrder: { en: 'Cancel Order', hi: 'ऑर्डर रद्द करें' },
  returnOrder: { en: 'Return / Replace', hi: 'रिटर्न / रिप्लेस' },
  orderCancelledNote: { en: 'This order was cancelled.', hi: 'यह ऑर्डर रद्द कर दिया गया था।' },
  pleaseLoginOrders: {
    en: 'Please login to view your live orders.',
    hi: 'अपने लाइव ऑर्डर देखने के लिए कृपया लॉगिन करें।',
  },
  noOrdersInTab: { en: 'No orders in this tab yet.', hi: 'इस सेक्शन में अभी कोई ऑर्डर नहीं है।' },
  deliveryPartnerLabel: { en: 'Delivery Partner', hi: 'डिलीवरी पार्टनर' },
  callRider: { en: 'Call Rider', hi: 'राइडर को कॉल करें' },
  riderLiveGps: { en: 'Rider Live GPS Active', hi: 'राइडर लाइव GPS सक्रिय' },
  trackRiderLive: { en: 'Track Rider Live on Map', hi: 'मैप पर राइडर को लाइव ट्रैक करें' },
  deliveryOtpTitle: { en: 'Delivery Verification OTP', hi: 'डिलीवरी वेरिफिकेशन OTP' },
  deliveryOtpHint: {
    en: 'Share this 4-digit OTP with your delivery partner upon receiving your parcel.',
    hi: 'पार्सल प्राप्त करते समय यह 4-अंकों का OTP अपने डिलीवरी पार्टनर को बताएं।',
  },
  stepPending: { en: 'Pending', hi: 'पेंडिंग' },
  stepConfirmed: { en: 'Confirmed', hi: 'कन्फर्म' },
  stepProcessing: { en: 'Processing', hi: 'प्रोसेसिंग' },
  stepPacked: { en: 'Packed', hi: 'पैक' },
  stepShipped: { en: 'Shipped', hi: 'शिप किया' },
  stepOutForDelivery: { en: 'Out for Delivery', hi: 'रास्ते में' },
  stepDelivered: { en: 'Delivered', hi: 'डिलीवर' },

  // Preferences, Support, Floating Help Sheet & Security
  appPreferences: { en: 'App Preferences & Security', hi: 'ऐप सेटिंग्स और सुरक्षा' },
  languageLabel: { en: 'App Language', hi: 'ऐप की भाषा' },
  themeLabel: { en: 'Appearance Mode', hi: 'थीम मोड' },
  lightMode: { en: 'Light', hi: 'लाइट' },
  darkMode: { en: 'Dark', hi: 'डार्क' },
  synced: { en: 'Synced', hi: 'सिंक किया गया' },
  twoFactorLabel: { en: 'Two-Factor Auth (2FA)', hi: 'टू-फैक्टर सुरक्षा (2FA)' },
  twoFactorDesc: {
    en: 'Require a 6-digit verification code for Admin Portal, Seller Payouts & password changes',
    hi: 'एडमिन पोर्टल, सेलर पेआउट और पासवर्ड बदलने के लिए 6-अंकों का सत्यापन कोड अनिवार्य करें',
  },
  enabled: { en: 'Enabled', hi: 'चालू' },
  disabled: { en: 'Off', hi: 'बंद' },
  turnOff: { en: 'Turn Off', hi: 'बंद करें' },
  enable2fa: { en: 'Enable 2FA', hi: '2FA चालू करें' },
  whatsappSupport: { en: 'WhatsApp Support', hi: 'व्हाट्सएप सहायता' },
  whatsappLiveSupport: { en: 'WhatsApp Live Support', hi: 'व्हाट्सएप लाइव सहायता' },
  whatsappLiveSupportDesc: {
    en: 'Chat live with Smart Basket support or reach us on WhatsApp',
    hi: 'स्मार्ट बास्केट सपोर्ट से लाइव चैट करें या व्हाट्सएप पर जुड़ें',
  },
  liveChatSupport: { en: 'Live Chat Support', hi: 'लाइव चैट सहायता' },
  aiAssistant: { en: 'AI Shopping Assistant', hi: 'AI शॉपिंग असिस्टेंट' },
  askAiAssistant: { en: 'Ask AI Shopping Assistant', hi: 'AI शॉपिंग असिस्टेंट से पूछें' },
  askAiAssistantDesc: {
    en: 'Find products, compare prices & get instant smart recommendations',
    hi: 'प्रोडक्ट्स खोजें, कीमतों की तुलना करें और तुरंत सुझाव पाएं',
  },
  helpSheetTitle: {
    en: 'Smart Basket Help & AI Assistant',
    hi: 'स्मार्ट बास्केट सहायता और AI असिस्टेंट',
  },
  helpSheetSubtitle: {
    en: 'Choose how you would like assistance today',
    hi: 'आज आप किस प्रकार की सहायता चाहते हैं?',
  },
  notifications: { en: 'Notifications', hi: 'सूचनाएँ' },
  markAllRead: { en: 'Mark all read', hi: 'सभी पढ़ा चिह्नित करें' },
  enablePush: { en: 'Enable Push Alerts', hi: 'पुश अलर्ट चालू करें' },
  pushEnabled: { en: 'Push Alerts On', hi: 'पुश अलर्ट चालू हैं' },
  noNotifications: { en: 'No notifications yet', hi: 'अभी कोई सूचना नहीं है' },

  // Account, Portals, Auth & Legal
  heyGreeting: { en: 'Hey', hi: 'नमस्ते' },
  noEmailAdded: { en: 'No email added', hi: 'ईमेल नहीं जोड़ा गया' },
  mobileNotAdded: { en: 'Mobile number not added', hi: 'मोबाइल नंबर नहीं जोड़ा गया' },
  savedAddresses: { en: 'My Saved Addresses', hi: 'मेरे सहेजे गए पते' },
  savedAddressesShort: { en: 'Saved Addresses', hi: 'सहेजे गए पते' },
  savedAddressesHint: {
    en: 'Save multiple Home, Work & Other addresses with Indian Pincode lookup',
    hi: 'भारतीय पिनकोड के साथ घर, ऑफिस और अन्य पते सहेजें',
  },
  wishlistEmptyHint: {
    en: 'Tap the heart icon on any product or Save for Later in Cart to build your Wishlist.',
    hi: 'अपनी विशलिस्ट बनाने के लिए किसी भी प्रोडक्ट पर दिल के आइकन पर टैप करें।',
  },
  raiseSupportTicket: { en: 'Raise Support Ticket', hi: 'सपोर्ट टिकट बनाएं' },
  manage: { en: 'Manage', hi: 'प्रबंधित करें' },
  accountDetails: { en: 'Account Details', hi: 'अकाउंट विवरण' },
  saveProfile: { en: 'Save Profile Changes', hi: 'प्रोफ़ाइल सहेजें' },
  changePassword: { en: 'Change Password', hi: 'पासवर्ड बदलें' },
  currentPassword: { en: 'Current Password', hi: 'वर्तमान पासवर्ड' },
  newPassword: { en: 'New Password', hi: 'नया पासवर्ड' },
  updatePassword: { en: 'Update Password', hi: 'पासवर्ड अपडेट करें' },
  storeManagement: { en: 'Store Management · Partner & Admin', hi: 'स्टोर प्रबंधन · पार्टनर और एडमिन' },
  partnerPortals: { en: 'Partner Portals', hi: 'पार्टनर पोर्टल' },
  smartBasketPortals: { en: 'Smart Basket Portals', hi: 'स्मार्ट बास्केट पोर्टल' },
  adminPortal: { en: 'Admin Portal', hi: 'एडमिन पोर्टल' },
  sellerHub: { en: 'Seller Hub', hi: 'सेलर हब' },
  becomeASeller: { en: 'Become a Seller', hi: 'सेलर बनें' },
  becomeSellerHubTitle: { en: 'Become a Seller / Seller Hub', hi: 'सेलर बनें / सेलर हब' },
  sellerHubDesc: {
    en: 'List your own products & manage orders from your dedicated seller dashboard',
    hi: 'अपने प्रोडक्ट्स लिस्ट करें और सेलर डैशबोर्ड से ऑर्डर प्रबंधित करें',
  },
  openHub: { en: 'Open Hub', hi: 'हब खोलें' },
  startSelling: { en: 'Start Selling', hi: 'बेचना शुरू करें' },
  deliveryPartner: { en: 'Delivery Partner Login', hi: 'डिलीवरी पार्टनर लॉगिन' },
  joinDeliveryPartner: { en: 'Join as Delivery Partner', hi: 'डिलीवरी पार्टनर बनें' },
  deliveryFleetTitle: {
    en: 'Smart Basket Delivery Partner Fleet',
    hi: 'स्मार्ट बास्केट डिलीवरी पार्टनर फ्लीट',
  },
  deliveryFleetDesc: {
    en: 'Sign in for live assigned deliveries & GPS dispatch, or apply with KYC to join our fleet',
    hi: 'लाइव डिलीवरी और GPS डिस्पैच के लिए लॉगिन करें, या हमारे फ्लीट से जुड़ने के लिए KYC आवेदन करें',
  },
  openRiderDashboard: { en: 'Open Rider Dashboard', hi: 'राइडर डैशबोर्ड खोलें' },
  policiesLegalSupport: { en: 'Policies, Legal & Support', hi: 'नीतियाँ, कानूनी और सहायता' },
  policiesSubtitle: {
    en: 'Smart Basket commercial terms & 7-day easy returns',
    hi: 'स्मार्ट बास्केट की शर्तें और 7-दिन आसान रिटर्न नीति',
  },
  privacyPolicy: { en: 'Privacy Policy', hi: 'गोपनीयता नीति' },
  termsConditions: { en: 'Terms & Conditions', hi: 'नियम और शर्तें' },
  returnRefundPolicy: { en: 'Return & Refund Policy', hi: 'रिटर्न और रिफंड नीति' },
  contactUs: { en: 'Contact Us', hi: 'संपर्क करें' },
  contactUsSupport: { en: 'Contact Us / Support', hi: 'संपर्क / ग्राहक सहायता' },
  createAccount: { en: 'Create Account', hi: 'नया अकाउंट बनाएं' },
  newUserCreateAccount: { en: 'New User? Create Account', hi: 'नए यूज़र हैं? अकाउंट बनाएं' },
  continueWithGoogle: { en: 'Continue with Google', hi: 'Google के साथ जारी रखें' },
  orDivider: { en: 'OR', hi: 'या' },
  loginSubtitle: {
    en: 'Get access to your Orders, Wishlist & Saved Addresses',
    hi: 'अपने ऑर्डर, विशलिस्ट और सहेजे गए पते देखें',
  },
  signupSubtitle: {
    en: 'Sign up with your Name, Mobile Number & Email to start shopping',
    hi: 'खरीदारी शुरू करने के लिए नाम, मोबाइल नंबर और ईमेल से साइन अप करें',
  },
  enterYourEmail: { en: 'Enter your email', hi: 'अपना ईमेल दर्ज करें' },
  enterYourPassword: { en: 'Enter your password', hi: 'अपना पासवर्ड दर्ज करें' },
  enterFullName: { en: 'Enter your full name', hi: 'अपना पूरा नाम दर्ज करें' },
  tenDigitMobile: { en: '10-digit mobile number', hi: '10-अंकों का मोबाइल नंबर' },
  minSixChars: { en: 'Minimum 6 characters', hi: 'कम से कम 6 अक्षर' },
  signingIn: { en: 'Signing in...', hi: 'लॉगिन हो रहा है...' },
  creatingAccount: { en: 'Creating Account...', hi: 'अकाउंट बन रहा है...' },
  deliveryPartnerPortals: { en: 'Delivery Partner Portals', hi: 'डिलीवरी पार्टनर पोर्टल' },
  smartBasketPolicies: { en: 'Smart Basket Policies & Support', hi: 'स्मार्ट बास्केट नीतियाँ और सहायता' },
};

const ORDER_STATUS_HI: Record<OrderStatus, string> = {
  Pending: 'पेंडिंग',
  Placed: 'ऑर्डर दर्ज',
  Confirmed: 'ऑर्डर कन्फर्म',
  Processing: 'प्रोसेसिंग',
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

const CATEGORY_NAME_HI_EXACT: Record<string, string> = {
  all: 'सभी',
  'all products': 'सभी प्रोडक्ट्स',
  grocery: 'किराना',
  groceries: 'किराना',
  'grocery & staples': 'किराना',
  mobiles: 'मोबाइल',
  mobile: 'मोबाइल',
  smartphones: 'मोबाइल',
  fashion: 'फ़ैशन',
  clothing: 'फ़ैशन',
  apparel: 'फ़ैशन',
  electronics: 'इलेक्ट्रॉनिक्स',
  home: 'घर और रसोई',
  'home & kitchen': 'घर और रसोई',
  'home and kitchen': 'घर और रसोई',
  kitchen: 'रसोई',
  beauty: 'ब्यूटी',
  'beauty & skincare': 'ब्यूटी',
  'beauty & personal care': 'ब्यूटी',
  appliances: 'उपकरण',
  'home appliances': 'घरेलू उपकरण',
  footwear: 'जूते-चप्पल',
  shoes: 'जूते-चप्पल',
  audio: 'ऑडियो',
  wearables: 'वियरेबल्स',
  carry: 'बैग्स',
  bags: 'बैग्स',
  lifestyle: 'लाइफस्टाइल',
  sports: 'खेल',
  toys: 'खिलौने',
  books: 'किताबें',
  furniture: 'फ़र्नीचर',
  accessories: 'एक्सेसरीज़',
  health: 'स्वास्थ्य',
  'daily essentials': 'दैनिक ज़रूरतें',
};

export function getLocalizedCategoryName(name: string, lang: AppLanguage): string {
  const clean = (name || '').trim();
  if (!clean) return clean;
  if (lang !== 'hi') {
    if (clean.toLowerCase() === 'home') return 'Home & Kitchen';
    return clean;
  }
  const lower = clean.toLowerCase();
  if (CATEGORY_NAME_HI_EXACT[lower]) {
    return CATEGORY_NAME_HI_EXACT[lower];
  }
  if (lower.includes('grocer') || lower.includes('pantry') || lower.includes('staple')) {
    return 'किराना';
  }
  if (lower.includes('mobile') || lower.includes('smartphone') || lower.includes('phone')) {
    return 'मोबाइल';
  }
  if (lower.includes('fashion') || lower.includes('cloth') || lower.includes('apparel')) {
    return 'फ़ैशन';
  }
  if (lower.includes('electron') || lower.includes('laptop') || lower.includes('gadget')) {
    return 'इलेक्ट्रॉनिक्स';
  }
  if (lower.includes('home') || lower.includes('kitchen') || lower.includes('furniture')) {
    return 'घर और रसोई';
  }
  if (lower.includes('beauty') || lower.includes('skincare') || lower.includes('cosmetic')) {
    return 'ब्यूटी';
  }
  if (lower.includes('appliance')) {
    return 'उपकरण';
  }
  if (lower.includes('footwear') || lower.includes('shoe')) {
    return 'जूते-चप्पल';
  }
  if (lower.includes('audio') || lower.includes('earbud') || lower.includes('headphone')) {
    return 'ऑडियो';
  }
  return clean;
}

export function getLocalizedAddressLabel(label: string, lang: AppLanguage): string {
  if (lang !== 'hi') return label;
  const lower = (label || '').trim().toLowerCase();
  if (lower === 'home') return 'घर';
  if (lower === 'work' || lower === 'office') return 'ऑफिस';
  if (lower === 'other') return 'अन्य';
  return label;
}

export function t(lang: AppLanguage, key: keyof typeof TRANSLATIONS): string {
  const entry = TRANSLATIONS[key];
  if (!entry) return String(key);
  return lang === 'hi' ? entry.hi : entry.en;
}

export function getLocalizedOrderStatus(status: OrderStatus, lang: AppLanguage): string {
  if (lang === 'hi') {
    return ORDER_STATUS_HI[status] || status;
  }
  if (status === 'Placed') return 'Confirmed';
  if (status === 'Dispatched') return 'Shipped';
  return status;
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
