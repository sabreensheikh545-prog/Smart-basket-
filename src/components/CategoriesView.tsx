import React, { useEffect, useMemo, useState } from 'react';
import {
  CatalogFilterState,
  CatalogSortOption,
  Category,
  EMPTY_CATALOG_FILTERS,
  Product,
  formatINR,
  getDiscountPercent,
  getEffectiveMrp,
  isProductStorefrontVisible,
} from '../types';
import {
  ProductReviewStatSummary,
  ShopSortFilterBar,
  applyCatalogFiltersAndSort,
  countActiveCatalogFilters,
} from './ShopSortFilterBar';
import { SmartSearchBar } from './SmartSearchBar';
import { AppLanguage, getLocalizedCategoryName, t } from '../utils/i18n';
import { DISCOVERY_CATEGORY_GROUPS } from '../utils/productSearch';

interface Props {
  categories: Category[];
  products: Product[];
  productsLoaded?: boolean;
  reviewStats?: Map<number, ProductReviewStatSummary>;
  orderCounts?: Map<number, number>;
  wishlistIds?: number[];
  freeDeliveryThreshold?: number;
  cartCount: number;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onToggleWishlist?: (productId: number) => void;
  onOpenCart: () => void;
  onOpenProduct: (product: Product) => void;
  onBackHome: () => void;
  onOpenAdmin?: () => void;
  onOpenSeller?: () => void;
  onBrowseShop: (options: {
    catId?: number;
    query?: string;
    maxPrice?: number;
    sortBy?: CatalogSortOption;
  }) => void;
  showModal: (opts: { title: string; message: string; type?: 'info' | 'success' | 'error' }) => void;
  defaultDeliveryPincode?: string;
  extraServiceablePincodes?: string[];
  blockedPincodes?: string[];
  userScope?: string;
  recentSearches?: string[];
  onAddRecentSearch?: (term: string) => void;
  onRemoveRecentSearch?: (term: string) => void;
  onClearRecentSearches?: () => void;
  lang?: AppLanguage;
}

interface SidebarCategoryItem {
  key: string;
  label: string;
  icon: string;
  catId?: number;
  discoveryKey?: string;
}

const CATEGORIES_PAGE_SIZE = 12;

const STRICT_CATEGORY_ALIASES: Record<string, string[]> = {
  grocery: ['grocery', 'groceries'],
  electronics: ['electronic', 'electronics'],
  mobile_accessories: ['mobile accessories', 'mobile accessory', 'mobiles', 'mobile'],
  fashion: [
    'fashion',
    'clothing',
    'apparel',
    'bags & accessories',
    'backpacks',
    'backpack',
    'bags',
    'watches',
    'watch',
  ],
  shoes: ['shoes', 'shoe', 'footwear'],
  beauty_personal_care: ['beauty & personal care', 'beauty', 'personal care'],
  home_kitchen: ['home & kitchen', 'home', 'kitchen'],
  toys_games: ['toys & games', 'toys', 'games'],
  books_stationery: ['books & stationery', 'books', 'stationery'],
  sports_fitness: ['sports & fitness', 'sports', 'fitness'],
};

const CANONICAL_SIDEBAR_CATEGORIES: SidebarCategoryItem[] = [
  { key: 'all', label: 'All', icon: 'fa-border-all' },
  ...DISCOVERY_CATEGORY_GROUPS.map((grp) => ({
    key: grp.key,
    label: grp.label,
    icon: grp.icon,
    discoveryKey: grp.key,
  })),
];

export const CategoriesView: React.FC<Props> = ({
  categories,
  products,
  productsLoaded = true,
  reviewStats,
  orderCounts,
  wishlistIds = [],
  freeDeliveryThreshold = 499,
  cartCount,
  searchQuery,
  onSearchChange,
  onToggleWishlist,
  onOpenCart,
  onOpenProduct,
  onBackHome,
  onOpenAdmin,
  onOpenSeller,
  defaultDeliveryPincode = '110039',
  extraServiceablePincodes = [],
  blockedPincodes = [],
  userScope = '',
  recentSearches,
  onAddRecentSearch,
  onRemoveRecentSearch,
  onClearRecentSearches,
  lang = 'en',
}) => {
  const [selectedKey, setSelectedKey] = useState<string>('all');
  const [sortBy, setSortBy] = useState<CatalogSortOption>('relevance');
  const [filters, setFilters] = useState<CatalogFilterState>(EMPTY_CATALOG_FILTERS);
  const [localSearchOpen, setLocalSearchOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState<number>(CATEGORIES_PAGE_SIZE);

  // Defense-in-depth: hide pending/rejected products, keep approved & legacy products visible
  const storefrontProducts = useMemo(
    () => products.filter((p) => isProductStorefrontVisible(p)),
    [products]
  );

  // Build left vertical sidebar: All + 10 Marketplace Categories + any extra Admin Firestore categories
  const sidebarItems = useMemo<SidebarCategoryItem[]>(() => {
    const matchedFirestoreIds = new Set<number>();

    const canonicalResolved = CANONICAL_SIDEBAR_CATEGORIES.map((item) => {
      if (!item.discoveryKey) return item;
      const group = DISCOVERY_CATEGORY_GROUPS.find((g) => g.key === item.discoveryKey);
      if (!group) return item;
      const labelLower = group.label.toLowerCase();
      const found =
        categories.find((c) => c.name.trim().toLowerCase() === labelLower) ||
        categories.find((c) => {
          const lower = c.name.trim().toLowerCase();
          return group.keywords.slice(0, 4).some((kw) => lower === kw);
        }) ||
        categories.find((c) => {
          const lower = c.name.toLowerCase();
          return group.keywords.slice(0, 4).some((kw) => lower.includes(kw));
        });
      if (found) {
        matchedFirestoreIds.add(found.id);
        return { ...item, catId: found.id };
      }
      return item;
    });

    const extraAdminCategories: SidebarCategoryItem[] = categories
      .filter((c) => !matchedFirestoreIds.has(c.id) && !c.parentCategoryId)
      .map((c) => ({
        key: `cat-${c.id}`,
        label: c.name,
        icon: 'fa-tag',
        catId: c.id,
      }));

    return [...canonicalResolved, ...extraAdminCategories];
  }, [categories]);

  const activeSidebarItem = useMemo(
    () => sidebarItems.find((item) => item.key === selectedKey) || sidebarItems[0],
    [sidebarItems, selectedKey]
  );

  const matchesSidebarItem = (prod: Product, item: SidebarCategoryItem): boolean => {
    if (item.key === 'all') return true;
    const rawCategory = prod.category;
    const explicitCategory = typeof rawCategory === 'string' ? rawCategory.trim().toLowerCase() : '';
    const prodCat = categories.find((c) => c.id === prod.cat_id);
    const prodCatParent =
      prodCat?.parentCategoryId != null
        ? categories.find((c) => c.id === prodCat.parentCategoryId)
        : undefined;
    const itemLabelLower = item.label.trim().toLowerCase();
    const itemCatName = item.catId
      ? (categories.find((c) => c.id === item.catId)?.name || item.label).trim().toLowerCase()
      : '';
    const strictAliases = item.discoveryKey ? STRICT_CATEGORY_ALIASES[item.discoveryKey] || [] : [];

    // When product.category is explicitly set on the product, match strictly against product.category
    if (explicitCategory) {
      if (explicitCategory === itemLabelLower || (itemCatName && explicitCategory === itemCatName)) {
        return true;
      }
      if (strictAliases.includes(explicitCategory)) {
        return true;
      }
      return false;
    }

    // Otherwise match strictly against the product's assigned category / parent category record
    if (item.catId) {
      return prod.cat_id === item.catId || prodCat?.parentCategoryId === item.catId;
    }

    const assignedNames = [prodCat?.name, prodCatParent?.name]
      .filter((v): v is string => Boolean(v && v.trim()))
      .map((v) => v.trim().toLowerCase());

    if (strictAliases.length > 0 && assignedNames.some((n) => strictAliases.includes(n))) {
      return true;
    }

    return false;
  };

  // Products belonging to the currently selected left-sidebar category
  const categoryScopedProducts = useMemo(() => {
    if (activeSidebarItem.key === 'all') {
      return storefrontProducts;
    }
    return storefrontProducts.filter((prod) => matchesSidebarItem(prod, activeSidebarItem));
  }, [storefrontProducts, categories, activeSidebarItem]);

  // Apply sticky Sort + Filter + optional inline search over the category's real Firestore products
  const displayedProducts = useMemo(
    () =>
      applyCatalogFiltersAndSort({
        products: categoryScopedProducts,
        categories,
        searchQuery,
        filters:
          activeSidebarItem.key === 'all'
            ? filters
            : { ...filters, categoryIds: [], discoveryCategories: [] },
        sortBy,
        reviewStats,
        orderCounts,
        extraServiceablePincodes,
        blockedPincodes,
      }),
    [
      categoryScopedProducts,
      categories,
      searchQuery,
      filters,
      activeSidebarItem.key,
      sortBy,
      reviewStats,
      orderCounts,
      extraServiceablePincodes,
      blockedPincodes,
    ]
  );

  useEffect(() => {
    setVisibleCount(CATEGORIES_PAGE_SIZE);
  }, [selectedKey, sortBy, filters, searchQuery]);

  const paginatedProducts = useMemo(
    () => displayedProducts.slice(0, visibleCount),
    [displayedProducts, visibleCount]
  );

  // Live product counts per sidebar category
  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    sidebarItems.forEach((item) => {
      if (item.key === 'all') {
        map.set(item.key, storefrontProducts.length);
        return;
      }
      const count = storefrontProducts.filter((prod) => matchesSidebarItem(prod, item)).length;
      map.set(item.key, count);
    });
    return map;
  }, [sidebarItems, storefrontProducts, categories]);

  const handleSelectSidebarCategory = (key: string) => {
    setSelectedKey(key);
    setFilters((prev) => ({ ...prev, categoryIds: [], discoveryCategories: [] }));
  };

  const handleResetAllFilters = () => {
    setFilters(EMPTY_CATALOG_FILTERS);
    setSortBy('relevance');
    onSearchChange('');
  };

  const hasActiveFilterOrSearch =
    countActiveCatalogFilters(filters) > 0 ||
    sortBy !== 'relevance' ||
    searchQuery.trim().length > 0;

  return (
    <div className="h-[calc(100dvh-57px-var(--sb-safe-bottom))] md:h-dvh bg-white flex flex-col overflow-hidden">
      {/* Pinned Top Header with Safe Status-Bar Top Padding */}
      <div className="shrink-0 z-50 bg-[#2874F0] text-white border-b border-blue-600/40 shadow-xs pt-[max(calc(var(--sb-safe-top)+0.25rem),0.75rem)] md:pt-safe">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-13 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              aria-label="Back to Home"
              className="w-9 h-9 -ml-1 rounded-lg flex items-center justify-center text-white hover:bg-white/15 active:scale-95 transition shrink-0"
            >
              <i className="fa-solid fa-arrow-left text-base"></i>
            </button>
            <h1 className="text-base sm:text-lg font-extrabold tracking-tight truncate">
              {t(lang, 'allCategories')}
            </h1>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setLocalSearchOpen((prev) => !prev)}
              aria-label="Search within categories"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition"
            >
              <i className={`fa-solid ${localSearchOpen ? 'fa-xmark' : 'fa-magnifying-glass'} text-sm`}></i>
            </button>
            <button
              type="button"
              onClick={onOpenCart}
              aria-label="Open Cart"
              className="relative w-9 h-9 rounded-lg flex items-center justify-center text-white hover:bg-white/15 transition"
            >
              <i className="fa-solid fa-cart-shopping text-sm"></i>
              {cartCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FFE500] text-slate-950 text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Optional Inline Smart Search Bar with Voice Mic & Autocomplete */}
        {localSearchOpen && (
          <div className="max-w-7xl mx-auto px-3 sm:px-4 pb-2.5">
            <SmartSearchBar
              value={searchQuery}
              variant="mobile"
              lang={lang}
              products={storefrontProducts}
              categories={categories}
              userScope={userScope}
              recentSearches={recentSearches}
              onAddRecentSearch={onAddRecentSearch}
              onRemoveRecentSearch={onRemoveRecentSearch}
              onClearRecentSearches={onClearRecentSearches}
              onChange={(val) => onSearchChange(val)}
              onSubmitSearch={(term) => onSearchChange(term)}
              onSelectProduct={onOpenProduct}
              onSelectCategory={(cat) => {
                const matched = sidebarItems.find((s) => s.catId === cat.id);
                if (matched) {
                  handleSelectSidebarCategory(matched.key);
                } else {
                  setSelectedKey('all');
                }
                onSearchChange('');
                setLocalSearchOpen(false);
              }}
            />
          </div>
        )}
      </div>

      {/* Split-Pane Body: Left Vertical Category Sidebar | Right Filtered Products Pane */}
      <div className="flex-1 min-h-0 flex max-w-7xl w-full mx-auto bg-white overflow-hidden">
        {/* Left Vertical Sidebar */}
        <aside
          aria-label="Product Categories"
          className="w-[84px] sm:w-[116px] md:w-[152px] shrink-0 h-full bg-[#F1F3F6] border-r border-slate-200 overflow-y-auto no-scrollbar pt-3 pb-6"
        >
          <div className="divide-y divide-slate-200/70">
            {sidebarItems.map((item) => {
              const isActive = activeSidebarItem.key === item.key;
              const count = categoryCountMap.get(item.key) || 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSelectSidebarCategory(item.key)}
                  className={`relative w-full px-2 py-3.5 flex flex-col items-center justify-center gap-1.5 text-center transition ${
                    isActive
                      ? 'bg-white text-[#2874F0]'
                      : 'bg-[#F1F3F6] text-slate-700 hover:bg-slate-200/60'
                  }`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-[#2874F0]"
                    />
                  )}
                  <span
                    className={`w-10 h-10 rounded-full flex items-center justify-center transition ${
                      isActive
                        ? 'bg-[#2874F0]/10 text-[#2874F0]'
                        : 'bg-white text-slate-600 border border-slate-200/80'
                    }`}
                  >
                    <i className={`fa-solid ${item.icon} text-sm`}></i>
                  </span>
                  <span
                    className={`text-[11px] sm:text-xs leading-tight line-clamp-2 ${
                      isActive ? 'font-extrabold text-[#2874F0]' : 'font-semibold text-slate-700'
                    }`}
                  >
                    {getLocalizedCategoryName(item.label, lang)}
                  </span>
                  <span className="text-[10px] font-medium text-slate-400 tabular-nums">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Products Pane */}
        <section className="flex-1 min-w-0 h-full overflow-y-auto flex flex-col bg-[#F1F3F6]/50">
          {/* Category Summary Header */}
          <div className="shrink-0 bg-white px-3 sm:px-4 pt-3.5 pb-3 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {activeSidebarItem.label === 'All'
                  ? t(lang, 'allProducts')
                  : getLocalizedCategoryName(activeSidebarItem.label, lang)}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 font-medium tabular-nums">
                {lang === 'hi'
                  ? `${displayedProducts.length} प्रोडक्ट्स उपलब्ध`
                  : `${displayedProducts.length} ${displayedProducts.length === 1 ? 'product' : 'products'} available`}
              </p>
            </div>

            {hasActiveFilterOrSearch && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="text-xs font-bold text-[#2874F0] hover:underline shrink-0 whitespace-nowrap"
              >
                {t(lang, 'reset')}
              </button>
            )}
          </div>

          {/* Sticky Sort | Filter Bar (Popularity, Price Low-to-High, Price High-to-Low, Top Rated, In-Stock Only) */}
          <ShopSortFilterBar
            sortBy={sortBy}
            onSortChange={setSortBy}
            filters={
              activeSidebarItem.key === 'all'
                ? filters
                : { ...filters, categoryIds: [], discoveryCategories: [] }
            }
            onApplyFilters={(next) => setFilters(next)}
            onResetAll={handleResetAllFilters}
            categories={categories}
            allProducts={categoryScopedProducts}
            reviewStats={reviewStats}
            orderCounts={orderCounts}
            searchQuery={searchQuery}
            stickyTopClass="top-0"
            hideCategoryFilter={activeSidebarItem.key !== 'all'}
            defaultDeliveryPincode={defaultDeliveryPincode}
            extraServiceablePincodes={extraServiceablePincodes}
            blockedPincodes={blockedPincodes}
            lang={lang}
          />

          {/* Right Pane Content */}
          <div className="p-2.5 sm:p-4 pb-6 flex-1">
            {!productsLoaded ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="bg-white rounded-lg border border-slate-200/80 p-2.5 space-y-2 animate-pulse"
                  >
                    <div className="aspect-square rounded-md bg-slate-200/70" />
                    <div className="h-3.5 bg-slate-200/80 rounded w-5/6" />
                    <div className="h-3.5 bg-slate-200/60 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : products.length === 0 ? (
              /* Zero Real Products Empty Store State */
              <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-12 text-center space-y-3 my-2">
                <div className="w-14 h-14 rounded-full bg-blue-50 text-[#2874F0] flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-store text-2xl"></i>
                </div>
                <div className="space-y-1 max-w-sm mx-auto">
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {t(lang, 'noProductsYet')}
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {t(lang, 'noProductsYetDesc')}
                  </p>
                </div>
                {(onOpenAdmin || onOpenSeller) && (
                  <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
                    {onOpenAdmin && (
                      <button
                        type="button"
                        onClick={onOpenAdmin}
                        className="px-4 h-9 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        {t(lang, 'openAdminPanel')}
                      </button>
                    )}
                    {onOpenSeller && (
                      <button
                        type="button"
                        onClick={onOpenSeller}
                        className="px-4 h-9 rounded-lg bg-[#FB641B] hover:bg-[#e55812] text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        {t(lang, 'sellOnSmartBasket')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : displayedProducts.length === 0 ? (
              /* Selected Category / Filter Has 0 Matching Products */
              <div className="bg-white rounded-xl border border-slate-200/80 px-4 py-10 text-center space-y-3 my-2">
                <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <i className="fa-solid fa-box-open text-xl"></i>
                </div>
                <div className="space-y-1 max-w-xs mx-auto">
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {lang === 'hi'
                      ? `${getLocalizedCategoryName(activeSidebarItem.label, lang)} में कोई प्रोडक्ट नहीं मिला`
                      : `No products found in ${getLocalizedCategoryName(activeSidebarItem.label, lang)}`}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {hasActiveFilterOrSearch
                      ? lang === 'hi'
                        ? 'कृपया अपना क्रम, फ़िल्टर या खोज शब्द बदलकर देखें।'
                        : 'Try adjusting your Sort, Filter, or search term.'
                      : lang === 'hi'
                      ? 'इस कैटेगरी में अभी कोई प्रोडक्ट उपलब्ध नहीं है।'
                      : 'No products have been listed in this category yet.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {hasActiveFilterOrSearch && (
                    <button
                      type="button"
                      onClick={handleResetAllFilters}
                      className="px-4 h-9 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs font-bold transition"
                    >
                      {t(lang, 'clearFilters')}
                    </button>
                  )}
                  {activeSidebarItem.key !== 'all' && (
                    <button
                      type="button"
                      onClick={() => handleSelectSidebarCategory('all')}
                      className="px-4 h-9 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-bold transition"
                    >
                      {t(lang, 'viewAllProducts')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              /* Authentic Clean 2-Column Flipkart Product Cards */
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                  {paginatedProducts.map((prod) => {
                  const mrp = getEffectiveMrp(prod.price, prod.mrp);
                  const discount = getDiscountPercent(prod.price, mrp);
                  const stats = reviewStats?.get(prod.id);
                  const realRatingCount = stats?.count || 0;
                  const realRatingAvg = stats?.avg || 0;
                  const isOutOfStock = prod.stock <= 0;
                  const isLowStock = prod.stock > 0 && prod.stock <= 5;
                  const isWishlisted = wishlistIds.includes(prod.id);
                  const isFreeDelivery =
                    freeDeliveryThreshold === 0 || prod.price >= freeDeliveryThreshold;

                  return (
                    <div
                      key={prod.docId || prod.id}
                      onClick={() => onOpenProduct(prod)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onOpenProduct(prod);
                        }
                      }}
                      className="group bg-white rounded-xl border border-slate-200/80 overflow-hidden flex flex-col hover:shadow-md transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2874F0]"
                    >
                      <div className="relative aspect-[4/5] bg-[#F8FAFC] overflow-hidden">
                        {prod.image ? (
                          <img
                            src={prod.image}
                            alt={prod.name}
                            referrerPolicy="no-referrer"
                            className={`w-full h-full object-cover group-hover:scale-105 transition duration-300 ${
                              isOutOfStock ? 'opacity-55 grayscale-[30%]' : ''
                            }`}
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-300">
                            <i className="fa-solid fa-image text-xl"></i>
                          </div>
                        )}
                        {isOutOfStock && (
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-extrabold uppercase tracking-wide shadow-xs">
                            {t(lang, 'outOfStock')}
                          </span>
                        )}
                        {onToggleWishlist && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleWishlist(prod.id);
                            }}
                            aria-label={isWishlisted ? 'Remove from Wishlist' : 'Save to Wishlist'}
                            className={`absolute top-1.5 right-1.5 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white/90 border border-slate-200/70 shadow-xs flex items-center justify-center transition active:scale-90 ${
                              isWishlisted ? 'text-[#E53935]' : 'text-slate-400 hover:text-[#E53935]'
                            }`}
                          >
                            <i
                              className={`${
                                isWishlisted ? 'fa-solid' : 'fa-regular'
                              } fa-heart text-[10px] sm:text-[11px]`}
                            ></i>
                          </button>
                        )}
                      </div>

                      <div className="px-2 py-2 sm:p-2.5 flex-1 flex flex-col">
                        <h3 className="text-left text-xs sm:text-[13px] font-medium text-slate-800 truncate leading-snug group-hover:text-[#2874F0] transition">
                          {prod.name}
                        </h3>

                        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                          <span className="text-[15px] sm:text-base font-extrabold text-slate-900 font-mono tabular-nums">
                            {formatINR(prod.price)}
                          </span>
                          {mrp > prod.price && (
                            <span className="text-[10px] sm:text-[11px] text-slate-400 line-through font-mono tabular-nums">
                              {formatINR(mrp)}
                            </span>
                          )}
                          {discount > 0 && (
                            <span className="text-[11px] font-bold text-[#038D63] tabular-nums">
                              {discount}% {t(lang, 'offLabel')}
                            </span>
                          )}
                        </div>

                        {realRatingCount > 0 && (
                          <div className="mt-1 flex items-center gap-1">
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[#038D63] text-white text-[10px] font-bold leading-none tabular-nums">
                              <span>{realRatingAvg.toFixed(1)}</span>
                              <i className="fa-solid fa-star text-[8px]"></i>
                            </span>
                            <span className="text-[10px] text-slate-400 tabular-nums">
                              ({realRatingCount.toLocaleString('en-IN')})
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                </div>

                {displayedProducts.length > CATEGORIES_PAGE_SIZE && (
                  <div className="pt-1 pb-2 flex flex-col items-center gap-2">
                    <p className="text-xs text-slate-500 font-medium tabular-nums">
                      {lang === 'hi'
                        ? `${paginatedProducts.length} / ${displayedProducts.length} प्रोडक्ट्स दिखाए जा रहे हैं`
                        : `Showing ${paginatedProducts.length} of ${displayedProducts.length} products`}
                    </p>
                    {visibleCount < displayedProducts.length && (
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + CATEGORIES_PAGE_SIZE)}
                        className="px-6 h-10 rounded-lg bg-[#2874F0] hover:bg-[#1e60d5] text-white text-xs sm:text-sm font-bold transition shadow-xs"
                      >
                        {lang === 'hi'
                          ? `और दिखाएं (+${Math.min(CATEGORIES_PAGE_SIZE, displayedProducts.length - visibleCount)})`
                          : `Load More (+${Math.min(CATEGORIES_PAGE_SIZE, displayedProducts.length - visibleCount)})`}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
