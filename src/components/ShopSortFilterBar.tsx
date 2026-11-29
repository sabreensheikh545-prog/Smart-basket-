import React, { useEffect, useMemo, useState } from 'react';
import {
  CatalogFilterState,
  CatalogSortOption,
  Category,
  EMPTY_CATALOG_FILTERS,
  PriceRangeBucket,
  Product,
  checkPincodeServiceability,
  getDiscountPercent,
  getEffectiveMrp,
  isProductStorefrontVisible,
} from '../types';
import { AppLanguage, getLocalizedCategoryName, t } from '../utils/i18n';
import {
  DISCOVERY_CATEGORY_GROUPS,
  evaluateProductSearchMatch,
  extractCatalogBrands,
  getEffectiveProductBrand,
  productMatchesDiscoveryCategoryKey,
  productMatchesSubcategoryFilter,
} from '../utils/productSearch';

export interface ProductReviewStatSummary {
  avg: number;
  count: number;
}

export const SORT_OPTIONS: { id: CatalogSortOption; label: string; hiLabel: string; hint?: string }[] = [
  { id: 'relevance', label: 'Relevance', hiLabel: 'प्रासंगिकता' },
  { id: 'popularity', label: 'Popularity', hiLabel: 'लोकप्रियता (अधिक ऑर्डर)', hint: 'Based on real orders' },
  { id: 'price_asc', label: 'Price: Low to High', hiLabel: 'कीमत: कम से ज़्यादा' },
  { id: 'price_desc', label: 'Price: High to Low', hiLabel: 'कीमत: ज़्यादा से कम' },
  { id: 'top_rated', label: 'Highest Rated', hiLabel: 'उच्चतम रेटेड' },
  { id: 'newest', label: 'New Arrivals', hiLabel: 'नए उत्पाद' },
  { id: 'best_discount', label: 'Best Discounts', hiLabel: 'सर्वोत्तम छूट' },
];

export const PRICE_RANGE_OPTIONS: { id: PriceRangeBucket; label: string }[] = [
  { id: 'under_500', label: 'Under ₹500' },
  { id: '500_2000', label: '₹500 – ₹2,000' },
  { id: 'above_2000', label: 'Above ₹2,000' },
];

export const DISCOUNT_FILTER_OPTIONS: { value: number; label: string; hiLabel: string }[] = [
  { value: 50, label: '50% Off or more', hiLabel: '50% या अधिक छूट' },
  { value: 30, label: '30% Off or more', hiLabel: '30% या अधिक छूट' },
  { value: 20, label: '20% Off or more', hiLabel: '20% या अधिक छूट' },
  { value: 10, label: '10% Off or more', hiLabel: '10% या अधिक छूट' },
  { value: 0, label: 'All Discounts', hiLabel: 'सभी उत्पाद' },
];

export function matchesPriceBuckets(price: number, buckets: PriceRangeBucket[]): boolean {
  if (buckets.length === 0) return true;
  return buckets.some((b) => {
    if (b === 'under_500') return price < 500;
    if (b === '500_2000') return price >= 500 && price <= 2000;
    if (b === 'above_2000') return price > 2000;
    return true;
  });
}

export function countActiveCatalogFilters(filters: CatalogFilterState, maxPrice = 0): number {
  const hasCustomSliderRange =
    (typeof filters.minPrice === 'number' && filters.minPrice > 0) ||
    (typeof filters.maxPrice === 'number' && filters.maxPrice > 0);
  const hasMinRating = typeof filters.minRating === 'number' && filters.minRating > 0;
  const hasMinDiscount = typeof filters.minDiscount === 'number' && filters.minDiscount > 0;
  const cleanPin = (filters.deliveryPincode || '').replace(/\D/g, '');
  const hasDeliveryPin = /^[1-9][0-9]{5}$/.test(cleanPin);
  return (
    filters.priceRanges.length +
    (hasCustomSliderRange ? 1 : 0) +
    filters.categoryIds.length +
    (filters.discoveryCategories?.length || 0) +
    (filters.subcategories?.length || 0) +
    (filters.brands?.length || 0) +
    (hasMinRating ? 1 : 0) +
    (hasMinDiscount ? 1 : 0) +
    (filters.inStockOnly ? 1 : 0) +
    (hasDeliveryPin ? 1 : 0) +
    (maxPrice > 0 ? 1 : 0)
  );
}

export function applyCatalogFiltersAndSort(params: {
  products: Product[];
  categories: Category[];
  searchQuery?: string;
  filters: CatalogFilterState;
  maxPrice?: number;
  sortBy: CatalogSortOption;
  reviewStats?: Map<number, ProductReviewStatSummary>;
  orderCounts?: Map<number, number>;
  extraServiceablePincodes?: string[];
  blockedPincodes?: string[];
}): Product[] {
  const {
    products,
    categories,
    searchQuery = '',
    filters,
    maxPrice = 0,
    sortBy,
    reviewStats,
    orderCounts,
    extraServiceablePincodes = [],
    blockedPincodes = [],
  } = params;

  const q = searchQuery.trim();

  // Expand selected category IDs to also include their Admin subcategories (parentCategoryId)
  const expandedCategoryIds = new Set<number>();
  if (filters.categoryIds.length > 0) {
    filters.categoryIds.forEach((cid) => {
      expandedCategoryIds.add(cid);
      categories
        .filter((c) => c.parentCategoryId === cid)
        .forEach((sub) => expandedCategoryIds.add(sub.id));
    });
  }

  const selectedDiscoveryKeys = filters.discoveryCategories || [];
  const selectedSubcategories = filters.subcategories || [];
  const selectedBrandsLower = new Set(
    (filters.brands || []).map((b) => b.trim().toLowerCase()).filter(Boolean)
  );

  const cleanPin = (filters.deliveryPincode || '').replace(/\D/g, '').slice(0, 6);
  const hasValidDeliveryPin = /^[1-9][0-9]{5}$/.test(cleanPin);
  const pinCheck = hasValidDeliveryPin
    ? checkPincodeServiceability(cleanPin, {
        extraServiceablePincodes,
        blockedPincodes,
      })
    : null;

  const searchScores = new Map<number, number>();

  const filtered = products.filter((p) => {
    // STRICT VISIBILITY RULE: Hide products explicitly marked pending or rejected; keep approved/legacy visible
    if (!isProductStorefrontVisible(p)) return false;

    // Category / Discovery Category filter (OR between selected Firestore IDs and canonical groups when both present)
    if (expandedCategoryIds.size > 0 || selectedDiscoveryKeys.length > 0) {
      const matchesCatId = expandedCategoryIds.size > 0 && expandedCategoryIds.has(p.cat_id);
      const matchesDiscovery =
        selectedDiscoveryKeys.length > 0 &&
        selectedDiscoveryKeys.some((key) => productMatchesDiscoveryCategoryKey(p, key, categories));
      if (!matchesCatId && !matchesDiscovery) return false;
    }

    // Subcategory filter
    if (selectedSubcategories.length > 0) {
      const matchesSub = selectedSubcategories.some((sub) =>
        productMatchesSubcategoryFilter(p, sub, categories)
      );
      if (!matchesSub) return false;
    }

    // Brand filter
    if (selectedBrandsLower.size > 0) {
      const prodBrand = getEffectiveProductBrand(p).toLowerCase();
      if (!prodBrand || !selectedBrandsLower.has(prodBrand)) return false;
    }

    // Availability filter
    if (filters.inStockOnly && p.stock <= 0) return false;

    // Price buckets & custom min/max price
    if (!matchesPriceBuckets(p.price, filters.priceRanges)) return false;
    if (typeof filters.minPrice === 'number' && filters.minPrice > 0 && p.price < filters.minPrice) {
      return false;
    }
    if (typeof filters.maxPrice === 'number' && filters.maxPrice > 0 && p.price > filters.maxPrice) {
      return false;
    }
    if (maxPrice > 0 && p.price > maxPrice) return false;

    // Customer Rating filter
    if (typeof filters.minRating === 'number' && filters.minRating > 0) {
      const stat = reviewStats?.get(p.id);
      const effectiveRating = stat && stat.count > 0 ? stat.avg : Number(p.rating || 0);
      if (effectiveRating < filters.minRating) return false;
    }

    // Minimum Discount % filter
    if (typeof filters.minDiscount === 'number' && filters.minDiscount > 0) {
      const effectiveMrp = getEffectiveMrp(p.price, p.mrp);
      const discountPct = getDiscountPercent(p.price, effectiveMrp);
      if (discountPct < filters.minDiscount) return false;
    }

    // Delivery PIN code serviceability filter
    if (hasValidDeliveryPin && pinCheck) {
      if (pinCheck.blocked) return false;
      const productPins = Array.isArray(p.serviceablePincodes) ? p.serviceablePincodes : [];
      if (productPins.length > 0) {
        if (!productPins.includes(cleanPin)) return false;
      } else if (!pinCheck.serviceable) {
        return false;
      }
    }

    // Typo-tolerant & partial search across Name, Brand, Category, Subcategory, SKU, ID, Description
    if (q) {
      const res = evaluateProductSearchMatch(p, q, categories);
      if (!res.matched) return false;
      searchScores.set(p.id, res.score);
    }

    return true;
  });

  const getProductOrderCount = (item: Product): number => {
    const mapCnt = orderCounts?.get(item.id) || 0;
    const fieldCnt = typeof item.orderCount === 'number' ? item.orderCount : 0;
    return Math.max(mapCnt, fieldCnt);
  };

  if (sortBy === 'price_asc') {
    return [...filtered].sort((a, b) => a.price - b.price || a.id - b.id);
  }
  if (sortBy === 'price_desc') {
    return [...filtered].sort((a, b) => b.price - a.price || b.id - a.id);
  }
  if (sortBy === 'popularity') {
    return [...filtered].sort((a, b) => {
      const ordDiff = getProductOrderCount(b) - getProductOrderCount(a);
      if (ordDiff !== 0) return ordDiff;
      const sA = reviewStats?.get(a.id);
      const sB = reviewStats?.get(b.id);
      const revDiff = (sB?.count ?? Number(b.reviews || 0)) - (sA?.count ?? Number(a.reviews || 0));
      if (revDiff !== 0) return revDiff;
      return (sB?.avg ?? Number(b.rating || 0)) - (sA?.avg ?? Number(a.rating || 0));
    });
  }
  if (sortBy === 'top_rated') {
    return [...filtered].sort((a, b) => {
      const sA = reviewStats?.get(a.id);
      const sB = reviewStats?.get(b.id);
      const avgA = sA && sA.count > 0 ? sA.avg : Number(a.rating || 0);
      const avgB = sB && sB.count > 0 ? sB.avg : Number(b.rating || 0);
      const diff = avgB - avgA;
      if (diff !== 0) return diff;
      const cntA = sA?.count ?? Number(a.reviews || 0);
      const cntB = sB?.count ?? Number(b.reviews || 0);
      return cntB - cntA;
    });
  }
  if (sortBy === 'newest') {
    return [...filtered].sort((a, b) => {
      const tA = Date.parse(a.created_at || '') || 0;
      const tB = Date.parse(b.created_at || '') || 0;
      if (tB !== tA) return tB - tA;
      return b.id - a.id;
    });
  }
  if (sortBy === 'best_discount') {
    return [...filtered].sort((a, b) => {
      const dA = getDiscountPercent(a.price, getEffectiveMrp(a.price, a.mrp));
      const dB = getDiscountPercent(b.price, getEffectiveMrp(b.price, b.mrp));
      if (dB !== dA) return dB - dA;
      return a.price - b.price;
    });
  }

  if (q) {
    return [...filtered].sort((a, b) => {
      const scoreDiff = (searchScores.get(b.id) || 0) - (searchScores.get(a.id) || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return getProductOrderCount(b) - getProductOrderCount(a);
    });
  }

  return filtered;
}

interface Props {
  sortBy: CatalogSortOption;
  onSortChange: (next: CatalogSortOption) => void;
  filters: CatalogFilterState;
  onApplyFilters: (next: CatalogFilterState) => void;
  onResetAll: () => void;
  categories: Category[];
  allProducts: Product[];
  reviewStats?: Map<number, ProductReviewStatSummary>;
  orderCounts?: Map<number, number>;
  searchQuery?: string;
  maxPrice?: number;
  stickyTopClass?: string;
  hideCategoryFilter?: boolean;
  defaultDeliveryPincode?: string;
  extraServiceablePincodes?: string[];
  blockedPincodes?: string[];
  lang?: AppLanguage;
}

type FilterPaneTab =
  | 'price'
  | 'category'
  | 'brand'
  | 'rating'
  | 'discount'
  | 'availability'
  | 'pincode';

export const ShopSortFilterBar: React.FC<Props> = ({
  sortBy,
  onSortChange,
  filters,
  onApplyFilters,
  onResetAll,
  categories,
  allProducts,
  reviewStats,
  orderCounts,
  searchQuery = '',
  maxPrice = 0,
  stickyTopClass = 'top-[96px] md:top-[56px]',
  hideCategoryFilter = false,
  defaultDeliveryPincode = '110039',
  extraServiceablePincodes = [],
  blockedPincodes = [],
  lang = 'en',
}) => {
  const [sortSheetOpen, setSortSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [activeFilterTab, setActiveFilterTab] = useState<FilterPaneTab>('price');
  const [draftFilters, setDraftFilters] = useState<CatalogFilterState>(filters);
  const [brandSearch, setBrandSearch] = useState('');

  const visibleCatalogProducts = useMemo(
    () => allProducts.filter((p) => isProductStorefrontVisible(p)),
    [allProducts]
  );

  const catalogMaxPrice = useMemo(() => {
    const highest = visibleCatalogProducts.reduce((acc, p) => Math.max(acc, Number(p.price || 0)), 0);
    if (highest <= 0) return 10000;
    return Math.max(1000, Math.ceil(highest / 500) * 500);
  }, [visibleCatalogProducts]);

  const sliderStep = catalogMaxPrice > 20000 ? 500 : catalogMaxPrice > 5000 ? 100 : 50;

  const availableBrands = useMemo(
    () => extractCatalogBrands(visibleCatalogProducts),
    [visibleCatalogProducts]
  );

  const filteredBrandOptions = useMemo(() => {
    const q = brandSearch.trim().toLowerCase();
    if (!q) return availableBrands;
    return availableBrands.filter((b) => b.brand.toLowerCase().includes(q));
  }, [availableBrands, brandSearch]);

  // Separate top-level Admin Firestore categories & subcategories
  const parentAdminCategories = useMemo(
    () => categories.filter((c) => !c.parentCategoryId),
    [categories]
  );

  const subcategoriesByParentId = useMemo(() => {
    const map = new Map<number, Category[]>();
    categories.forEach((c) => {
      if (c.parentCategoryId != null) {
        const list = map.get(c.parentCategoryId) || [];
        list.push(c);
        map.set(c.parentCategoryId, list);
      }
    });
    return map;
  }, [categories]);

  useEffect(() => {
    if (filterSheetOpen) {
      setDraftFilters({
        ...EMPTY_CATALOG_FILTERS,
        ...filters,
        discoveryCategories: filters.discoveryCategories || [],
        subcategories: filters.subcategories || [],
        brands: filters.brands || [],
        deliveryPincode: filters.deliveryPincode || '',
      });
      setBrandSearch('');
      if (hideCategoryFilter && activeFilterTab === 'category') {
        setActiveFilterTab('price');
      }
    }
  }, [filterSheetOpen, filters, hideCategoryFilter, activeFilterTab]);

  const getSortLabel = (id: CatalogSortOption) => {
    const found = SORT_OPTIONS.find((opt) => opt.id === id);
    if (!found) return t(lang, 'relevance');
    return lang === 'hi' ? found.hiLabel : found.label;
  };

  const getPriceBucketLabel = (id: PriceRangeBucket) => {
    if (id === 'under_500') return lang === 'hi' ? '₹500 से कम' : 'Under ₹500';
    if (id === '500_2000') return '₹500 – ₹2,000';
    return lang === 'hi' ? '₹2,000 से अधिक' : 'Above ₹2,000';
  };

  const activeFilterCount = countActiveCatalogFilters(filters, maxPrice);
  const activeSortLabel = getSortLabel(sortBy);

  const draftMatchCount = useMemo(
    () =>
      applyCatalogFiltersAndSort({
        products: visibleCatalogProducts,
        categories,
        searchQuery,
        filters: draftFilters,
        sortBy,
        reviewStats,
        orderCounts,
        extraServiceablePincodes,
        blockedPincodes,
      }).length,
    [
      visibleCatalogProducts,
      categories,
      searchQuery,
      draftFilters,
      sortBy,
      reviewStats,
      orderCounts,
      extraServiceablePincodes,
      blockedPincodes,
    ]
  );

  const draftPinClean = (draftFilters.deliveryPincode || '').replace(/\D/g, '').slice(0, 6);
  const draftPinStatus = useMemo(
    () =>
      draftPinClean.length === 6
        ? checkPincodeServiceability(draftPinClean, {
            extraServiceablePincodes,
            blockedPincodes,
          })
        : null,
    [draftPinClean, extraServiceablePincodes, blockedPincodes]
  );

  const appliedPinClean = (filters.deliveryPincode || '').replace(/\D/g, '').slice(0, 6);
  const appliedPinStatus = useMemo(
    () =>
      appliedPinClean.length === 6
        ? checkPincodeServiceability(appliedPinClean, {
            extraServiceablePincodes,
            blockedPincodes,
          })
        : null,
    [appliedPinClean, extraServiceablePincodes, blockedPincodes]
  );

  const toggleDraftPriceRange = (bucket: PriceRangeBucket) => {
    setDraftFilters((prev) => ({
      ...prev,
      priceRanges: prev.priceRanges.includes(bucket)
        ? prev.priceRanges.filter((b) => b !== bucket)
        : [...prev.priceRanges, bucket],
    }));
  };

  const toggleDraftCategory = (catId: number) => {
    setDraftFilters((prev) => ({
      ...prev,
      categoryIds: prev.categoryIds.includes(catId)
        ? prev.categoryIds.filter((id) => id !== catId)
        : [...prev.categoryIds, catId],
    }));
  };

  const toggleDraftDiscoveryCategory = (key: string) => {
    setDraftFilters((prev) => {
      const current = prev.discoveryCategories || [];
      return {
        ...prev,
        discoveryCategories: current.includes(key)
          ? current.filter((k) => k !== key)
          : [...current, key],
      };
    });
  };

  const toggleDraftSubcategory = (subLabel: string) => {
    setDraftFilters((prev) => {
      const current = prev.subcategories || [];
      return {
        ...prev,
        subcategories: current.includes(subLabel)
          ? current.filter((s) => s !== subLabel)
          : [...current, subLabel],
      };
    });
  };

  const toggleDraftBrand = (brand: string) => {
    setDraftFilters((prev) => {
      const current = prev.brands || [];
      const exists = current.some((b) => b.toLowerCase() === brand.toLowerCase());
      return {
        ...prev,
        brands: exists
          ? current.filter((b) => b.toLowerCase() !== brand.toLowerCase())
          : [...current, brand],
      };
    });
  };

  const draftMinPriceVal = draftFilters.minPrice ?? 0;
  const draftMaxPriceVal =
    draftFilters.maxPrice && draftFilters.maxPrice > 0
      ? Math.min(draftFilters.maxPrice, catalogMaxPrice)
      : catalogMaxPrice;
  const hasDraftSliderRange =
    (typeof draftFilters.minPrice === 'number' && draftFilters.minPrice > 0) ||
    (typeof draftFilters.maxPrice === 'number' &&
      draftFilters.maxPrice > 0 &&
      draftFilters.maxPrice < catalogMaxPrice);

  const hasAppliedSliderRange =
    (typeof filters.minPrice === 'number' && filters.minPrice > 0) ||
    (typeof filters.maxPrice === 'number' && filters.maxPrice > 0);

  const handleApplyDraft = () => {
    const rawMin = Math.max(0, Math.floor(Number(draftFilters.minPrice || 0)));
    const rawMax = Math.max(0, Math.floor(Number(draftFilters.maxPrice || 0)));
    const cleanedMax = rawMax > 0 && rawMax < catalogMaxPrice ? rawMax : 0;
    const cleanedMin = cleanedMax > 0 && rawMin > cleanedMax ? cleanedMax : rawMin;
    const cleanedPin = (draftFilters.deliveryPincode || '').replace(/\D/g, '').slice(0, 6);

    onApplyFilters({
      ...draftFilters,
      minPrice: cleanedMin,
      maxPrice: cleanedMax,
      deliveryPincode: /^[1-9][0-9]{5}$/.test(cleanedPin) ? cleanedPin : '',
    });
    setFilterSheetOpen(false);
  };

  const handleClearDraft = () => {
    setDraftFilters(EMPTY_CATALOG_FILTERS);
  };

  const openFilterAtTab = (tab: FilterPaneTab) => {
    setActiveFilterTab(tab);
    setFilterSheetOpen(true);
  };

  const quickPinCode = /^\d{6}$/.test(defaultDeliveryPincode) ? defaultDeliveryPincode : '110039';

  return (
    <>
      {/* Clean Sticky Split Bar: 50% Sort | 50% Filter + Quick One-Tap Filter Controls */}
      <div
        className={`sticky ${stickyTopClass} z-30 bg-white border-b border-slate-200/90 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}
      >
        <div className="max-w-7xl mx-auto grid grid-cols-2 divide-x divide-slate-200 h-11 sm:h-12">
          <button
            type="button"
            onClick={() => setSortSheetOpen(true)}
            aria-label="Sort products"
            className="h-full px-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 active:bg-slate-100 transition whitespace-nowrap"
          >
            <i className="fa-solid fa-arrow-down-up-across-line text-[13px] text-[#2874F0]"></i>
            <span>{t(lang, 'sort')}</span>
            {sortBy !== 'relevance' && (
              <span className="hidden sm:inline text-[11px] font-semibold text-[#2874F0] truncate max-w-[160px]">
                · {activeSortLabel}
              </span>
            )}
            {sortBy !== 'relevance' && (
              <span className="sm:hidden text-[10px] font-extrabold text-[#2874F0]">•</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label="Filter products"
            className="h-full px-3 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 active:bg-slate-100 transition whitespace-nowrap"
          >
            <i className="fa-solid fa-sliders text-[13px] text-[#2874F0]"></i>
            <span>{t(lang, 'filter')}</span>
            {activeFilterCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-sm bg-[#2874F0] text-white text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>

        {/* One-Tap Interactive Discovery Quick Filters (Single-Line, Scrollable) */}
        <div className="max-w-7xl mx-auto px-2.5 sm:px-4 py-1.5 border-t border-slate-100 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() =>
              onApplyFilters({
                ...filters,
                inStockOnly: !filters.inStockOnly,
              })
            }
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              filters.inStockOnly
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            {lang === 'hi' ? 'स्टॉक में' : 'In Stock'}
          </button>

          <button
            type="button"
            onClick={() =>
              onApplyFilters({
                ...filters,
                minRating: (filters.minRating || 0) === 4 ? 0 : 4,
              })
            }
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              (filters.minRating || 0) >= 4
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            4★ &amp; {lang === 'hi' ? 'अधिक' : 'Up'}
          </button>

          <button
            type="button"
            onClick={() =>
              onApplyFilters({
                ...filters,
                minDiscount: (filters.minDiscount || 0) >= 20 ? 0 : 20,
              })
            }
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              (filters.minDiscount || 0) >= 20
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            {lang === 'hi' ? '20%+ छूट' : '20%+ Off'}
          </button>

          <button
            type="button"
            onClick={() => openFilterAtTab('pincode')}
            className={`h-7 px-2.5 rounded-md text-[11px] font-bold border inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
              appliedPinClean.length === 6
                ? appliedPinStatus?.serviceable
                  ? 'bg-emerald-50 text-[#2E7D32] border-emerald-300'
                  : 'bg-rose-50 text-rose-700 border-rose-300'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            <i className="fa-solid fa-location-dot text-[10px]"></i>
            <span>
              {appliedPinClean.length === 6
                ? `PIN ${appliedPinClean}`
                : lang === 'hi'
                ? `पिन चेक (${quickPinCode})`
                : `Delivery PIN (${quickPinCode})`}
            </span>
          </button>

          {availableBrands.length > 0 && (
            <button
              type="button"
              onClick={() => openFilterAtTab('brand')}
              className={`h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                (filters.brands?.length || 0) > 0
                  ? 'bg-[#2874F0] text-white border-[#2874F0]'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
              }`}
            >
              {lang === 'hi' ? 'ब्रांड' : 'Brand'}
              {(filters.brands?.length || 0) > 0 ? ` (${filters.brands!.length})` : ''}
            </button>
          )}

          <button
            type="button"
            onClick={() => onSortChange(sortBy === 'popularity' ? 'relevance' : 'popularity')}
            className={`hidden md:inline-flex items-center h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              sortBy === 'popularity'
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            {lang === 'hi' ? 'लोकप्रिय' : 'Popularity'}
          </button>

          <button
            type="button"
            onClick={() => onSortChange(sortBy === 'best_discount' ? 'relevance' : 'best_discount')}
            className={`hidden md:inline-flex items-center h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              sortBy === 'best_discount'
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            {lang === 'hi' ? 'बेस्ट डिस्काउंट' : 'Best Discounts'}
          </button>

          <button
            type="button"
            onClick={() => onSortChange(sortBy === 'newest' ? 'relevance' : 'newest')}
            className={`hidden md:inline-flex items-center h-7 px-2.5 rounded-md text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
              sortBy === 'newest'
                ? 'bg-[#2874F0] text-white border-[#2874F0]'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#2874F0] hover:text-[#2874F0]'
            }`}
          >
            {lang === 'hi' ? 'नए उत्पाद' : 'New Arrivals'}
          </button>
        </div>

        {/* Quiet Active Filter Summary Bar */}
        {activeFilterCount > 0 && (
          <div className="max-w-7xl mx-auto px-3 sm:px-4 py-1.5 bg-white border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-slate-600 font-medium whitespace-nowrap">
              {hasAppliedSliderRange && (
                <span className="inline-flex items-center gap-1 text-slate-800 font-semibold tabular-nums">
                  ₹{(filters.minPrice || 0).toLocaleString('en-IN')} – ₹
                  {(filters.maxPrice && filters.maxPrice > 0
                    ? filters.maxPrice
                    : catalogMaxPrice
                  ).toLocaleString('en-IN')}
                  <button
                    type="button"
                    aria-label="Remove custom price range"
                    onClick={() =>
                      onApplyFilters({
                        ...filters,
                        minPrice: 0,
                        maxPrice: 0,
                      })
                    }
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.priceRanges.map((b) => (
                <span key={b} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                  {getPriceBucketLabel(b)}
                  <button
                    type="button"
                    aria-label="Remove price filter"
                    onClick={() =>
                      onApplyFilters({
                        ...filters,
                        priceRanges: filters.priceRanges.filter((x) => x !== b),
                      })
                    }
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
              {(filters.discoveryCategories || []).map((key) => {
                const grp = DISCOVERY_CATEGORY_GROUPS.find((g) => g.key === key);
                if (!grp) return null;
                return (
                  <span key={key} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                    <span className="text-slate-300">·</span>
                    {getLocalizedCategoryName(grp.label, lang)}
                    <button
                      type="button"
                      aria-label={`Remove ${grp.label} filter`}
                      onClick={() =>
                        onApplyFilters({
                          ...filters,
                          discoveryCategories: (filters.discoveryCategories || []).filter((x) => x !== key),
                        })
                      }
                      className="text-slate-400 hover:text-slate-800 ml-0.5"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              {filters.categoryIds.map((cid) => {
                const rawName = categories.find((c) => c.id === cid)?.name;
                if (!rawName) return null;
                const name = getLocalizedCategoryName(rawName, lang);
                return (
                  <span key={cid} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                    <span className="text-slate-300">·</span>
                    {name}
                    <button
                      type="button"
                      aria-label={`Remove ${name} filter`}
                      onClick={() =>
                        onApplyFilters({
                          ...filters,
                          categoryIds: filters.categoryIds.filter((x) => x !== cid),
                        })
                      }
                      className="text-slate-400 hover:text-slate-800 ml-0.5"
                    >
                      ×
                    </button>
                  </span>
                );
              })}
              {(filters.subcategories || []).map((sub) => (
                <span key={sub} className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                  <span className="text-slate-300">·</span>
                  {sub}
                  <button
                    type="button"
                    aria-label={`Remove ${sub} subcategory`}
                    onClick={() =>
                      onApplyFilters({
                        ...filters,
                        subcategories: (filters.subcategories || []).filter((x) => x !== sub),
                      })
                    }
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
              {(filters.brands || []).map((brand) => (
                <span key={brand} className="inline-flex items-center gap-1 text-[#2874F0] font-semibold">
                  <span className="text-slate-300">·</span>
                  {brand}
                  <button
                    type="button"
                    aria-label={`Remove ${brand} filter`}
                    onClick={() =>
                      onApplyFilters({
                        ...filters,
                        brands: (filters.brands || []).filter((x) => x !== brand),
                      })
                    }
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
              {typeof filters.minRating === 'number' && filters.minRating > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-semibold tabular-nums">
                  <span className="text-slate-300">·</span>
                  {filters.minRating}★ &amp; {lang === 'hi' ? 'अधिक' : 'above'}
                  <button
                    type="button"
                    aria-label="Remove rating filter"
                    onClick={() => onApplyFilters({ ...filters, minRating: 0 })}
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              )}
              {typeof filters.minDiscount === 'number' && filters.minDiscount > 0 && (
                <span className="inline-flex items-center gap-1 text-[#2E7D32] font-semibold tabular-nums">
                  <span className="text-slate-300">·</span>
                  {filters.minDiscount}%+ Off
                  <button
                    type="button"
                    aria-label="Remove discount filter"
                    onClick={() => onApplyFilters({ ...filters, minDiscount: 0 })}
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              )}
              {filters.inStockOnly && (
                <span className="inline-flex items-center gap-1 text-[#2E7D32] font-semibold">
                  <span className="text-slate-300">·</span>
                  {t(lang, 'inStockOnly')}
                  <button
                    type="button"
                    aria-label="Remove availability filter"
                    onClick={() => onApplyFilters({ ...filters, inStockOnly: false })}
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              )}
              {appliedPinClean.length === 6 && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold tabular-nums ${
                    appliedPinStatus?.serviceable ? 'text-[#2E7D32]' : 'text-rose-600'
                  }`}
                >
                  <span className="text-slate-300">·</span>
                  PIN {appliedPinClean}
                  {appliedPinStatus?.serviceable ? ' (Deliverable)' : ' (Unserviceable)'}
                  <button
                    type="button"
                    aria-label="Remove PIN filter"
                    onClick={() => onApplyFilters({ ...filters, deliveryPincode: '' })}
                    className="text-slate-400 hover:text-slate-800 ml-0.5"
                  >
                    ×
                  </button>
                </span>
              )}
              {maxPrice > 0 && (
                <span className="inline-flex items-center gap-1 text-slate-800 font-semibold">
                  <span className="text-slate-300">·</span>
                  {lang === 'hi'
                    ? `₹${maxPrice.toLocaleString('en-IN')} से कम`
                    : `Under ₹${maxPrice.toLocaleString('en-IN')}`}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onResetAll}
              className="text-[11px] font-bold text-[#2874F0] hover:underline shrink-0 whitespace-nowrap"
            >
              {t(lang, 'clearAll')}
            </button>
          </div>
        )}
      </div>

      {/* 1. Sort Bottom Sheet */}
      {sortSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50"
          onClick={() => setSortSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sort products"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-xl sm:rounded-xl shadow-2xl border-t sm:border border-slate-200 overflow-hidden"
          >
            <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {t(lang, 'sortBy')}
              </h2>
              <button
                type="button"
                onClick={() => setSortSheetOpen(false)}
                aria-label="Close sort options"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>

            <div className="divide-y divide-slate-100 py-1 max-h-[70vh] overflow-y-auto">
              {SORT_OPTIONS.map((opt) => {
                const selected = sortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onSortChange(opt.id);
                      setSortSheetOpen(false);
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-slate-50 transition"
                  >
                    <div className="min-w-0 pr-3">
                      <span
                        className={`block text-sm ${
                          selected ? 'font-bold text-[#2874F0]' : 'font-medium text-slate-800'
                        }`}
                      >
                        {getSortLabel(opt.id)}
                      </span>
                      {opt.hint && (
                        <span className="block text-[11px] text-slate-400 mt-0.5">{opt.hint}</span>
                      )}
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition ${
                        selected ? 'border-[#2874F0]' : 'border-slate-300'
                      }`}
                    >
                      {selected && <span className="w-2.5 h-2.5 rounded-full bg-[#2874F0]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 2. Split-Pane Filter Bottom Sheet */}
      {filterSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55"
          onClick={() => setFilterSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filter products"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl h-[86vh] sm:h-[600px] bg-white rounded-t-xl sm:rounded-xl shadow-2xl border-t sm:border border-slate-200 flex flex-col overflow-hidden"
          >
            {/* Filter Header */}
            <div className="px-4 h-13 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  aria-label="Close filters"
                  className="w-8 h-8 -ml-1 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100"
                >
                  <i className="fa-solid fa-arrow-left text-sm"></i>
                </button>
                <h2 className="text-base font-extrabold text-slate-900">{t(lang, 'filters')}</h2>
              </div>
              <button
                type="button"
                onClick={handleClearDraft}
                className="text-xs font-bold text-[#2874F0] hover:underline px-2 py-1"
              >
                {t(lang, 'clearFilters')}
              </button>
            </div>

            {/* Split-Pane Body: Left Tabs + Right Controls */}
            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Left Vertical Tab Rail */}
              <div className="w-[36%] sm:w-[196px] shrink-0 bg-[#F1F3F6] border-r border-slate-200 overflow-y-auto">
                {(
                  [
                    {
                      id: 'price' as const,
                      label: t(lang, 'priceRange'),
                      count: draftFilters.priceRanges.length + (hasDraftSliderRange ? 1 : 0),
                    },
                    ...(!hideCategoryFilter
                      ? [
                          {
                            id: 'category' as const,
                            label: lang === 'hi' ? 'कैटेगरी' : 'Category & Sub',
                            count:
                              draftFilters.categoryIds.length +
                              (draftFilters.discoveryCategories?.length || 0) +
                              (draftFilters.subcategories?.length || 0),
                          },
                        ]
                      : []),
                    {
                      id: 'brand' as const,
                      label: lang === 'hi' ? 'ब्रांड' : 'Brand',
                      count: draftFilters.brands?.length || 0,
                    },
                    {
                      id: 'rating' as const,
                      label: t(lang, 'customerRating'),
                      count: draftFilters.minRating && draftFilters.minRating > 0 ? 1 : 0,
                    },
                    {
                      id: 'discount' as const,
                      label: lang === 'hi' ? 'छूट (%)' : 'Discount',
                      count: draftFilters.minDiscount && draftFilters.minDiscount > 0 ? 1 : 0,
                    },
                    {
                      id: 'availability' as const,
                      label: t(lang, 'availability'),
                      count: draftFilters.inStockOnly ? 1 : 0,
                    },
                    {
                      id: 'pincode' as const,
                      label: lang === 'hi' ? 'डिलीवरी पिन' : 'Delivery PIN',
                      count: /^[1-9][0-9]{5}$/.test(draftPinClean) ? 1 : 0,
                    },
                  ]
                ).map((tab) => {
                  const isActive = activeFilterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveFilterTab(tab.id)}
                      className={`w-full px-3.5 py-3.5 text-left text-xs sm:text-sm flex items-center justify-between gap-2 border-b border-slate-200/70 transition ${
                        isActive
                          ? 'bg-white font-bold text-[#2874F0]'
                          : 'bg-[#F1F3F6] font-medium text-slate-700 hover:bg-slate-200/60'
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      {tab.count > 0 && (
                        <span className="text-[11px] font-extrabold text-[#2874F0] tabular-nums shrink-0">
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right Filter Controls Pane */}
              <div className="flex-1 bg-white overflow-y-auto p-4 space-y-2.5">
                {/* PRICE TAB */}
                {activeFilterTab === 'price' && (
                  <>
                    <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3 mb-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {lang === 'hi' ? 'न्यूनतम / अधिकतम कीमत' : 'Min & Max Price'}
                        </span>
                        {hasDraftSliderRange && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftFilters((prev) => ({ ...prev, minPrice: 0, maxPrice: 0 }))
                            }
                            className="text-[11px] font-bold text-[#2874F0] hover:underline"
                          >
                            {t(lang, 'reset')}
                          </button>
                        )}
                      </div>

                      {/* Numeric Min / Max Inputs */}
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            {lang === 'hi' ? 'न्यूनतम (₹)' : 'Min (₹)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={catalogMaxPrice}
                            value={draftFilters.minPrice || ''}
                            placeholder="0"
                            onChange={(e) => {
                              const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                              setDraftFilters((prev) => ({ ...prev, minPrice: Number.isFinite(val) ? val : 0 }));
                            }}
                            className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#2874F0]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                            {lang === 'hi' ? 'अधिकतम (₹)' : 'Max (₹)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={catalogMaxPrice}
                            value={draftFilters.maxPrice && draftFilters.maxPrice > 0 ? draftFilters.maxPrice : ''}
                            placeholder={String(catalogMaxPrice)}
                            onChange={(e) => {
                              const val = e.target.value === '' ? 0 : Math.max(0, Number(e.target.value));
                              setDraftFilters((prev) => ({ ...prev, maxPrice: Number.isFinite(val) ? val : 0 }));
                            }}
                            className="w-full h-9 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-[#2874F0]"
                          />
                        </div>
                      </div>

                      {/* Range Sliders */}
                      <div className="space-y-2 pt-1">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                            <span>{lang === 'hi' ? 'न्यूनतम स्लाइडर' : 'Min Slider'}</span>
                            <span className="font-mono tabular-nums">
                              ₹{draftMinPriceVal.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(sliderStep, draftMaxPriceVal - sliderStep)}
                            step={sliderStep}
                            value={Math.min(draftMinPriceVal, Math.max(0, draftMaxPriceVal - sliderStep))}
                            aria-label="Minimum price"
                            onChange={(e) => {
                              const nextMin = Number(e.target.value);
                              setDraftFilters((prev) => ({
                                ...prev,
                                minPrice: nextMin,
                              }));
                            }}
                            className="w-full h-1.5 bg-slate-200 rounded-lg accent-[#2874F0] cursor-pointer"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                            <span>{lang === 'hi' ? 'अधिकतम स्लाइडर' : 'Max Slider'}</span>
                            <span className="font-mono tabular-nums">
                              ₹{draftMaxPriceVal.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={Math.min(catalogMaxPrice, draftMinPriceVal + sliderStep)}
                            max={catalogMaxPrice}
                            step={sliderStep}
                            value={draftMaxPriceVal}
                            aria-label="Maximum price"
                            onChange={(e) => {
                              const nextMax = Number(e.target.value);
                              setDraftFilters((prev) => ({
                                ...prev,
                                maxPrice: nextMax >= catalogMaxPrice ? 0 : nextMax,
                              }));
                            }}
                            className="w-full h-1.5 bg-slate-200 rounded-lg accent-[#2874F0] cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-1 pb-1">
                      {t(lang, 'selectPriceRange')}
                    </p>
                    {PRICE_RANGE_OPTIONS.map((opt) => {
                      const checked = draftFilters.priceRanges.includes(opt.id);
                      return (
                        <label
                          key={opt.id}
                          className="flex items-center gap-3 py-2 cursor-pointer hover:bg-slate-50 px-2 rounded-lg transition"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleDraftPriceRange(opt.id)}
                            className="w-4 h-4 rounded accent-[#2874F0] cursor-pointer"
                          />
                          <span className={`text-sm ${checked ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
                            {getPriceBucketLabel(opt.id)}
                          </span>
                        </label>
                      );
                    })}
                  </>
                )}

                {/* CATEGORY & SUBCATEGORY TAB */}
                {activeFilterTab === 'category' && (
                  <div className="space-y-4">
                    {/* Marketplace Categories & Subcategories */}
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2">
                        {lang === 'hi' ? 'स्मार्ट बास्केट कैटेगरी और सबकैटेगरी' : 'Shop Categories & Subcategories'}
                      </p>
                      <div className="space-y-1.5">
                        {DISCOVERY_CATEGORY_GROUPS.map((grp) => {
                          const checked = (draftFilters.discoveryCategories || []).includes(grp.key);
                          return (
                            <div key={grp.key} className="rounded-lg border border-slate-100 bg-slate-50/40">
                              <label className="flex items-center gap-3 py-2.5 px-2.5 cursor-pointer hover:bg-slate-50 rounded-lg transition">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDraftDiscoveryCategory(grp.key)}
                                  className="w-4 h-4 rounded accent-[#2874F0] cursor-pointer"
                                />
                                <i className={`fa-solid ${grp.icon} text-xs text-[#2874F0] w-4 text-center`}></i>
                                <span
                                  className={`text-sm flex-1 ${
                                    checked ? 'font-bold text-slate-900' : 'text-slate-700'
                                  }`}
                                >
                                  {getLocalizedCategoryName(grp.label, lang)}
                                </span>
                              </label>
                              {checked && grp.subcategories.length > 0 && (
                                <div className="px-3 pb-2.5 pt-0.5 flex flex-wrap gap-1.5">
                                  {grp.subcategories.map((sub) => {
                                    const subSelected = (draftFilters.subcategories || []).includes(sub);
                                    return (
                                      <button
                                        key={sub}
                                        type="button"
                                        onClick={() => toggleDraftSubcategory(sub)}
                                        className={`px-2 py-1 rounded text-[11px] font-semibold border transition ${
                                          subSelected
                                            ? 'bg-[#2874F0] text-white border-[#2874F0]'
                                            : 'bg-white text-slate-600 border-slate-200 hover:border-[#2874F0]'
                                        }`}
                                      >
                                        {sub}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Store Admin Firestore Categories (including custom Admin categories & Admin subcategories) */}
                    {parentAdminCategories.length > 0 && (
                      <div className="pt-2 border-t border-slate-200">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2">
                          {lang === 'hi' ? 'स्टोर / एडमिन कैटेगरी' : 'Store & Admin Categories'}
                        </p>
                        <div className="space-y-1">
                          {parentAdminCategories.map((cat) => {
                            const checked = draftFilters.categoryIds.includes(cat.id);
                            const childSubs = subcategoriesByParentId.get(cat.id) || [];
                            return (
                              <div key={cat.id}>
                                <label className="flex items-center gap-3 py-2 cursor-pointer hover:bg-slate-50 px-2 rounded-lg transition">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleDraftCategory(cat.id)}
                                    className="w-4 h-4 rounded accent-[#2874F0] cursor-pointer"
                                  />
                                  <span
                                    className={`text-sm ${
                                      checked ? 'font-bold text-slate-900' : 'text-slate-700'
                                    }`}
                                  >
                                    {getLocalizedCategoryName(cat.name, lang)}
                                  </span>
                                </label>
                                {childSubs.length > 0 && (
                                  <div className="pl-7 space-y-0.5 pb-1">
                                    {childSubs.map((subCat) => {
                                      const subChecked = draftFilters.categoryIds.includes(subCat.id);
                                      return (
                                        <label
                                          key={subCat.id}
                                          className="flex items-center gap-2.5 py-1.5 cursor-pointer hover:bg-slate-50 px-2 rounded-md transition"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={subChecked}
                                            onChange={() => toggleDraftCategory(subCat.id)}
                                            className="w-3.5 h-3.5 rounded accent-[#2874F0] cursor-pointer"
                                          />
                                          <span
                                            className={`text-xs ${
                                              subChecked ? 'font-bold text-[#2874F0]' : 'text-slate-600'
                                            }`}
                                          >
                                            {getLocalizedCategoryName(subCat.name, lang)}
                                          </span>
                                        </label>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* BRAND TAB */}
                {activeFilterTab === 'brand' && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'hi' ? 'ब्रांड / सेलर चुनें' : 'Select Brand / Seller'}
                    </p>
                    {availableBrands.length > 5 && (
                      <div className="relative">
                        <i className="fa-solid fa-magnifying-glass text-xs text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"></i>
                        <input
                          type="text"
                          value={brandSearch}
                          onChange={(e) => setBrandSearch(e.target.value)}
                          placeholder={lang === 'hi' ? 'ब्रांड खोजें...' : 'Search brands...'}
                          className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2874F0]"
                        />
                      </div>
                    )}
                    {filteredBrandOptions.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6 text-center">
                        {lang === 'hi'
                          ? 'इस कैटलॉग में कोई मिलान ब्रांड नहीं मिला।'
                          : 'No matching brands found in current catalog.'}
                      </p>
                    ) : (
                      <div className="space-y-1">
                        {filteredBrandOptions.map((item) => {
                          const checked = (draftFilters.brands || []).some(
                            (b) => b.toLowerCase() === item.brand.toLowerCase()
                          );
                          return (
                            <label
                              key={item.brand}
                              className="flex items-center justify-between gap-3 py-2.5 px-2 rounded-lg cursor-pointer hover:bg-slate-50 transition"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleDraftBrand(item.brand)}
                                  className="w-4 h-4 rounded accent-[#2874F0] cursor-pointer shrink-0"
                                />
                                <span
                                  className={`text-sm truncate ${
                                    checked ? 'font-bold text-slate-900' : 'text-slate-700'
                                  }`}
                                >
                                  {item.brand}
                                </span>
                              </div>
                              <span className="text-xs text-slate-400 font-mono tabular-nums shrink-0">
                                ({item.count})
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* RATING TAB */}
                {activeFilterTab === 'rating' && (
                  <>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2">
                      {t(lang, 'customerRating')}
                    </p>
                    {(
                      [
                        { value: 4, label: t(lang, 'fourStarsAndAbove'), stars: 4 },
                        { value: 3, label: t(lang, 'threeStarsAndAbove'), stars: 3 },
                        { value: 0, label: t(lang, 'allRatings'), stars: 0 },
                      ] as const
                    ).map((opt) => {
                      const selected = (draftFilters.minRating || 0) === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraftFilters((prev) => ({ ...prev, minRating: opt.value }))
                          }
                          className={`w-full flex items-center justify-between gap-3 py-3 px-2.5 rounded-lg border transition text-left ${
                            selected
                              ? 'border-[#2874F0] bg-blue-50/50'
                              : 'border-transparent hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                selected ? 'border-[#2874F0]' : 'border-slate-300'
                              }`}
                            >
                              {selected && <span className="w-2 h-2 rounded-full bg-[#2874F0]" />}
                            </span>
                            <span
                              className={`text-sm ${
                                selected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                              }`}
                            >
                              {opt.label}
                            </span>
                          </div>
                          {opt.stars > 0 && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm bg-[#388E3C] text-white text-[10px] font-bold tabular-nums">
                              {opt.stars}
                              <i className="fa-solid fa-star text-[8px]"></i>
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </>
                )}

                {/* MINIMUM DISCOUNT TAB */}
                {activeFilterTab === 'discount' && (
                  <>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2">
                      {lang === 'hi' ? 'न्यूनतम छूट चुनें' : 'Minimum Discount'}
                    </p>
                    {DISCOUNT_FILTER_OPTIONS.map((opt) => {
                      const selected = (draftFilters.minDiscount || 0) === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraftFilters((prev) => ({ ...prev, minDiscount: opt.value }))
                          }
                          className={`w-full flex items-center justify-between gap-3 py-3 px-2.5 rounded-lg border transition text-left ${
                            selected
                              ? 'border-[#2874F0] bg-blue-50/50'
                              : 'border-transparent hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                selected ? 'border-[#2874F0]' : 'border-slate-300'
                              }`}
                            >
                              {selected && <span className="w-2 h-2 rounded-full bg-[#2874F0]" />}
                            </span>
                            <span
                              className={`text-sm ${
                                selected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                              }`}
                            >
                              {lang === 'hi' ? opt.hiLabel : opt.label}
                            </span>
                          </div>
                          {opt.value > 0 && (
                            <span className="text-xs font-bold text-[#2E7D32] tabular-nums">
                              {opt.value}%+
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </>
                )}

                {/* AVAILABILITY TAB */}
                {activeFilterTab === 'availability' && (
                  <>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2">
                      {t(lang, 'stockAvailability')}
                    </p>
                    <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50/50">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">
                          {t(lang, 'inStockOnly')}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {t(lang, 'excludeOutOfStock')}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draftFilters.inStockOnly}
                        aria-label={t(lang, 'inStockOnly')}
                        onClick={() =>
                          setDraftFilters((prev) => ({
                            ...prev,
                            inStockOnly: !prev.inStockOnly,
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                          draftFilters.inStockOnly ? 'bg-[#2874F0]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            draftFilters.inStockOnly ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </>
                )}

                {/* DELIVERY PIN CODE SERVICEABILITY TAB */}
                {activeFilterTab === 'pincode' && (
                  <div className="space-y-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {lang === 'hi' ? 'डिलीवरी पिनकोड सेवा जांच' : 'Delivery PIN Code Serviceability'}
                    </p>
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={draftFilters.deliveryPincode || ''}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
                            setDraftFilters((prev) => ({ ...prev, deliveryPincode: digits }));
                          }}
                          placeholder="e.g. 110039"
                          className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-[#2874F0]"
                        />
                        {draftPinClean && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftFilters((prev) => ({ ...prev, deliveryPincode: '' }))
                            }
                            className="h-10 px-3 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                          >
                            {lang === 'hi' ? 'हटाएं' : 'Clear'}
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftFilters((prev) => ({ ...prev, deliveryPincode: '110039' }))
                          }
                          className="px-2.5 py-1.5 rounded-md bg-blue-50 text-[#2874F0] text-xs font-bold hover:bg-blue-100 transition"
                        >
                          Use 110039 (Bawana, Delhi)
                        </button>
                        {quickPinCode !== '110039' && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraftFilters((prev) => ({ ...prev, deliveryPincode: quickPinCode }))
                            }
                            className="px-2.5 py-1.5 rounded-md bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                          >
                            Use {quickPinCode}
                          </button>
                        )}
                      </div>
                    </div>

                    {draftPinStatus && (
                      <div
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          draftPinStatus.serviceable
                            ? 'bg-emerald-50 border-emerald-200 text-[#1B5E20]'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        <p className="font-bold flex items-center gap-1.5">
                          <i
                            className={`fa-solid ${
                              draftPinStatus.serviceable ? 'fa-circle-check' : 'fa-circle-exclamation'
                            }`}
                          ></i>
                          <span>
                            {draftPinStatus.serviceable
                              ? `Deliverable to ${draftPinStatus.pincode}`
                              : `Not serviceable at ${draftPinStatus.pincode}`}
                          </span>
                        </p>
                        {draftPinStatus.serviceable ? (
                          <p className="text-[11px] opacity-90">
                            {draftPinStatus.zoneLabel} · {draftPinStatus.estimatedDelivery}
                          </p>
                        ) : (
                          <p className="text-[11px] leading-relaxed opacity-90">
                            {draftPinStatus.warning}
                          </p>
                        )}
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {lang === 'hi'
                        ? 'अपना 6-अंकीय पिनकोड दर्ज करें (जैसे बवाना, दिल्ली के लिए 110039) ताकि केवल डिलीवर होने योग्य उत्पाद दिखाई दें।'
                        : 'Enter a 6-digit Indian PIN code (e.g. 110039 for Bawana, Delhi) to verify delivery serviceability and filter deliverable items.'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Filter Sheet Sticky Footer with Product Count & Apply Button */}
            <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
              <div>
                <p className="text-sm font-extrabold text-slate-900 tabular-nums">
                  {draftMatchCount.toLocaleString('en-IN')}
                </p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'hi'
                    ? 'प्रोडक्ट्स मिले'
                    : `product${draftMatchCount === 1 ? '' : 's'} found`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleApplyDraft}
                className="px-8 h-10 rounded-md bg-[#FB641B] hover:bg-[#e55812] text-white text-sm font-bold transition shadow-xs whitespace-nowrap"
              >
                {t(lang, 'apply')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
