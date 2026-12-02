import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Category,
  DeliverySettings,
  Order,
  Product,
  ProductQuestion,
  ProductReview,
  PromoCode,
  User,
  checkPincodeServiceability,
  formatINR,
  getDiscountPercent,
  getEffectiveMrp,
  getPincodeDeliveryEstimate,
  getProductGalleryImages,
  isProductStorefrontVisible,
} from '../types';
import { AppLanguage, getLocalizedCategoryName, t } from '../utils/i18n';
import { getSimilarProducts } from '../utils/recommendations';
import { resolveProductReturnPolicy } from '../services/returnPolicyService';

interface Props {
  product: Product;
  allProducts: Product[];
  categories: Category[];
  isWishlisted: boolean;
  isInCart: boolean;
  isSelectedVariantInCart?: (selectedVariant?: string) => boolean;
  deliveryPincode: string;
  onChangePincode: (pincode: string) => void;
  deliverySettings: DeliverySettings;
  promoCodes: PromoCode[];
  verifiedReviews: ProductReview[];
  avgRating: number;
  reviewCount: number;
  questions: ProductQuestion[];
  canAnswerQuestions: boolean;
  answerRole: 'Admin' | 'Seller';
  currentUser: User | null;
  deliveredOrderForReview: Order | null;
  productReviewStats: Map<number, { avg: number; count: number; items: ProductReview[] }>;
  onBack: () => void;
  onToggleWishlist: (productId: number) => void;
  onShareProduct: (product: Product) => void;
  onAddToCart: (product: Product, qty: number, buyNow: boolean, selectedVariant?: string) => void;
  onGoToCart: () => void;
  onOpenProduct: (product: Product) => void;
  onOpenReviewModal: (opts: { product: Product; order: Order; existing?: ProductReview | null }) => void;
  onSubmitQuestion: (questionText: string) => Promise<void>;
  onAnswerQuestion: (question: ProductQuestion, answerText: string) => Promise<void>;
  isCompared?: boolean;
  onToggleCompare?: (product: Product) => void;
  hasPriceDropAlert?: boolean;
  onTogglePriceDropAlert?: (product: Product) => void;
  recentlyViewedProducts?: Product[];
  wishlistIds?: number[];
  orderCounts?: Map<number, number>;
  extraServiceablePincodes?: string[];
  blockedPincodes?: string[];
  onBrowseCategory?: (catId: number) => void;
  lang?: AppLanguage;
}

function getSwatchColorHex(option: string): string | null {
  const key = option.trim().toLowerCase();
  const map: Record<string, string> = {
    black: '#111827',
    white: '#F8FAFC',
    red: '#DC2626',
    crimson: '#B91C1C',
    maroon: '#7F1D1D',
    blue: '#2563EB',
    navy: '#1E3A8A',
    sky: '#38BDF8',
    green: '#16A34A',
    olive: '#65A30D',
    teal: '#0D9488',
    yellow: '#EAB308',
    gold: '#D97706',
    orange: '#EA580C',
    pink: '#EC4899',
    rose: '#E11D48',
    purple: '#7C3AED',
    violet: '#6D28D9',
    brown: '#78350F',
    beige: '#D6C7B2',
    cream: '#FEF3C7',
    grey: '#6B7280',
    gray: '#6B7280',
    silver: '#CBD5E1',
    cyan: '#06B6D4',
  };
  for (const [name, hex] of Object.entries(map)) {
    if (key === name || key.includes(name)) return hex;
  }
  return null;
}

export const ProductDetailsView: React.FC<Props> = ({
  product,
  allProducts,
  categories,
  isWishlisted,
  isInCart,
  isSelectedVariantInCart,
  deliveryPincode,
  onChangePincode,
  deliverySettings,
  promoCodes,
  verifiedReviews,
  avgRating,
  reviewCount,
  questions,
  canAnswerQuestions,
  answerRole,
  currentUser,
  deliveredOrderForReview,
  productReviewStats,
  onBack,
  onToggleWishlist,
  onShareProduct,
  onAddToCart,
  onGoToCart,
  onOpenProduct,
  onOpenReviewModal,
  onSubmitQuestion,
  onAnswerQuestion,
  isCompared = false,
  onToggleCompare,
  hasPriceDropAlert = false,
  onTogglePriceDropAlert,
  recentlyViewedProducts = [],
  wishlistIds = [],
  orderCounts,
  extraServiceablePincodes = [],
  blockedPincodes = [],
  onBrowseCategory,
  lang = 'en',
}) => {
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [editingPincode, setEditingPincode] = useState(false);
  const [pincodeDraft, setPincodeDraft] = useState(deliveryPincode);
  const [selectedVariantMap, setSelectedVariantMap] = useState<Record<string, string>>({});
  const [questionDraft, setQuestionDraft] = useState('');
  const [questionSubmitting, setQuestionSubmitting] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replySubmittingId, setReplySubmittingId] = useState<string | null>(null);
  const [copiedPromoCode, setCopiedPromoCode] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchDeltaXRef = useRef<number>(0);

  const variantGroups = useMemo(() => product.variants || [], [product.variants]);

  useEffect(() => {
    setActiveSlideIdx(0);
    setQty(1);
    const initial: Record<string, string> = {};
    (product.variants || []).forEach((grp) => {
      if (grp.options.length > 0) {
        initial[grp.label] = grp.options[0];
      }
    });
    setSelectedVariantMap(initial);
  }, [product.id, product.variants]);

  const selectedVariantSummary = useMemo(() => {
    if (variantGroups.length === 0) return undefined;
    const parts = variantGroups
      .map((grp) => {
        const chosen = selectedVariantMap[grp.label] || grp.options[0];
        return chosen ? `${grp.label}: ${chosen}` : '';
      })
      .filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : undefined;
  }, [variantGroups, selectedVariantMap]);

  const currentSelectionInCart = isSelectedVariantInCart
    ? isSelectedVariantInCart(selectedVariantSummary)
    : isInCart;

  // Gallery images strictly from this real product's own uploaded image(s)
  const galleryImages = useMemo(() => {
    return getProductGalleryImages(product, []);
  }, [product]);

  const safeSlideIdx = activeSlideIdx >= galleryImages.length ? 0 : activeSlideIdx;

  const detailMrp = getEffectiveMrp(product.price, product.mrp);
  const detailDiscount = getDiscountPercent(product.price, detailMrp);
  const rawDetailCategory = categories.find((c) => c.id === product.cat_id)?.name || 'Smart Basket';
  const detailCategory =
    rawDetailCategory === 'Smart Basket'
      ? rawDetailCategory
      : getLocalizedCategoryName(rawDetailCategory, lang);
  const detailBrand =
    product.brand?.trim() ||
    product.sellerName?.trim() ||
    product.name.split(' ').slice(0, 2).join(' ');
  const realProductOrderCount = Math.max(
    0,
    Math.floor((orderCounts?.get(product.id) || 0) + (product.orderCount || 0))
  );
  const resolvedWarrantyText =
    product.warranty?.trim() ||
    (lang === 'hi'
      ? 'उत्पाद पैकेजिंग और GST बिल के अनुसार ब्रांड / विक्रेता वारंटी'
      : 'Brand / Seller Warranty as per product packaging & GST invoice');
  const resolvedPolicy = useMemo(
    () => resolveProductReturnPolicy(product, categories),
    [product, categories]
  );
  const resolvedReturnPolicyTitle =
    lang === 'hi' ? resolvedPolicy.badgeLabelHi : resolvedPolicy.badgeLabel;
  const resolvedReturnPolicyText =
    lang === 'hi' ? resolvedPolicy.descriptionHi : resolvedPolicy.description;
  const highlightBullets = useMemo(() => {
    const explicit = (product.highlights || []).map((h) => h.trim()).filter(Boolean);
    if (explicit.length > 0) return explicit;
    const fromDesc = product.description
      .split(/[.,;•\n]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 6);
    const structured = [
      ...fromDesc,
      `${t(lang, 'category')}: ${detailCategory}`,
      `${t(lang, 'soldBy')} ${product.sellerName || 'Smart Basket Assured Retail'}`,
    ];
    return Array.from(new Set(structured)).slice(0, 6);
  }, [product.highlights, product.description, product.sellerName, detailCategory, lang]);

  const currentUid = currentUser ? currentUser.uid || String(currentUser.id) : '';
  const myExistingReview = currentUid
    ? verifiedReviews.find((r) => r.userId === currentUid) || null
    : null;

  const pincodeEstimate = useMemo(
    () => getPincodeDeliveryEstimate(deliveryPincode),
    [deliveryPincode]
  );

  const pincodeServiceability = useMemo(() => {
    const cleanPin = deliveryPincode.replace(/\D/g, '').slice(0, 6);
    const base = checkPincodeServiceability(cleanPin, {
      extraServiceablePincodes,
      blockedPincodes,
    });
    if (
      base.serviceable &&
      Array.isArray(product.serviceablePincodes) &&
      product.serviceablePincodes.length > 0 &&
      !product.serviceablePincodes.includes(cleanPin)
    ) {
      return {
        ...base,
        serviceable: false,
        warning: `This item is currently available for delivery only to PIN codes: ${product.serviceablePincodes.slice(0, 4).join(', ')}${product.serviceablePincodes.length > 4 ? '…' : ''}.`,
      };
    }
    return base;
  }, [deliveryPincode, extraServiceablePincodes, blockedPincodes, product.serviceablePincodes]);

  const isFreeDelivery = product.price >= Number(deliverySettings.freeDeliveryThreshold || 499);
  const deliveryFeeLabel = isFreeDelivery
    ? t(lang, 'free')
    : formatINR(Number(deliverySettings.deliveryCharge || 40));

  const sellerDisplayName = product.sellerName?.trim() || 'Smart Basket Assured Retail';

  // Active Promo Codes from Firestore + Delivery Offer
  const activeFirestorePromos = useMemo(
    () => promoCodes.filter((p) => p.active),
    [promoCodes]
  );

  const handleCopyPromoCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedPromoCode(code);
    window.setTimeout(() => {
      setCopiedPromoCode((prev) => (prev === code ? null : prev));
    }, 2000);
  };

  const productSpecifications = useMemo(() => {
    const rows: { label: string; value: string }[] = [
      { label: t(lang, 'category'), value: detailCategory },
      ...(product.subcategory
        ? [{ label: lang === 'hi' ? 'सब-कैटेगरी' : 'Subcategory', value: product.subcategory }]
        : []),
      ...(product.brand
        ? [{ label: lang === 'hi' ? 'ब्रांड' : 'Brand', value: product.brand }]
        : []),
      { label: lang === 'hi' ? 'विक्रेता' : 'Sold By', value: sellerDisplayName },
      ...(product.sku
        ? [{ label: 'SKU', value: product.sku }]
        : []),
      {
        label: t(lang, 'availability'),
        value:
          product.stock <= 0
            ? t(lang, 'outOfStock')
            : product.stock <= 5
            ? lang === 'hi'
              ? `स्टॉक में (केवल ${product.stock} बचे)`
              : `In Stock (Only ${product.stock} left)`
            : lang === 'hi'
            ? `स्टॉक में (${product.stock} यूनिट)`
            : `In Stock (${product.stock} units)`,
      },
    ];
    if (variantGroups.length > 0) {
      variantGroups.forEach((grp) => {
        rows.push({
          label: grp.label,
          value: grp.options.join(', '),
        });
      });
    }
    rows.push(
      {
        label: lang === 'hi' ? 'रिटर्न नीति' : 'Return Policy',
        value: resolvedReturnPolicyText,
      },
      {
        label: lang === 'hi' ? 'वारंटी' : 'Warranty',
        value: resolvedWarrantyText,
      },
      {
        label: t(lang, 'paymentOptions'),
        value:
          lang === 'hi'
            ? 'UPI / कार्ड / नेटबैंकिंग (Razorpay) और कैश ऑन डिलीवरी'
            : 'UPI / Cards / NetBanking (Razorpay) & Cash on Delivery',
      },
      {
        label: t(lang, 'gstInvoice'),
        value: lang === 'hi' ? 'हर ऑर्डर के साथ उपलब्ध' : 'Included with every order',
      },
      {
        label: lang === 'hi' ? 'उत्पत्ति का देश' : 'Country of Origin',
        value: lang === 'hi' ? 'भारत' : 'India',
      }
    );
    return rows;
  }, [
    detailCategory,
    product.subcategory,
    product.brand,
    product.sku,
    sellerDisplayName,
    product.stock,
    variantGroups,
    resolvedReturnPolicyText,
    resolvedWarrantyText,
    lang,
  ]);

  const visibleCatalogProducts = useMemo(
    () => allProducts.filter((p) => isProductStorefrontVisible(p)),
    [allProducts]
  );

  // Live Firestore Similar / Related Products (same category first, storefront-visible only)
  const similarProductsResult = useMemo(
    () =>
      getSimilarProducts({
        product,
        allProducts: visibleCatalogProducts,
        reviewStats: productReviewStats,
        limit: 8,
      }),
    [product, visibleCatalogProducts, productReviewStats]
  );
  const similarProducts = similarProductsResult.products;
  const similarSameCategoryCount = similarProductsResult.sameCategoryCount;

  // Recently viewed shelf excluding current product (storefront-visible only)
  const otherRecentlyViewed = useMemo(() => {
    return recentlyViewedProducts
      .filter((p) => p.id !== product.id && isProductStorefrontVisible(p))
      .slice(0, 10);
  }, [recentlyViewedProducts, product.id]);

  // Popular Products strictly sorted by real sales/order count (never fabricated counts)
  const popularProducts = useMemo(() => {
    const candidates = visibleCatalogProducts
      .filter((p) => p.id !== product.id)
      .map((p) => {
        const realOrders = Math.max(
          0,
          Math.floor((orderCounts?.get(p.id) || 0) + (p.orderCount || 0))
        );
        const revStats = productReviewStats.get(p.id);
        return {
          product: p,
          realOrders,
          realRating: revStats && revStats.count > 0 ? revStats.avg : 0,
          realReviews: revStats ? revStats.count : 0,
          isFeatured: Boolean(p.isFeatured),
        };
      });

    candidates.sort((a, b) => {
      if (b.realOrders !== a.realOrders) return b.realOrders - a.realOrders;
      if (b.realReviews !== a.realReviews) return b.realReviews - a.realReviews;
      if (b.realRating !== a.realRating) return b.realRating - a.realRating;
      if (Number(b.isFeatured) !== Number(a.isFeatured)) {
        return Number(b.isFeatured) - Number(a.isFeatured);
      }
      return (
        new Date(b.product.created_at).getTime() - new Date(a.product.created_at).getTime()
      );
    });

    return candidates.slice(0, 8);
  }, [visibleCatalogProducts, product.id, orderCounts, productReviewStats]);

  const hasAnyPopularRealOrders = useMemo(
    () => popularProducts.some((item) => item.realOrders > 0),
    [popularProducts]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
    touchDeltaXRef.current = 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const currentX = e.touches[0]?.clientX ?? touchStartXRef.current;
    touchDeltaXRef.current = currentX - touchStartXRef.current;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null) return;
    const delta = touchDeltaXRef.current;
    touchStartXRef.current = null;
    touchDeltaXRef.current = 0;
    if (Math.abs(delta) < 36 || galleryImages.length <= 1) return;
    if (delta < 0) {
      setActiveSlideIdx((prev) => (prev + 1) % galleryImages.length);
    } else {
      setActiveSlideIdx((prev) => (prev === 0 ? galleryImages.length - 1 : prev - 1));
    }
  };

  const handlePincodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pincodeDraft.replace(/\D/g, '').slice(0, 6);
    if (clean.length === 6) {
      onChangePincode(clean);
      setEditingPincode(false);
    }
  };

  const handlePrimaryLeftAction = () => {
    if (product.stock <= 0) return;
    if (currentSelectionInCart) {
      onGoToCart();
    } else {
      onAddToCart(product, qty, false, selectedVariantSummary);
    }
  };

  const handleQuestionFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = questionDraft.trim();
    if (!trimmed || questionSubmitting) return;
    setQuestionSubmitting(true);
    try {
      await onSubmitQuestion(trimmed);
      setQuestionDraft('');
    } finally {
      setQuestionSubmitting(false);
    }
  };

  const handleAnswerFormSubmit = async (q: ProductQuestion) => {
    const text = (replyDrafts[q.id] || '').trim();
    if (!text || replySubmittingId) return;
    setReplySubmittingId(q.id);
    try {
      await onAnswerQuestion(q, text);
      setReplyDrafts((prev) => ({ ...prev, [q.id]: '' }));
      setReplyOpenId(null);
    } finally {
      setReplySubmittingId(null);
    }
  };

  return (
    <div className="bg-[#F1F3F6] min-h-screen pb-16 md:pb-10 overflow-x-hidden">
      <main className="max-w-6xl mx-auto px-0 sm:px-4 py-0 sm:py-4 space-y-2.5 sm:space-y-4">
        {/* Clean Breadcrumb Back Row */}
        <div className="bg-white sm:bg-transparent px-3 py-2.5 sm:px-0 sm:py-0 flex items-center justify-between border-b sm:border-b-0 border-slate-200/80">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-bold text-[#2874F0] hover:underline"
          >
            <i className="fa-solid fa-arrow-left"></i>
            <span>{t(lang, 'backToProducts')}</span>
          </button>
          <span className="text-[11px] font-semibold text-slate-500 truncate max-w-[55%]">
            {detailCategory} / {detailBrand}
          </span>
        </div>

        <div className="grid md:grid-cols-12 gap-3 sm:gap-5 items-start">
          {/* Left Column: Authentic Flipkart Swipeable Multi-Image Gallery (up to 4 images) */}
          <div className="md:col-span-5 bg-white sm:rounded-xl border-b sm:border border-slate-200/80 overflow-hidden md:sticky md:top-20">
            <div
              className="relative aspect-square bg-white overflow-hidden select-none"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
            >
              <div
                className="flex h-full transition-transform duration-300 ease-out"
                style={{ transform: `translateX(-${safeSlideIdx * 100}%)` }}
              >
                {galleryImages.map((imgUrl, idx) => (
                  <div
                    key={`${imgUrl}-${idx}`}
                    className="w-full h-full shrink-0 p-4 sm:p-6 bg-slate-50/40 cursor-zoom-in"
                    onClick={() => setLightboxPhoto(imgUrl)}
                  >
                    <img
                      src={imgUrl}
                      alt={`${product.name} — view ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-contain sm:object-cover rounded-lg ${
                        product.stock <= 0 ? 'opacity-60 grayscale-[30%]' : ''
                      }`}
                    />
                  </div>
                ))}
              </div>

              {/* Real Stock / Discount Overlay Badge (Top-Left) */}
              <div className="absolute top-3 left-3 z-10 flex flex-col items-start gap-1.5 pointer-events-none">
                {product.stock <= 0 ? (
                  <span className="px-2.5 py-1 rounded bg-rose-600 text-white text-[11px] font-extrabold uppercase tracking-wide">
                    {t(lang, 'outOfStock')}
                  </span>
                ) : detailDiscount > 0 ? (
                  <span className="px-2.5 py-1 rounded bg-[#2E7D32] text-white text-[11px] font-extrabold tracking-wide tabular-nums shadow-xs">
                    {detailDiscount}% {t(lang, 'offLabel')}
                  </span>
                ) : null}
                {product.isFeatured && (
                  <span className="px-2 py-0.5 rounded bg-[#2874F0] text-white text-[10px] font-extrabold uppercase tracking-wide shadow-xs">
                    {lang === 'hi' ? 'फीचर्ड' : 'Featured'}
                  </span>
                )}
              </div>

              {/* Clean Top-Right Wishlist & Share Controls */}
              <div className="absolute top-3 right-3 flex flex-col gap-2 z-10">
                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                  className={`w-9 h-9 rounded-full bg-white border border-slate-200 flex items-center justify-center transition ${
                    isWishlisted ? 'text-[#E53935]' : 'text-slate-600 hover:text-[#E53935]'
                  }`}
                >
                  <i className={`${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-sm`}></i>
                </button>
                <button
                  type="button"
                  onClick={() => onShareProduct(product)}
                  aria-label="Share product"
                  className="w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-600 hover:text-[#2874F0] flex items-center justify-center transition"
                >
                  <i className="fa-solid fa-share-nodes text-sm"></i>
                </button>
              </div>

              {/* Subtle Desktop Arrow Controls */}
              {galleryImages.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous image"
                    onClick={() =>
                      setActiveSlideIdx((i) => (i === 0 ? galleryImages.length - 1 : i - 1))
                    }
                    className="hidden sm:flex absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 border border-slate-200 text-slate-700 items-center justify-center hover:bg-white transition"
                  >
                    <i className="fa-solid fa-chevron-left text-xs"></i>
                  </button>
                  <button
                    type="button"
                    aria-label="Next image"
                    onClick={() => setActiveSlideIdx((i) => (i + 1) % galleryImages.length)}
                    className="hidden sm:flex absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 border border-slate-200 text-slate-700 items-center justify-center hover:bg-white transition"
                  >
                    <i className="fa-solid fa-chevron-right text-xs"></i>
                  </button>
                </>
              )}
            </div>

            {/* Clean Page Indicator Dots (• • •) */}
            {galleryImages.length > 1 && (
              <div className="pt-2 pb-1 flex items-center justify-center gap-1.5 bg-white">
                {galleryImages.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`View image ${idx + 1}`}
                    onClick={() => setActiveSlideIdx(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      safeSlideIdx === idx ? 'w-4 bg-[#2874F0]' : 'w-1.5 bg-slate-300'
                    }`}
                  />
                ))}
              </div>
            )}

            {/* Thumbnail Switcher Strip (up to 4 images) */}
            <div className="px-3 py-2.5 flex items-center justify-center gap-2 border-t border-slate-100 bg-white">
              {galleryImages.map((img, idx) => (
                <button
                  key={`${img}-thumb-${idx}`}
                  type="button"
                  onClick={() => setActiveSlideIdx(idx)}
                  aria-label={`Select photo ${idx + 1}`}
                  className={`w-13 h-13 rounded-md overflow-hidden border-2 transition shrink-0 ${
                    safeSlideIdx === idx
                      ? 'border-[#2874F0]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <img
                    src={img}
                    alt={`Thumbnail ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          </div>

          {/* Right Column: Title, Price, Inline Offers, Deliver to Pincode, Highlights & Reviews */}
          <div className="md:col-span-7 space-y-2.5 sm:space-y-3.5">
            {/* Core Purchase Module: Brand, Title, Rating, Price, Available Offers & Deliver to Pincode */}
            <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4 sm:p-5 space-y-3">
              {/* Quiet Metadata & Live Stock Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="font-bold text-[#2874F0]">{detailBrand}</span>
                  <span aria-hidden="true">·</span>
                  <span>{detailCategory}</span>
                  {product.sku && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[11px] text-slate-400">SKU: {product.sku}</span>
                    </>
                  )}
                </div>

                {/* Live Stock Status Indicator */}
                {product.stock <= 0 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-extrabold whitespace-nowrap">
                    <i className="fa-solid fa-circle-xmark text-[10px]"></i>
                    <span>{t(lang, 'outOfStock')}</span>
                  </span>
                ) : product.stock <= 5 ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-extrabold whitespace-nowrap tabular-nums">
                    <i className="fa-solid fa-fire text-[10px] text-amber-600"></i>
                    <span>
                      {lang === 'hi'
                        ? `केवल ${product.stock} बचे हैं`
                        : `Only ${product.stock} left in stock`}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#2E7D32] text-[11px] font-extrabold whitespace-nowrap tabular-nums">
                    <i className="fa-solid fa-circle-check text-[10px]"></i>
                    <span>
                      {lang === 'hi'
                        ? `स्टॉक में (${product.stock})`
                        : `In Stock (${product.stock} available)`}
                    </span>
                  </span>
                )}
              </div>

              {/* Product Title */}
              <h1 className="text-base sm:text-xl font-bold text-slate-900 leading-snug">
                {product.name}
              </h1>

              {/* Real Verified Rating Summary (Zero Fabricated Ratings or Fake Sales) */}
              <div className="flex flex-wrap items-center gap-2">
                {reviewCount > 0 ? (
                  <>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-xs font-bold tabular-nums leading-none">
                      <span>{avgRating.toFixed(1)}</span>
                      <i className="fa-solid fa-star text-[9px]"></i>
                    </span>
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      {lang === 'hi'
                        ? `${reviewCount.toLocaleString('en-IN')} सत्यापित रेटिंग`
                        : `${reviewCount.toLocaleString('en-IN')} Verified ${reviewCount === 1 ? 'Rating' : 'Ratings'}`}
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-slate-400">{t(lang, 'noVerifiedRatingsYet')}</span>
                )}
                {realProductOrderCount > 0 && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">
                      {lang === 'hi'
                        ? `${realProductOrderCount} सत्यापित ऑर्डर`
                        : `${realProductOrderCount} verified ${realProductOrderCount === 1 ? 'order' : 'orders'}`}
                    </span>
                  </>
                )}
              </div>

              {/* Price Row */}
              <div className="pt-0.5 space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-mono tabular-nums">
                    {formatINR(product.price)}
                  </span>
                  {detailMrp > product.price && (
                    <span className="text-sm text-slate-400 line-through font-mono tabular-nums">
                      {formatINR(detailMrp)}
                    </span>
                  )}
                  {detailDiscount > 0 && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-xs sm:text-sm font-extrabold text-[#2E7D32] tabular-nums">
                      {detailDiscount}% {t(lang, 'offLabel')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  {detailMrp > product.price
                    ? `${lang === 'hi' ? 'आप बचाते हैं' : 'You save'} ${formatINR(detailMrp - product.price)} · `
                    : ''}
                  {t(lang, 'inclusiveOfTaxes')}
                </p>

                {/* Quick Utility Row: Price Drop Alert & Compare Toggle */}
                {(onTogglePriceDropAlert || onToggleCompare) && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    {onTogglePriceDropAlert && (
                      <button
                        type="button"
                        onClick={() => onTogglePriceDropAlert(product)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition ${
                          hasPriceDropAlert
                            ? 'border-amber-400 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#2874F0] hover:text-[#2874F0]'
                        }`}
                      >
                        <i
                          className={`${
                            hasPriceDropAlert ? 'fa-solid fa-bell text-amber-600' : 'fa-regular fa-bell'
                          } text-xs`}
                        ></i>
                        <span>
                          {hasPriceDropAlert ? t(lang, 'priceAlertActive') : t(lang, 'priceDropAlert')}
                        </span>
                      </button>
                    )}

                    {onToggleCompare && (
                      <button
                        type="button"
                        onClick={() => onToggleCompare(product)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition ${
                          isCompared
                            ? 'border-[#2874F0] bg-blue-50 text-[#2874F0]'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-[#2874F0] hover:text-[#2874F0]'
                        }`}
                      >
                        <i className="fa-solid fa-code-compare text-xs"></i>
                        <span>{isCompared ? t(lang, 'addedToCompare') : t(lang, 'compare')}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Interactive Product Variants Selector (Size / Weight / Color) */}
              {variantGroups.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  {variantGroups.map((group) => {
                    const activeOpt = selectedVariantMap[group.label] || group.options[0] || '';
                    const isColorGroup = /colou?r/i.test(group.label);
                    return (
                      <div key={group.label} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-600">
                            Select {group.label}:{' '}
                            <strong className="text-slate-900">{activeOpt}</strong>
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {group.options.map((opt) => {
                            const selected = activeOpt === opt;
                            const swatchHex = isColorGroup ? getSwatchColorHex(opt) : null;
                            return (
                              <button
                                key={`${group.label}-${opt}`}
                                type="button"
                                onClick={() =>
                                  setSelectedVariantMap((prev) => ({
                                    ...prev,
                                    [group.label]: opt,
                                  }))
                                }
                                className={`min-w-[48px] px-3 py-1.5 rounded-md text-xs font-bold border transition inline-flex items-center justify-center gap-1.5 ${
                                  selected
                                    ? 'border-[#2874F0] bg-blue-50 text-[#2874F0] ring-1 ring-[#2874F0]'
                                    : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'
                                }`}
                              >
                                {swatchHex && (
                                  <span
                                    className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: swatchHex }}
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{opt}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Flipkart-Style Available Offers Card (Live Active Promo Codes from Firestore) */}
              <div className="pt-3 border-t border-slate-100">
                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <i className="fa-solid fa-tags text-[#2E7D32] text-xs"></i>
                      <span>{t(lang, 'availableOffers')}</span>
                    </h2>
                    {activeFirestorePromos.length > 0 && (
                      <span className="text-[10px] font-extrabold text-[#2E7D32] uppercase tracking-wide">
                        {lang === 'hi'
                          ? `${activeFirestorePromos.length} सक्रिय कूपन`
                          : `${activeFirestorePromos.length} Active ${activeFirestorePromos.length === 1 ? 'Coupon' : 'Coupons'}`}
                      </span>
                    )}
                  </div>

                  <ul className="space-y-2">
                    {activeFirestorePromos.map((promo) => {
                      const valueText =
                        promo.discountType === 'percent'
                          ? `${promo.discountValue}% ${t(lang, 'offLabel')}${promo.maxDiscount ? (lang === 'hi' ? ` (${formatINR(promo.maxDiscount)} तक)` : ` (up to ${formatINR(promo.maxDiscount)})`) : ''}`
                          : lang === 'hi'
                          ? `सीधे ${formatINR(promo.discountValue)} की छूट`
                          : `Flat ${formatINR(promo.discountValue)} off`;
                      const isCopied = copiedPromoCode === promo.code;
                      return (
                        <li
                          key={promo.id || promo.code}
                          className="flex items-start justify-between gap-2.5 text-xs text-slate-700 leading-relaxed bg-white/90 rounded-lg border border-emerald-100 px-2.5 py-2"
                        >
                          <div className="flex items-start gap-2 min-w-0">
                            <i className="fa-solid fa-tag text-[#2E7D32] text-xs mt-0.5 shrink-0"></i>
                            <span className="min-w-0">
                              <strong className="font-extrabold text-slate-900 font-mono">
                                {promo.code}
                              </strong>
                              {': '}
                              {valueText}
                              {promo.minOrderValue > 0
                                ? lang === 'hi'
                                  ? ` (${formatINR(promo.minOrderValue)} से ऊपर के ऑर्डर पर)`
                                  : ` on orders above ${formatINR(promo.minOrderValue)}`
                                : lang === 'hi'
                                ? ' सभी ऑर्डर पर'
                                : ' on all orders'}
                              {promo.description ? ` — ${promo.description}` : ''}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyPromoCode(promo.code)}
                            className={`px-2 py-1 rounded text-[10px] font-extrabold shrink-0 transition ${
                              isCopied
                                ? 'bg-[#2E7D32] text-white'
                                : 'bg-blue-50 text-[#2874F0] hover:bg-blue-100'
                            }`}
                          >
                            {isCopied ? t(lang, 'copied') : t(lang, 'copy')}
                          </button>
                        </li>
                      );
                    })}

                    <li className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed px-1">
                      <i className="fa-solid fa-truck-fast text-[#2E7D32] text-xs mt-0.5 shrink-0"></i>
                      <span>
                        <strong className="font-bold text-slate-900">
                          {lang === 'hi' ? 'डिलीवरी ऑफ़र:' : 'Delivery Offer:'}
                        </strong>{' '}
                        {lang === 'hi'
                          ? `${formatINR(deliverySettings.freeDeliveryThreshold || 499)} से ऊपर के ऑर्डर पर मुफ़्त होम डिलीवरी · कैश ऑन डिलीवरी उपलब्ध`
                          : `Free doorstep delivery on orders above ${formatINR(deliverySettings.freeDeliveryThreshold || 499)} · Cash on Delivery available`}
                      </span>
                    </li>
                  </ul>
                </div>
              </div>

              {/* Flipkart-Style "Sold by [Seller Name]" Row */}
              <div className="pt-3 border-t border-slate-100 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-blue-50 text-[#2874F0] flex items-center justify-center shrink-0 mt-0.5">
                    <i className="fa-solid fa-store text-xs"></i>
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500">
                      {t(lang, 'soldBy')}{' '}
                      <strong className="text-sm font-extrabold text-[#2874F0]">
                        {sellerDisplayName}
                      </strong>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="inline-flex items-center gap-1 text-[#2E7D32] font-semibold">
                        <i className="fa-solid fa-circle-check text-[10px]"></i>
                        <span>{t(lang, 'verifiedSeller')}</span>
                      </span>
                      <span>·</span>
                      <span>{t(lang, 'sevenDayReplacement')}</span>
                      <span>·</span>
                      <span>{lang === 'hi' ? 'बिल उपलब्ध' : 'GST Invoice Available'}</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Inline "Deliver to [Pincode]" Row directly below Offers */}
              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <i className="fa-solid fa-location-dot text-slate-500 text-sm mt-0.5 shrink-0"></i>
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs text-slate-600">
                        {t(lang, 'deliverTo')}{' '}
                        <strong className="font-mono font-extrabold text-slate-900 tabular-nums">
                          {deliveryPincode}
                        </strong>
                        {pincodeServiceability.zoneLabel && (
                          <span className="ml-1.5 text-[11px] font-semibold text-slate-500">
                            ({pincodeServiceability.zoneLabel})
                          </span>
                        )}
                      </p>
                      {!pincodeServiceability.serviceable ? (
                        <div className="space-y-0.5">
                          <p className="text-xs sm:text-sm font-extrabold text-rose-600 flex items-center gap-1.5">
                            <i className="fa-solid fa-circle-exclamation text-xs"></i>
                            <span>
                              {lang === 'hi'
                                ? `पिनकोड ${deliveryPincode} पर डिलीवरी उपलब्ध नहीं है`
                                : `Currently not deliverable to PIN ${deliveryPincode}`}
                            </span>
                          </p>
                          <p className="text-[11px] text-rose-600/90">
                            {pincodeServiceability.warning ||
                              (lang === 'hi'
                                ? 'कृपया दूसरा 6-अंकों का पिनकोड आज़माएँ।'
                                : 'Please try another 6-digit Indian PIN code.')}
                          </p>
                        </div>
                      ) : (
                        <>
                          <p className="text-xs sm:text-sm flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span
                              className={`font-extrabold ${
                                pincodeEstimate.isExpress
                                  ? 'text-[#2E7D32]'
                                  : pincodeEstimate.isValid
                                  ? 'text-slate-900'
                                  : 'text-rose-600'
                              }`}
                            >
                              {pincodeEstimate.headline}
                            </span>
                            {pincodeEstimate.isValid && (
                              <>
                                <span className="text-slate-300">|</span>
                                <span
                                  className={`font-bold ${
                                    isFreeDelivery ? 'text-[#2E7D32]' : 'text-slate-700'
                                  }`}
                                >
                                  {deliveryFeeLabel}
                                </span>
                              </>
                            )}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {pincodeServiceability.estimatedDelivery || pincodeEstimate.subtext}
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPincodeDraft(deliveryPincode);
                      setEditingPincode((v) => !v);
                    }}
                    className="px-3 py-1.5 rounded-md border border-slate-200 text-xs font-bold text-[#2874F0] hover:bg-blue-50 shrink-0 whitespace-nowrap"
                  >
                    {editingPincode ? t(lang, 'cancel') : t(lang, 'change')}
                  </button>
                </div>

                {editingPincode && (
                  <form onSubmit={handlePincodeSubmit} className="flex items-center gap-2 pt-0.5">
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={6}
                      value={pincodeDraft}
                      onChange={(e) =>
                        setPincodeDraft(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder={
                        lang === 'hi'
                          ? '6-अंकों का पिनकोड दर्ज करें (जैसे 110039)'
                          : 'Enter 6-digit Indian pincode (e.g. 110039)'
                      }
                      className="flex-1 h-9 px-3 rounded-md bg-slate-50 border border-slate-300 text-xs sm:text-sm font-mono focus:bg-white focus:border-[#2874F0] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={pincodeDraft.replace(/\D/g, '').length !== 6}
                      className="px-4 h-9 rounded-md bg-[#2874F0] text-white text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                    >
                      {t(lang, 'check')}
                    </button>
                  </form>
                )}

                {/* Return & Warranty Information Card */}
                <div className="pt-3 border-t border-slate-100 grid sm:grid-cols-2 gap-2">
                  <div
                    className={`rounded-lg border p-2.5 flex items-start gap-2.5 ${
                      !resolvedPolicy.isReturnable
                        ? 'bg-slate-50 border-slate-200'
                        : resolvedPolicy.policyType === 'REPLACEMENT_ONLY'
                        ? 'bg-indigo-50/40 border-indigo-200/80'
                        : 'bg-blue-50/40 border-blue-200/80'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                        !resolvedPolicy.isReturnable
                          ? 'bg-slate-200/80 text-slate-700'
                          : resolvedPolicy.policyType === 'REPLACEMENT_ONLY'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-blue-100 text-[#2874F0]'
                      }`}
                    >
                      <i
                        className={`fa-solid text-xs ${
                          !resolvedPolicy.isReturnable
                            ? 'fa-ban'
                            : resolvedPolicy.policyType === 'REPLACEMENT_ONLY'
                            ? 'fa-arrows-rotate'
                            : 'fa-rotate-left'
                        }`}
                      ></i>
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-extrabold text-slate-900">
                        {resolvedReturnPolicyTitle}
                      </p>
                      <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                        {resolvedReturnPolicyText}
                      </p>
                      {resolvedPolicy.isReturnable && (
                        <p className="text-[10px] font-semibold text-slate-500 mt-1">
                          {lang === 'hi'
                            ? 'डिलीवरी की तारीख से मान्य'
                            : `Calculated from delivery date · ${
                                resolvedPolicy.allowsRefund && resolvedPolicy.allowsReplacement
                                  ? 'Refund or Replacement'
                                  : resolvedPolicy.allowsReplacement
                                  ? 'Replacement Only'
                                  : 'Return & Refund'
                              }`}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 flex items-start gap-2.5">
                    <span className="w-7 h-7 rounded-md bg-emerald-50 text-[#2E7D32] flex items-center justify-center shrink-0 mt-0.5">
                      <i className="fa-solid fa-shield-halved text-xs"></i>
                    </span>
                    <div className="min-w-0">
                      <p className="text-[11px] font-extrabold text-slate-900">
                        {lang === 'hi' ? 'वारंटी और सुरक्षा' : 'Warranty & Assurance'}
                      </p>
                      <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                        {resolvedWarrantyText}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Authentic Flipkart-Style Trust Policy Badges */}
                <div className="pt-2.5 grid grid-cols-3 gap-2">
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2 py-2 text-center flex flex-col items-center gap-1">
                    <span className="w-7 h-7 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center">
                      <i className="fa-solid fa-file-invoice text-xs"></i>
                    </span>
                    <span className="text-[11px] font-bold text-slate-800 leading-tight">
                      {lang === 'hi' ? 'GST बिल' : 'GST Invoice'}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2 py-2 text-center flex flex-col items-center gap-1">
                    <span className="w-7 h-7 rounded-full bg-emerald-50 text-[#2E7D32] flex items-center justify-center">
                      <i className="fa-solid fa-indian-rupee-sign text-xs"></i>
                    </span>
                    <span className="text-[11px] font-bold text-slate-800 leading-tight">
                      {t(lang, 'codAvailable')}
                    </span>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-2 py-2 text-center flex flex-col items-center gap-1">
                    <span className="w-7 h-7 rounded-full bg-amber-50 text-[#FB641B] flex items-center justify-center">
                      <i className="fa-solid fa-circle-check text-xs"></i>
                    </span>
                    <span className="text-[11px] font-bold text-slate-800 leading-tight">
                      {t(lang, 'smartBasketAssured')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quantity & Desktop CTA Buttons */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                {product.stock > 0 ? (
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-bold text-slate-700">
                      {t(lang, 'quantity')}
                    </span>
                    <div className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        className="w-9 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-200/70 rounded-l-md"
                      >
                        <i className="fa-solid fa-minus text-[11px]"></i>
                      </button>
                      <span className="w-9 text-center text-sm font-extrabold tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
                        className="w-9 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-200/70 rounded-r-md"
                      >
                        <i className="fa-solid fa-plus text-[11px]"></i>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                    {lang === 'hi'
                      ? 'अभी स्टॉक समाप्त है — पुनः उपलब्ध होने पर खरीदें।'
                      : 'Currently Out of Stock — unavailable for purchase until restocked.'}
                  </div>
                )}

                {/* Desktop Inline Action Buttons (Synced with Mobile Fixed Bottom Bar) */}
                <div className="hidden md:grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={product.stock <= 0}
                    onClick={handlePrimaryLeftAction}
                    className="h-12 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-slate-900 text-sm font-extrabold disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                  >
                    <i className="fa-solid fa-cart-shopping text-xs"></i>
                    <span>
                      {product.stock <= 0
                        ? t(lang, 'outOfStock')
                        : currentSelectionInCart
                        ? t(lang, 'goToCart')
                        : t(lang, 'addToCart')}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={product.stock <= 0}
                    onClick={() => onAddToCart(product, qty, true, selectedVariantSummary)}
                    className="h-12 rounded-md bg-[#FFC200] hover:bg-[#f2b800] text-slate-950 text-sm font-extrabold disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
                  >
                    <i className="fa-solid fa-bolt text-xs"></i>
                    <span>{t(lang, 'buyNow')}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* Product Highlights & Description */}
            <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4 sm:p-5 space-y-3">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                {t(lang, 'productHighlights')}
              </h2>
              {highlightBullets.length > 0 && (
                <ul className="space-y-1.5">
                  {highlightBullets.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs sm:text-sm text-slate-700">
                      <span className="text-[#2874F0] font-bold mt-0.5">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="pt-2.5 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  {t(lang, 'description')}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {product.description}
                </p>
              </div>
            </section>

            {/* Clean Flipkart-Style Product Specifications Box */}
            <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/60">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {t(lang, 'productSpecifications')}
                </h2>
              </div>
              <dl className="divide-y divide-slate-100 px-4 sm:px-5">
                {productSpecifications.map((spec) => (
                  <div
                    key={spec.label}
                    className="py-2.5 grid grid-cols-12 gap-2 text-xs sm:text-sm"
                  >
                    <dt className="col-span-5 sm:col-span-4 text-slate-500 font-semibold">
                      {spec.label}
                    </dt>
                    <dd className="col-span-7 sm:col-span-8 text-slate-900 font-medium">
                      {spec.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            {/* Verified Purchase Customer Reviews Only */}
            <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {t(lang, 'ratingsAndReviews')}
                  </h2>
                  {reviewCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-xs font-bold tabular-nums">
                      {avgRating.toFixed(1)}
                      <i className="fa-solid fa-star text-[9px]"></i>
                    </span>
                  )}
                </div>

                {deliveredOrderForReview ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenReviewModal({
                        product,
                        order: deliveredOrderForReview,
                        existing: myExistingReview,
                      })
                    }
                    className="px-3 py-1.5 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold transition"
                  >
                    {myExistingReview
                      ? lang === 'hi'
                        ? 'समीक्षा संपादित करें'
                        : 'Edit Your Review'
                      : lang === 'hi'
                      ? 'सत्यापित समीक्षा लिखें'
                      : 'Write Verified Review'}
                  </button>
                ) : (
                  <span className="text-[11px] font-medium text-slate-400">
                    {lang === 'hi'
                      ? 'केवल सत्यापित खरीदारों के लिए (डिलीवरी के बाद)'
                      : 'Verified buyers only (after delivery)'}
                  </span>
                )}
              </div>

              {verifiedReviews.length === 0 ? (
                <div className="py-4 px-3 rounded-lg bg-slate-50 border border-slate-100 text-center space-y-1">
                  <p className="text-xs font-bold text-slate-700">
                    {lang === 'hi' ? 'अभी तक कोई सत्यापित समीक्षा नहीं' : 'No verified reviews yet'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'खरीदारों को ऑर्डर डिलीवर होने के बाद उनकी रेटिंग यहाँ दिखाई देगी।'
                      : 'Ratings appear here once verified buyers receive their delivered order.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {verifiedReviews.map((rev) => (
                    <div key={rev.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm text-white text-[10px] font-bold tabular-nums ${
                            rev.rating >= 4
                              ? 'bg-[#388E3C]'
                              : rev.rating === 3
                              ? 'bg-amber-500'
                              : 'bg-rose-600'
                          }`}
                        >
                          {rev.rating} <i className="fa-solid fa-star text-[8px]"></i>
                        </span>
                        <span className="text-xs font-bold text-slate-900">{rev.title}</span>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">{rev.comment}</p>
                      {rev.photoUrl && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setLightboxPhoto(rev.photoUrl || null)}
                            aria-label="View review photo"
                            className="group relative inline-block rounded-lg overflow-hidden border border-slate-200 hover:border-[#2874F0] transition"
                          >
                            <img
                              src={rev.photoUrl}
                              alt={`Review photo by ${rev.userName}`}
                              className="w-16 h-16 object-cover bg-slate-50 group-hover:scale-105 transition"
                            />
                          </button>
                        </div>
                      )}
                      <p className="text-[11px] text-slate-400 flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-slate-600">{rev.userName}</span>
                        <span className="inline-flex items-center gap-1 text-[#2E7D32] font-semibold">
                          <i className="fa-solid fa-circle-check text-[10px]"></i>
                          <span>{t(lang, 'verifiedBuyer')}</span>
                        </span>
                        <span>·</span>
                        <span>
                          {new Date(rev.created_at).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Questions & Answers Block (Directly below Reviews) */}
            <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4 sm:p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {lang === 'hi' ? 'प्रश्न और उत्तर' : 'Questions & Answers'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'साइज़, वारंटी, असलियत या डिलीवरी के बारे में पूछें'
                      : 'Ask about sizing, warranty, authenticity, or delivery'}
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  {questions.length} {questions.length === 1 ? 'Q&A' : 'Q&As'}
                </span>
              </div>

              {/* Post a Question Form */}
              <form onSubmit={handleQuestionFormSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={questionDraft}
                  onChange={(e) => setQuestionDraft(e.target.value)}
                  maxLength={220}
                  placeholder={
                    lang === 'hi'
                      ? 'इस प्रोडक्ट के बारे में कोई सवाल है? विक्रेता से पूछें...'
                      : 'Have a question about this product? Ask Seller/Admin...'
                  }
                  className="flex-1 min-w-0 h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:border-[#2874F0] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!questionDraft.trim() || questionSubmitting}
                  className="h-10 px-3.5 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-extrabold disabled:opacity-50 shrink-0 whitespace-nowrap transition"
                >
                  {questionSubmitting
                    ? lang === 'hi'
                      ? 'भेजा जा रहा...'
                      : 'Posting...'
                    : lang === 'hi'
                    ? 'सवाल पूछें'
                    : 'Post Question'}
                </button>
              </form>

              {questions.length === 0 ? (
                <div className="py-4 px-3 rounded-lg bg-slate-50 border border-slate-100 text-center space-y-1">
                  <p className="text-xs font-bold text-slate-700">
                    {lang === 'hi' ? 'अभी तक कोई सवाल नहीं' : 'No questions yet'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'hi'
                      ? 'पहला सवाल पूछें — सत्यापित विक्रेता और स्मार्ट बास्केट टीम सीधे जवाब देंगे।'
                      : 'Be the first to ask a question — verified sellers and Smart Basket Admin reply directly here.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {questions.map((q) => {
                    const isReplying = replyOpenId === q.id;
                    return (
                      <div key={q.id} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                        <p className="text-xs sm:text-sm font-bold text-slate-900">
                          <span className="text-slate-500 mr-1.5">Q:</span>
                          {q.question}
                        </p>
                        {q.answer ? (
                          <div className="rounded-lg bg-emerald-50/50 border border-emerald-100 px-3 py-2 space-y-1">
                            <p className="text-xs text-slate-700 leading-relaxed">
                              <span className="font-extrabold text-[#2E7D32] mr-1.5">A:</span>
                              {q.answer}
                            </p>
                            <p className="text-[10px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-700">
                                {q.answeredBy || 'Smart Basket Team'}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[#2874F0] font-bold">
                                <i className="fa-solid fa-circle-check text-[9px]"></i>
                                <span>Verified {q.answeredRole || 'Seller'}</span>
                              </span>
                            </p>
                          </div>
                        ) : (
                          <p className="text-[11px] text-slate-400 pl-3">
                            Awaiting reply from Seller / Admin...
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <span className="text-[10px] text-slate-400">
                            Asked by {q.userName} ·{' '}
                            {new Date(q.created_at).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>

                          {canAnswerQuestions && (
                            <button
                              type="button"
                              onClick={() => {
                                setReplyOpenId(isReplying ? null : q.id);
                                if (!isReplying && q.answer && !replyDrafts[q.id]) {
                                  setReplyDrafts((prev) => ({ ...prev, [q.id]: q.answer || '' }));
                                }
                              }}
                              className="text-[11px] font-bold text-[#2874F0] hover:underline"
                            >
                              {isReplying
                                ? 'Cancel'
                                : q.answer
                                ? `Edit ${answerRole} Reply`
                                : `Reply as ${answerRole}`}
                            </button>
                          )}
                        </div>

                        {canAnswerQuestions && isReplying && (
                          <div className="pt-2 flex items-center gap-2">
                            <input
                              type="text"
                              value={replyDrafts[q.id] || ''}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                              }
                              placeholder={`Write official ${answerRole} reply...`}
                              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-slate-50 border border-slate-300 text-xs focus:bg-white focus:border-[#2874F0] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={!(replyDrafts[q.id] || '').trim() || replySubmittingId === q.id}
                              onClick={() => handleAnswerFormSubmit(q)}
                              className="h-9 px-3 rounded-lg bg-[#2E7D32] hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50 shrink-0"
                            >
                              {replySubmittingId === q.id ? 'Saving...' : 'Save Reply'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Bottom "Similar Products" Horizontal Row from Live Firestore Catalog */}
        {similarProducts.length > 0 && (
          <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {t(lang, 'similarProducts')}
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {similarSameCategoryCount === similarProducts.length
                    ? lang === 'hi'
                      ? `${detailCategory} में और देखें`
                      : `More from ${detailCategory}`
                    : similarSameCategoryCount > 0
                    ? lang === 'hi'
                      ? `${detailCategory} और मिलते-जुलते प्रोडक्ट्स`
                      : `From ${detailCategory} & similar live picks`
                    : t(lang, 'relatedCatalogPicks')}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                  {similarProducts.length} {lang === 'hi' ? 'आइटम' : 'items'}
                </span>
                {onBrowseCategory && (
                  <button
                    type="button"
                    onClick={() => onBrowseCategory(product.cat_id)}
                    className="px-2.5 py-1 rounded-md bg-[#2874F0] hover:bg-[#1e60d5] text-white text-[11px] font-bold transition whitespace-nowrap"
                  >
                    {t(lang, 'viewAll')}
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1">
              {similarProducts.map((sim) => {
                const simMrp = getEffectiveMrp(sim.price, sim.mrp);
                const simDiscount = getDiscountPercent(sim.price, simMrp);
                const simStats = productReviewStats.get(sim.id);
                const simOut = sim.stock <= 0;
                const simWishlisted = wishlistIds.includes(sim.id);
                const rawSimCat = categories.find((c) => c.id === sim.cat_id)?.name;
                const simCatLabel = rawSimCat ? getLocalizedCategoryName(rawSimCat, lang) : '';
                return (
                  <div
                    key={sim.docId || sim.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenProduct(sim)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProduct(sim);
                      }
                    }}
                    className="w-40 sm:w-48 shrink-0 rounded-lg border border-slate-200/80 bg-white hover:border-[#2874F0]/50 hover:shadow-sm overflow-hidden text-left flex flex-col transition group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2874F0]"
                  >
                    <div className="relative aspect-square bg-slate-50 p-2 overflow-hidden">
                      <img
                        src={sim.image}
                        alt={sim.name}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover rounded-md group-hover:scale-105 transition duration-200 ${
                          simOut ? 'opacity-50 grayscale' : ''
                        }`}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWishlist(sim.id);
                        }}
                        aria-label={simWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                        className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/95 border border-slate-200/80 shadow-xs flex items-center justify-center transition active:scale-90 ${
                          simWishlisted ? 'text-[#E53935]' : 'text-slate-400 hover:text-[#E53935]'
                        }`}
                      >
                        <i
                          className={`${simWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-[11px]`}
                        ></i>
                      </button>
                      {simOut && (
                        <span className="absolute bottom-2 left-2 right-2 text-center py-0.5 rounded bg-slate-900/85 text-white text-[9px] font-bold">
                          {t(lang, 'outOfStock')}
                        </span>
                      )}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col">
                      {simCatLabel && (
                        <span className="text-[10px] font-semibold text-slate-400 truncate mb-0.5">
                          {simCatLabel}
                        </span>
                      )}
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug group-hover:text-[#2874F0]">
                        {sim.name}
                      </p>
                      {simStats && simStats.count > 0 && (
                        <div className="mt-1 flex items-center gap-1">
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[10px] font-bold leading-none tabular-nums">
                            {simStats.avg.toFixed(1)}
                            <i className="fa-solid fa-star text-[8px]"></i>
                          </span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            ({simStats.count})
                          </span>
                        </div>
                      )}
                      <div className="mt-auto pt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                          {formatINR(sim.price)}
                        </span>
                        {simMrp > sim.price && (
                          <span className="text-[10px] text-slate-400 line-through font-mono tabular-nums">
                            {formatINR(simMrp)}
                          </span>
                        )}
                        {simDiscount > 0 && (
                          <span className="text-[10px] font-bold text-[#2E7D32] tabular-nums">
                            {simDiscount}% {t(lang, 'offLabel')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Horizontal Recently Viewed Products Shelf */}
        {otherRecentlyViewed.length > 0 && (
          <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                  {t(lang, 'recentlyViewedProducts')}
                </h2>
                <p className="text-[11px] text-slate-500">{t(lang, 'pickUpWhereYouLeftOff')}</p>
              </div>
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums">
                {otherRecentlyViewed.length} {lang === 'hi' ? 'आइटम' : 'items'}
              </span>
            </div>

            <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1">
              {otherRecentlyViewed.map((rv) => {
                const rvMrp = getEffectiveMrp(rv.price, rv.mrp);
                const rvDiscount = getDiscountPercent(rv.price, rvMrp);
                return (
                  <button
                    key={`rv-${rv.docId || rv.id}`}
                    type="button"
                    onClick={() => onOpenProduct(rv)}
                    className="w-36 sm:w-44 shrink-0 rounded-lg border border-slate-200/80 bg-white hover:border-[#2874F0]/50 overflow-hidden text-left flex flex-col transition group"
                  >
                    <div className="relative aspect-square bg-slate-50 p-2 overflow-hidden">
                      <img
                        src={rv.image}
                        alt={rv.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover rounded-md group-hover:scale-105 transition duration-200"
                      />
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col">
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug group-hover:text-[#2874F0]">
                        {rv.name}
                      </p>
                      <div className="mt-auto pt-1.5 flex flex-wrap items-baseline gap-x-1.5">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                          {formatINR(rv.price)}
                        </span>
                        {rvDiscount > 0 && (
                          <span className="text-[10px] font-bold text-[#2E7D32] tabular-nums">
                            {rvDiscount}% {t(lang, 'offLabel')}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Horizontal Popular Products Shelf (Strictly Sorted by Real Order Count — Never Fabricated) */}
        {popularProducts.length > 0 && (
          <section className="bg-white sm:rounded-xl border-y sm:border border-slate-200/80 p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-1.5">
                  <i className="fa-solid fa-fire-flame-curved text-[#FB641B] text-xs"></i>
                  <span>
                    {lang === 'hi' ? 'लोकप्रिय प्रोडक्ट्स' : 'Popular Products'}
                  </span>
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {hasAnyPopularRealOrders
                    ? lang === 'hi'
                      ? 'वास्तविक ग्राहक ऑर्डर के आधार पर शीर्ष उत्पाद'
                      : 'Ranked by verified Smart Basket customer orders'
                    : lang === 'hi'
                    ? 'स्मार्ट बास्केट लाइव कैटलॉग से चुनिंदा उत्पाद'
                    : 'Top live catalog picks from Smart Basket'}
                </p>
              </div>
              <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
                {popularProducts.length} {lang === 'hi' ? 'आइटम' : 'items'}
              </span>
            </div>

            <div className="flex items-stretch gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1">
              {popularProducts.map(({ product: pop, realOrders, realRating, realReviews }) => {
                const popMrp = getEffectiveMrp(pop.price, pop.mrp);
                const popDiscount = getDiscountPercent(pop.price, popMrp);
                const popOut = pop.stock <= 0;
                const popWishlisted = wishlistIds.includes(pop.id);
                const rawPopCat = categories.find((c) => c.id === pop.cat_id)?.name;
                const popCatLabel = rawPopCat ? getLocalizedCategoryName(rawPopCat, lang) : '';
                return (
                  <div
                    key={`pop-${pop.docId || pop.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenProduct(pop)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenProduct(pop);
                      }
                    }}
                    className="w-40 sm:w-48 shrink-0 rounded-lg border border-slate-200/80 bg-white hover:border-[#2874F0]/50 hover:shadow-sm overflow-hidden text-left flex flex-col transition group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2874F0]"
                  >
                    <div className="relative aspect-square bg-slate-50 p-2 overflow-hidden">
                      <img
                        src={pop.image}
                        alt={pop.name}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover rounded-md group-hover:scale-105 transition duration-200 ${
                          popOut ? 'opacity-50 grayscale' : ''
                        }`}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleWishlist(pop.id);
                        }}
                        aria-label={popWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
                        className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/95 border border-slate-200/80 shadow-xs flex items-center justify-center transition active:scale-90 ${
                          popWishlisted ? 'text-[#E53935]' : 'text-slate-400 hover:text-[#E53935]'
                        }`}
                      >
                        <i
                          className={`${popWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart text-[11px]`}
                        ></i>
                      </button>
                      {popOut ? (
                        <span className="absolute bottom-2 left-2 right-2 text-center py-0.5 rounded bg-slate-900/85 text-white text-[9px] font-bold">
                          {t(lang, 'outOfStock')}
                        </span>
                      ) : realOrders > 0 ? (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[9px] font-bold tabular-nums">
                          {realOrders} {realOrders === 1 ? 'order' : 'orders'}
                        </span>
                      ) : pop.isFeatured ? (
                        <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-[#2874F0] text-white text-[9px] font-bold uppercase">
                          Featured
                        </span>
                      ) : null}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col">
                      {popCatLabel && (
                        <span className="text-[10px] font-semibold text-slate-400 truncate mb-0.5">
                          {popCatLabel}
                        </span>
                      )}
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug group-hover:text-[#2874F0]">
                        {pop.name}
                      </p>
                      {realReviews > 0 && (
                        <div className="mt-1 flex items-center gap-1">
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[10px] font-bold leading-none tabular-nums">
                            {realRating.toFixed(1)}
                            <i className="fa-solid fa-star text-[8px]"></i>
                          </span>
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            ({realReviews})
                          </span>
                        </div>
                      )}
                      <div className="mt-auto pt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                        <span className="text-xs sm:text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                          {formatINR(pop.price)}
                        </span>
                        {popMrp > pop.price && (
                          <span className="text-[10px] text-slate-400 line-through font-mono tabular-nums">
                            {formatINR(popMrp)}
                          </span>
                        )}
                        {popDiscount > 0 && (
                          <span className="text-[10px] font-bold text-[#2E7D32] tabular-nums">
                            {popDiscount}% {t(lang, 'offLabel')}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Authentic Flipkart Fixed Full-Width Bottom Action Bar (Flush Two-Button Split) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-[0_-2px_10px_rgba(15,23,42,0.08)] pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-2 h-13">
          <button
            type="button"
            disabled={product.stock <= 0}
            onClick={handlePrimaryLeftAction}
            className="h-full bg-white text-slate-900 text-sm font-extrabold border-r border-slate-200 active:bg-slate-50 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
          >
            <i className="fa-solid fa-cart-shopping text-xs"></i>
            <span>
              {product.stock <= 0
                ? t(lang, 'outOfStock')
                : currentSelectionInCart
                ? t(lang, 'goToCart')
                : t(lang, 'addToCart')}
            </span>
          </button>
          <button
            type="button"
            disabled={product.stock <= 0}
            onClick={() => onAddToCart(product, qty, true, selectedVariantSummary)}
            className="h-full bg-[#FFC200] hover:bg-[#f2b800] text-slate-950 text-sm font-extrabold active:brightness-95 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed transition flex items-center justify-center gap-2"
          >
            <i className="fa-solid fa-bolt text-xs"></i>
            <span>{t(lang, 'buyNow')}</span>
          </button>
        </div>
      </div>

      {/* Review Photo Lightbox Modal */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              aria-label="Close photo preview"
              className="absolute top-2.5 right-2.5 w-9 h-9 rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
            <img
              src={lightboxPhoto}
              alt="Customer review photo"
              className="w-full max-h-[75vh] object-contain bg-slate-100"
            />
          </div>
        </div>
      )}
    </div>
  );
};
