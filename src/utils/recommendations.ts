import {
  CartEntry,
  Order,
  Product,
  ProductReview,
  getDiscountPercent,
  getEffectiveMrp,
} from '../types';

export type ProductReviewStatsMap = Map<
  number,
  { avg: number; count: number; items: ProductReview[] }
>;

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'your',
  'this',
  'that',
  'into',
  'pack',
  'set',
  'combo',
  'best',
  'new',
  'free',
  'all',
  'size',
  'color',
  'colour',
  'made',
  'india',
  'quality',
  'premium',
  'original',
  'product',
  'item',
]);

function tokenizeText(text: string): Set<string> {
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
  return new Set(tokens);
}

function getCreatedTimeMs(prod: Product): number {
  const parsed = Date.parse(prod.created_at || '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface RecommendedProductsResult {
  products: Product[];
  isPersonalized: boolean;
}

/**
 * Ranks live Firestore catalog products for the Home page "Recommended For You" section.
 * Personalizes using the shopper's live wishlist, cart, order history, and recently viewed items,
 * and falls back gracefully to verified ratings, live discounts, stock availability, and freshness.
 */
export function getRecommendedForYouProducts(params: {
  candidates: Product[];
  allProducts: Product[];
  recentlyViewedIds: number[];
  wishlistIds: number[];
  cartEntries: CartEntry[];
  userOrders: Order[];
  reviewStats: ProductReviewStatsMap;
  limit?: number;
  avoidRepeatingRecentlyViewed?: boolean;
}): RecommendedProductsResult {
  const {
    candidates,
    allProducts,
    recentlyViewedIds,
    wishlistIds,
    cartEntries,
    userOrders,
    reviewStats,
    limit = 8,
    avoidRepeatingRecentlyViewed = true,
  } = params;

  if (candidates.length === 0) {
    return { products: [], isPersonalized: false };
  }

  const productById = new Map<number, Product>();
  allProducts.forEach((p) => productById.set(p.id, p));

  const categoryWeights = new Map<number, number>();
  const keywordWeights = new Map<string, number>();
  const interactedPrices: number[] = [];

  const inCartIds = new Set<number>();
  const viewedIdSet = new Set<number>(recentlyViewedIds);
  const viewedDocIdSet = new Set<string>(
    recentlyViewedIds
      .map((id) => productById.get(id)?.docId)
      .filter((docId): docId is string => Boolean(docId))
  );
  const wishlistIdSet = new Set<number>(wishlistIds);

  const addSignal = (prod: Product | undefined, catWeight: number, kwWeight: number) => {
    if (!prod) return;
    categoryWeights.set(prod.cat_id, (categoryWeights.get(prod.cat_id) || 0) + catWeight);
    if (prod.price > 0) {
      interactedPrices.push(prod.price);
    }
    tokenizeText(prod.name).forEach((tok) => {
      keywordWeights.set(tok, (keywordWeights.get(tok) || 0) + kwWeight);
    });
  };

  wishlistIds.forEach((id) => addSignal(productById.get(id), 5, 2.5));

  cartEntries.forEach((entry) => {
    inCartIds.add(entry.product.id);
    addSignal(productById.get(entry.product.id) || entry.product, 4.5, 2);
  });

  userOrders.slice(0, 10).forEach((ord) => {
    ord.items.forEach((item) => {
      const liveProd = productById.get(item.product_id);
      if (liveProd) {
        addSignal(liveProd, 4, 2);
      } else if (item.product_name) {
        tokenizeText(item.product_name).forEach((tok) => {
          keywordWeights.set(tok, (keywordWeights.get(tok) || 0) + 1.5);
        });
      }
    });
  });

  recentlyViewedIds.slice(0, 12).forEach((id, idx) => {
    const recencyDecay = Math.max(1.5, 3.5 - idx * 0.2);
    addSignal(productById.get(id), recencyDecay, 1.5);
  });

  const isPersonalized = categoryWeights.size > 0 || keywordWeights.size > 0;
  const avgAffinityPrice =
    interactedPrices.length > 0
      ? interactedPrices.reduce((sum, price) => sum + price, 0) / interactedPrices.length
      : 0;

  const newestTime = candidates.reduce((max, p) => Math.max(max, getCreatedTimeMs(p)), 0);
  const oldestTime = candidates.reduce(
    (min, p) => Math.min(min, getCreatedTimeMs(p)),
    newestTime
  );
  const timeSpan = Math.max(1, newestTime - oldestTime);

  const scored = candidates.map((prod) => {
    let score = prod.stock > 0 ? 18 : -25;

    const catAffinity = categoryWeights.get(prod.cat_id) || 0;
    score += Math.min(36, catAffinity * 4);

    if (keywordWeights.size > 0) {
      let kwScore = 0;
      tokenizeText(`${prod.name} ${prod.description}`).forEach((tok) => {
        const w = keywordWeights.get(tok);
        if (w) kwScore += w;
      });
      score += Math.min(20, kwScore * 1.8);
    }

    if (avgAffinityPrice > 0 && prod.price > 0) {
      const maxP = Math.max(avgAffinityPrice, prod.price, 1);
      const proximity = 1 - Math.abs(prod.price - avgAffinityPrice) / maxP;
      score += Math.max(0, proximity * 10);
    }

    if (isPersonalized) {
      // Encourage fresh discovery in preferred categories rather than just duplicating Recently Viewed or Cart
      if (catAffinity > 0 && !viewedIdSet.has(prod.id) && !inCartIds.has(prod.id)) {
        score += 9;
      }
      if (wishlistIdSet.has(prod.id) && !inCartIds.has(prod.id)) {
        score += 6;
      }
      if (inCartIds.has(prod.id)) {
        score -= 4;
      }
    }

    const stats = reviewStats.get(prod.id);
    if (stats && stats.count > 0) {
      score += stats.avg * 2.4 + Math.min(8, Math.log2(stats.count + 1) * 2.5);
    }

    const mrp = getEffectiveMrp(prod.price, prod.mrp);
    const discount = getDiscountPercent(prod.price, mrp);
    if (discount > 0) {
      score += Math.min(12, discount * 0.25);
    }

    const createdMs = getCreatedTimeMs(prod);
    if (newestTime > oldestTime) {
      score += ((createdMs - oldestTime) / timeSpan) * 3;
    }

    return { prod, score, createdMs };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs;
    return b.prod.id - a.prod.id;
  });

  const nonViewedScored =
    avoidRepeatingRecentlyViewed && viewedIdSet.size > 0
      ? scored.filter(
          (item) =>
            !viewedIdSet.has(item.prod.id) &&
            !(item.prod.docId && viewedDocIdSet.has(item.prod.docId))
        )
      : scored;
  const finalPool = nonViewedScored.length > 0 ? nonViewedScored : scored;

  return {
    products: finalPool.slice(0, limit).map((item) => item.prod),
    isPersonalized,
  };
}

export interface SimilarProductsResult {
  products: Product[];
  sameCategoryCount: number;
}

/**
 * Ranks live Firestore catalog products for the Product Detail "Similar Products" section.
 * Strictly prioritizes same-category products first, ranked by keyword overlap, price proximity,
 * seller match, stock availability, and verified ratings; seamlessly fills remaining slots with
 * closest live catalog matches when a category has few items.
 */
export function getSimilarProducts(params: {
  product: Product;
  allProducts: Product[];
  reviewStats: ProductReviewStatsMap;
  limit?: number;
}): SimilarProductsResult {
  const { product, allProducts, reviewStats, limit = 8 } = params;

  const otherProducts = allProducts.filter((candidate) => {
    if (candidate.id === product.id) return false;
    if (product.docId && candidate.docId && candidate.docId === product.docId) return false;
    return true;
  });

  if (otherProducts.length === 0) {
    return { products: [], sameCategoryCount: 0 };
  }

  const baseNameTokens = tokenizeText(product.name);
  const baseDescTokens = tokenizeText(product.description);
  const baseSellerKey = (product.sellerId || product.sellerEmail || product.sellerName || '')
    .trim()
    .toLowerCase();

  const scored = otherProducts.map((candidate) => {
    const isSameCategory = candidate.cat_id === product.cat_id;
    let score = isSameCategory ? 55 : 0;

    score += candidate.stock > 0 ? 12 : -20;

    const candNameTokens = tokenizeText(candidate.name);
    let nameOverlap = 0;
    candNameTokens.forEach((tok) => {
      if (baseNameTokens.has(tok)) nameOverlap += 1;
    });
    score += Math.min(24, nameOverlap * 8);

    const candDescTokens = tokenizeText(candidate.description);
    let descOverlap = 0;
    candDescTokens.forEach((tok) => {
      if (baseNameTokens.has(tok) || baseDescTokens.has(tok)) descOverlap += 1;
    });
    score += Math.min(12, descOverlap * 3);

    if (product.price > 0 && candidate.price > 0) {
      const maxPrice = Math.max(product.price, candidate.price, 1);
      const priceProximity = 1 - Math.abs(candidate.price - product.price) / maxPrice;
      score += Math.max(0, priceProximity * 14);
    }

    const candSellerKey = (
      candidate.sellerId ||
      candidate.sellerEmail ||
      candidate.sellerName ||
      ''
    )
      .trim()
      .toLowerCase();
    if (baseSellerKey && candSellerKey && baseSellerKey === candSellerKey) {
      score += 6;
    }

    const stats = reviewStats.get(candidate.id);
    if (stats && stats.count > 0) {
      score += stats.avg * 1.5 + Math.min(4, Math.log2(stats.count + 1));
    }

    const mrp = getEffectiveMrp(candidate.price, candidate.mrp);
    const discount = getDiscountPercent(candidate.price, mrp);
    if (discount > 0) {
      score += Math.min(6, discount * 0.15);
    }

    return {
      candidate,
      isSameCategory,
      score,
      createdMs: getCreatedTimeMs(candidate),
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.createdMs !== a.createdMs) return b.createdMs - a.createdMs;
    return b.candidate.id - a.candidate.id;
  });

  const top = scored.slice(0, limit);
  const sameCategoryCount = top.filter((item) => item.isSameCategory).length;

  return {
    products: top.map((item) => item.candidate),
    sameCategoryCount,
  };
}
