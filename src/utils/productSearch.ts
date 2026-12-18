import {
  Category,
  Order,
  Product,
  isProductStorefrontVisible,
} from '../types';

export interface DiscoveryCategoryGroup {
  key: string;
  label: string;
  icon: string;
  keywords: string[];
  subcategories: string[];
}

export const DISCOVERY_CATEGORY_GROUPS: DiscoveryCategoryGroup[] = [
  {
    key: 'grocery',
    label: 'Grocery',
    icon: 'fa-basket-shopping',
    keywords: ['grocery', 'groceries', 'food', 'pantry', 'staple', 'atta', 'rice', 'dal', 'oil', 'snack', 'beverage', 'dairy', 'masala', 'spice', 'tea', 'coffee'],
    subcategories: ['Atta, Rice & Dal', 'Oil & Masala', 'Snacks & Beverages', 'Dairy & Breakfast', 'Daily Essentials'],
  },
  {
    key: 'electronics',
    label: 'Electronics',
    icon: 'fa-laptop',
    keywords: ['electronic', 'electronics', 'laptop', 'tv', 'television', 'speaker', 'headphone', 'earphone', 'earbud', 'audio', 'camera', 'smartwatch', 'appliance', 'gadget', 'computer', 'tablet'],
    subcategories: ['Audio & Headphones', 'Smartwatches', 'Laptops & Accessories', 'Home Appliances', 'Cameras & Gadgets'],
  },
  {
    key: 'mobile_accessories',
    label: 'Mobile Accessories',
    icon: 'fa-mobile-screen-button',
    keywords: ['mobile', 'phone', 'smartphone', 'charger', 'cable', 'powerbank', 'power bank', 'cover', 'case', 'tempered', 'adapter', 'earphone', 'neckband', 'tws', 'holder'],
    subcategories: ['Mobiles & Smartphones', 'Chargers & Cables', 'Power Banks', 'Cases & Screen Guards', 'Earphones & TWS'],
  },
  {
    key: 'fashion',
    label: 'Fashion',
    icon: 'fa-shirt',
    keywords: ['fashion', 'clothing', 'apparel', 'shirt', 't-shirt', 'tshirt', 'jeans', 'kurta', 'kurti', 'saree', 'dress', 'jacket', 'hoodie', 'trouser', 'ethnic', 'mens', 'womens', 'kids wear', 'wear'],
    subcategories: ["Men's Clothing", "Women's Clothing", 'Ethnic Wear', "Kids' Fashion", 'Bags & Accessories'],
  },
  {
    key: 'shoes',
    label: 'Shoes',
    icon: 'fa-shoe-prints',
    keywords: ['shoe', 'shoes', 'footwear', 'sneaker', 'sandal', 'slipper', 'boot', 'loafer', 'heel', 'chappal', 'running shoe', 'sports shoe', 'flip flop'],
    subcategories: ['Sports & Running Shoes', 'Casual Sneakers', 'Formal Shoes', 'Sandals & Slippers', 'Ethnic Footwear'],
  },
  {
    key: 'beauty_personal_care',
    label: 'Beauty & Personal Care',
    icon: 'fa-spa',
    keywords: ['beauty', 'personal care', 'skincare', 'skin', 'hair', 'shampoo', 'soap', 'face wash', 'cream', 'lotion', 'perfume', 'deo', 'makeup', 'cosmetic', 'grooming', 'trimmer', 'hygiene'],
    subcategories: ['Skincare', 'Hair Care', 'Bath & Body', 'Makeup & Fragrances', "Men's Grooming"],
  },
  {
    key: 'home_kitchen',
    label: 'Home & Kitchen',
    icon: 'fa-couch',
    keywords: ['home', 'kitchen', 'cookware', 'utensil', 'bottle', 'flask', 'bedsheet', 'curtain', 'decor', 'storage', 'container', 'cleaning', 'furniture', 'lamp', 'mixer', 'kettle'],
    subcategories: ['Cookware & Dining', 'Kitchen Storage', 'Home Decor', 'Bedding & Furnishing', 'Cleaning Supplies'],
  },
  {
    key: 'toys_games',
    label: 'Toys & Games',
    icon: 'fa-puzzle-piece',
    keywords: ['toy', 'toys', 'game', 'games', 'puzzle', 'doll', 'board game', 'lego', 'rc car', 'soft toy', 'baby', 'kids'],
    subcategories: ['Learning & Educational', 'Board Games & Puzzles', 'Action Figures & Dolls', 'Remote Control Toys', 'Baby Toys'],
  },
  {
    key: 'books_stationery',
    label: 'Books & Stationery',
    icon: 'fa-book-open',
    keywords: ['book', 'books', 'stationery', 'notebook', 'pen', 'pencil', 'diary', 'office', 'school', 'art', 'craft', 'novel', 'exam', 'study'],
    subcategories: ['Notebooks & Diaries', 'Pens & Writing', 'School Supplies', 'Office Stationery', 'Books & Study Guides'],
  },
  {
    key: 'sports_fitness',
    label: 'Sports & Fitness',
    icon: 'fa-dumbbell',
    keywords: ['sport', 'sports', 'fitness', 'gym', 'yoga', 'cricket', 'badminton', 'football', 'dumbbell', 'mat', 'cycle', 'cycling', 'protein', 'shaker', 'skipping'],
    subcategories: ['Fitness & Gym Gear', 'Yoga Mats & Accessories', 'Cricket & Outdoor', 'Badminton & Indoor', 'Cycling & Nutrition'],
  },
];

function normalizeText(raw: string | undefined | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\u0900-\u097f]+/g, ' ')
    .trim();
}

function tokenize(raw: string | undefined | null): string[] {
  const norm = normalizeText(raw);
  if (!norm) return [];
  return norm.split(/\s+/).filter(Boolean);
}

/**
 * Lightweight Optimal String Alignment / Damerau-Levenshtein distance
 * with early exit when distance exceeds maxDist. Zero external dependencies.
 */
export function damerauLevenshteinBounded(a: string, b: string, maxDist = 2): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB <= maxDist ? lenB : maxDist + 1;
  if (lenB === 0) return lenA <= maxDist ? lenA : maxDist + 1;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array<number>(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    let rowMin = maxDist + 1;
    const chA = a[i - 1];
    for (let j = 1; j <= lenB; j += 1) {
      const chB = b[j - 1];
      const cost = chA === chB ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && chA === b[j - 2] && a[i - 2] === chB) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[lenA][lenB];
}

function getAllowedEditDistance(tokenLength: number): number {
  if (tokenLength <= 2) return 0;
  if (tokenLength <= 5) return 1;
  return 2;
}

/**
 * Matches a single query token against a list of target words.
 * Returns { score, isFuzzy } where score === 0 means no match.
 */
function matchTokenAgainstWords(
  token: string,
  words: string[]
): { score: number; isFuzzy: boolean } {
  if (!token || words.length === 0) return { score: 0, isFuzzy: false };
  const maxDist = getAllowedEditDistance(token.length);
  let bestScore = 0;
  let bestIsFuzzy = false;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word) continue;

    if (word === token) {
      return { score: 100, isFuzzy: false };
    }
    if (word.startsWith(token)) {
      const score = token.length >= 3 ? 88 : 76;
      if (score > bestScore) {
        bestScore = score;
        bestIsFuzzy = false;
      }
      continue;
    }
    if (token.length >= 3 && word.includes(token)) {
      if (72 > bestScore) {
        bestScore = 72;
        bestIsFuzzy = false;
      }
      continue;
    }
    if (word.length >= 4 && token.includes(word) && token.length - word.length <= 2) {
      if (68 > bestScore) {
        bestScore = 68;
        bestIsFuzzy = false;
      }
      continue;
    }

    if (maxDist > 0 && word.length >= 3) {
      // Full-word typo check
      const dist = damerauLevenshteinBounded(token, word, maxDist);
      if (dist <= maxDist) {
        const fuzzyScore = dist === 1 ? 58 : 44;
        if (fuzzyScore > bestScore) {
          bestScore = fuzzyScore;
          bestIsFuzzy = true;
        }
        continue;
      }

      // Prefix-typo check (e.g. "electrn" -> "electronics", "grocre" -> "grocery")
      if (word.length > token.length && token.length >= 4) {
        const prefixSlice = word.slice(0, token.length);
        const prefixDist = damerauLevenshteinBounded(token, prefixSlice, 1);
        if (prefixDist <= 1) {
          const prefixFuzzyScore = 48;
          if (prefixFuzzyScore > bestScore) {
            bestScore = prefixFuzzyScore;
            bestIsFuzzy = true;
          }
        }
      }
    }
  }

  return { score: bestScore, isFuzzy: bestIsFuzzy };
}

export function getEffectiveProductBrand(product: Product): string {
  const explicit = (product.brand || '').trim();
  if (explicit) return explicit;

  if (Array.isArray(product.highlights)) {
    for (const h of product.highlights) {
      const match = /^brand\s*[:\-]\s*(.+)$/i.exec((h || '').trim());
      if (match && match[1]?.trim()) {
        return match[1].trim();
      }
    }
  }

  const seller = (product.sellerName || '').trim();
  if (seller) return seller;

  return '';
}

export function getEffectiveProductSku(product: Product): string {
  const explicit = (product.sku || '').trim();
  if (explicit) return explicit;
  return `SB-${product.id}`;
}

export function getEffectiveProductCategoryPath(
  product: Product,
  categories: Category[]
): { categoryName: string; parentCategoryName: string; subcategoryName: string } {
  const cat = categories.find((c) => c.id === product.cat_id);
  const parentCat =
    cat?.parentCategoryId != null
      ? categories.find((c) => c.id === cat.parentCategoryId)
      : undefined;

  const explicitSub = (product.subcategory || '').trim();
  if (parentCat) {
    return {
      categoryName: parentCat.name,
      parentCategoryName: parentCat.name,
      subcategoryName: explicitSub || cat?.name || '',
    };
  }

  return {
    categoryName: cat?.name || '',
    parentCategoryName: cat?.name || '',
    subcategoryName: explicitSub,
  };
}

export function productMatchesDiscoveryCategoryKey(
  product: Product,
  categoryKey: string,
  categories: Category[]
): boolean {
  const group = DISCOVERY_CATEGORY_GROUPS.find((g) => g.key === categoryKey);
  if (!group) return false;

  const { categoryName, parentCategoryName, subcategoryName } = getEffectiveProductCategoryPath(
    product,
    categories
  );
  const rawCategory = product.category;
  const explicitCategory = typeof rawCategory === 'string' ? rawCategory.trim() : '';

  const primaryText = normalizeText(
    explicitCategory ? explicitCategory : `${categoryName} ${parentCategoryName}`
  );
  const matchGroupText = (targetGroup: DiscoveryCategoryGroup, text: string): boolean => {
    if (!text) return false;
    const tokens = new Set(tokenize(text));
    const labelNorm = normalizeText(targetGroup.label);
    if (labelNorm && (text === labelNorm || text.includes(labelNorm))) {
      return true;
    }
    return targetGroup.keywords.some((kw) => {
      const cleanKw = normalizeText(kw);
      if (!cleanKw) return false;
      return cleanKw.includes(' ') ? text.includes(cleanKw) : tokens.has(cleanKw);
    });
  };

  if (primaryText) {
    if (matchGroupText(group, primaryText)) return true;
    const belongsToOtherGroup = DISCOVERY_CATEGORY_GROUPS.some(
      (other) => other.key !== group.key && matchGroupText(other, primaryText)
    );
    if (belongsToOtherGroup) {
      // Allow Shoes items nested under Fashion only when subcategory explicitly names shoes/footwear
      if (group.key === 'shoes' && subcategoryName) {
        return matchGroupText(group, normalizeText(subcategoryName)) ||
          group.subcategories.some((sub) => normalizeText(subcategoryName).includes(normalizeText(sub)));
      }
      return false;
    }
  }

  const catFieldsText = normalizeText(
    `${categoryName} ${parentCategoryName} ${explicitCategory} ${subcategoryName}`
  );
  if (!catFieldsText) return false;

  if (
    group.subcategories.some((sub) => {
      const subNorm = normalizeText(sub);
      return Boolean(subNorm && catFieldsText.includes(subNorm));
    })
  ) {
    return true;
  }

  return matchGroupText(group, catFieldsText);
}

export function productMatchesSubcategoryFilter(
  product: Product,
  subcategoryLabel: string,
  categories: Category[]
): boolean {
  const target = normalizeText(subcategoryLabel);
  if (!target) return true;

  const { categoryName, subcategoryName } = getEffectiveProductCategoryPath(product, categories);
  const directFields = normalizeText(`${subcategoryName} ${categoryName}`);
  if (directFields && (directFields.includes(target) || target.includes(directFields))) {
    return true;
  }

  const targetTokens = tokenize(subcategoryLabel).filter(
    (tok) => tok.length >= 3 && !['and', 'the', 'for', 'with'].includes(tok)
  );
  if (targetTokens.length === 0) return false;

  const haystack = normalizeText(
    `${product.name} ${product.description} ${categoryName} ${subcategoryName} ${(product.highlights || []).join(' ')}`
  );
  return targetTokens.some((tok) => haystack.includes(tok));
}

export interface ProductSearchMatchResult {
  matched: boolean;
  score: number;
  isFuzzyMatch: boolean;
  matchedField: 'id' | 'sku' | 'name' | 'brand' | 'category' | 'subcategory' | 'description' | null;
}

export function evaluateProductSearchMatch(
  product: Product,
  rawQuery: string,
  categories: Category[]
): ProductSearchMatchResult {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) {
    return { matched: true, score: 1, isFuzzyMatch: false, matchedField: null };
  }

  const lowerQuery = trimmed.toLowerCase();
  const compactQuery = lowerQuery.replace(/^#/, '').trim();
  const normQuery = normalizeText(trimmed);
  const queryTokens = tokenize(trimmed);

  const idStr = String(product.id);
  const docIdLower = (product.docId || '').toLowerCase();
  const skuLower = getEffectiveProductSku(product).toLowerCase();
  const rawSkuLower = (product.sku || '').toLowerCase();

  // 1. Exact / partial Product ID or SKU match
  if (
    compactQuery === idStr ||
    (rawSkuLower && compactQuery === rawSkuLower) ||
    compactQuery === skuLower ||
    (docIdLower && compactQuery === docIdLower)
  ) {
    return { matched: true, score: 1000, isFuzzyMatch: false, matchedField: 'sku' };
  }
  if (
    compactQuery.length >= 2 &&
    (skuLower.includes(compactQuery) ||
      (rawSkuLower && rawSkuLower.includes(compactQuery)) ||
      (docIdLower && docIdLower.includes(compactQuery)) ||
      (/^\d{2,}$/.test(compactQuery) && idStr.includes(compactQuery)))
  ) {
    return { matched: true, score: 650, isFuzzyMatch: false, matchedField: 'id' };
  }

  const brand = getEffectiveProductBrand(product);
  const { categoryName, parentCategoryName, subcategoryName } = getEffectiveProductCategoryPath(
    product,
    categories
  );

  const nameNorm = normalizeText(product.name);
  const brandNorm = normalizeText(brand);
  const catNorm = normalizeText(`${categoryName} ${parentCategoryName}`);
  const subNorm = normalizeText(subcategoryName);
  const descNorm = normalizeText(`${product.description} ${(product.highlights || []).join(' ')}`);

  // 2. Exact phrase boosts
  if (normQuery && nameNorm.startsWith(normQuery)) {
    return { matched: true, score: 520, isFuzzyMatch: false, matchedField: 'name' };
  }
  if (normQuery && nameNorm.includes(normQuery)) {
    return { matched: true, score: 420, isFuzzyMatch: false, matchedField: 'name' };
  }
  if (normQuery && brandNorm && brandNorm.includes(normQuery)) {
    return { matched: true, score: 380, isFuzzyMatch: false, matchedField: 'brand' };
  }
  if (normQuery && subNorm && subNorm.includes(normQuery)) {
    return { matched: true, score: 340, isFuzzyMatch: false, matchedField: 'subcategory' };
  }
  if (normQuery && catNorm && catNorm.includes(normQuery)) {
    return { matched: true, score: 310, isFuzzyMatch: false, matchedField: 'category' };
  }

  if (queryTokens.length === 0) {
    return { matched: false, score: 0, isFuzzyMatch: false, matchedField: null };
  }

  // 3. Token-by-token partial & typo-tolerant scoring across all indexed fields
  const nameWords = tokenize(product.name);
  const brandWords = tokenize(brand);
  const catWords = tokenize(`${categoryName} ${parentCategoryName}`);
  const subWords = tokenize(subcategoryName);
  const descWords = tokenize(`${product.description} ${(product.highlights || []).join(' ')}`);
  const skuWords = tokenize(`${product.sku || ''} ${product.id} ${product.docId || ''}`);

  let totalScore = 0;
  let matchedTokenCount = 0;
  let anyFuzzy = false;
  let primaryField: ProductSearchMatchResult['matchedField'] = null;
  let highestTokenScore = 0;

  for (const token of queryTokens) {
    const candidates: {
      field: ProductSearchMatchResult['matchedField'];
      res: { score: number; isFuzzy: boolean };
      weight: number;
    }[] = [
      { field: 'sku', res: matchTokenAgainstWords(token, skuWords), weight: 1.5 },
      { field: 'name', res: matchTokenAgainstWords(token, nameWords), weight: 1.45 },
      { field: 'brand', res: matchTokenAgainstWords(token, brandWords), weight: 1.25 },
      { field: 'subcategory', res: matchTokenAgainstWords(token, subWords), weight: 1.15 },
      { field: 'category', res: matchTokenAgainstWords(token, catWords), weight: 1.1 },
      { field: 'description', res: matchTokenAgainstWords(token, descWords), weight: 0.7 },
    ];

    let bestWeighted = 0;
    let bestField: ProductSearchMatchResult['matchedField'] = null;
    let bestFuzzy = false;

    for (const c of candidates) {
      if (c.res.score <= 0) continue;
      const weighted = c.res.score * c.weight;
      if (weighted > bestWeighted) {
        bestWeighted = weighted;
        bestField = c.field;
        bestFuzzy = c.res.isFuzzy;
      }
    }

    if (bestWeighted > 0) {
      matchedTokenCount += 1;
      totalScore += bestWeighted;
      if (bestFuzzy) anyFuzzy = true;
      if (bestWeighted > highestTokenScore) {
        highestTokenScore = bestWeighted;
        primaryField = bestField;
      }
    }
  }

  // For multi-word queries, require all tokens for 2-word queries, or >= 65% of tokens for 3+ words
  const requiredTokens =
    queryTokens.length <= 2 ? queryTokens.length : Math.ceil(queryTokens.length * 0.65);

  if (matchedTokenCount >= requiredTokens && totalScore > 0) {
    const coverageBonus = matchedTokenCount === queryTokens.length ? 45 : 0;
    return {
      matched: true,
      score: Math.round(totalScore + coverageBonus),
      isFuzzyMatch: anyFuzzy,
      matchedField: primaryField,
    };
  }

  // Fallback for concatenated words or spacing typos (e.g. "smartwatch" vs "smart watch")
  if (normQuery.length >= 5) {
    const squashedQuery = normQuery.replace(/\s+/g, '');
    const squashedName = nameNorm.replace(/\s+/g, '');
    const squashedBrand = brandNorm.replace(/\s+/g, '');
    const squashedCat = `${catNorm}${subNorm}`.replace(/\s+/g, '');
    if (
      squashedName.includes(squashedQuery) ||
      (squashedBrand && squashedBrand.includes(squashedQuery)) ||
      (squashedCat && squashedCat.includes(squashedQuery))
    ) {
      return { matched: true, score: 210, isFuzzyMatch: true, matchedField: 'name' };
    }
  }

  // Final check: direct substring in description
  if (normQuery.length >= 3 && descNorm.includes(normQuery)) {
    return { matched: true, score: 95, isFuzzyMatch: false, matchedField: 'description' };
  }

  return { matched: false, score: 0, isFuzzyMatch: false, matchedField: null };
}

export function matchCategoryWithTypoTolerance(category: Category, rawQuery: string): number {
  const q = normalizeText(rawQuery);
  if (!q) return 1;
  const catNorm = normalizeText(category.name);
  if (catNorm === q) return 200;
  if (catNorm.startsWith(q)) return 160;
  if (catNorm.includes(q)) return 120;

  const qTokens = tokenize(q);
  const cWords = tokenize(category.name);
  if (qTokens.length === 0 || cWords.length === 0) return 0;

  let score = 0;
  for (const token of qTokens) {
    const res = matchTokenAgainstWords(token, cWords);
    if (res.score === 0) return 0;
    score += res.score;
  }
  return score;
}

export function computeRealProductOrderCounts(
  products: Product[],
  orders: Order[]
): Map<number, number> {
  const counts = new Map<number, number>();

  products.forEach((p) => {
    const base = typeof p.orderCount === 'number' && Number.isFinite(p.orderCount)
      ? Math.max(0, Math.floor(p.orderCount))
      : 0;
    if (base > 0) counts.set(p.id, base);
  });

  const fromOrders = new Map<number, number>();
  orders.forEach((order) => {
    if (!order || order.status === 'Cancelled' || order.status === 'Refunded') return;
    if (!Array.isArray(order.items)) return;
    order.items.forEach((item) => {
      const pid = Number(item.product_id || 0);
      if (!pid) return;
      const qty = Math.max(1, Number(item.quantity || 1));
      fromOrders.set(pid, (fromOrders.get(pid) || 0) + qty);
    });
  });

  fromOrders.forEach((orderQty, pid) => {
    const existing = counts.get(pid) || 0;
    counts.set(pid, Math.max(existing, orderQty));
  });

  return counts;
}

export function extractCatalogBrands(products: Product[]): { brand: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  products.forEach((p) => {
    if (!isProductStorefrontVisible(p)) return;
    const rawBrand = getEffectiveProductBrand(p);
    if (!rawBrand) return;
    const key = rawBrand.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      map.set(key, { label: rawBrand, count: 1 });
    }
  });
  return Array.from(map.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((entry) => ({ brand: entry.label, count: entry.count }));
}

export function findDidYouMeanSuggestion(
  rawQuery: string,
  products: Product[],
  categories: Category[]
): string | null {
  const tokens = tokenize(rawQuery);
  if (tokens.length === 0) return null;
  const fullNorm = normalizeText(rawQuery);
  if (fullNorm.length < 3) return null;

  const candidateTerms = new Map<string, string>();
  categories.forEach((c) => {
    const n = normalizeText(c.name);
    if (n && n !== fullNorm) candidateTerms.set(n, c.name);
  });
  DISCOVERY_CATEGORY_GROUPS.forEach((g) => {
    const n = normalizeText(g.label);
    if (n && n !== fullNorm) candidateTerms.set(n, g.label);
  });
  products.forEach((p) => {
    if (!isProductStorefrontVisible(p)) return;
    const b = getEffectiveProductBrand(p);
    if (b) {
      const bn = normalizeText(b);
      if (bn && bn !== fullNorm) candidateTerms.set(bn, b);
    }
    const shortName = p.name.trim().split(/\s+/).slice(0, 3).join(' ');
    const sn = normalizeText(shortName);
    if (sn && sn !== fullNorm) candidateTerms.set(sn, shortName);
    tokenize(p.name).forEach((w) => {
      if (w.length >= 4 && w !== fullNorm && !candidateTerms.has(w)) {
        candidateTerms.set(w, w.charAt(0).toUpperCase() + w.slice(1));
      }
    });
  });

  let bestLabel: string | null = null;
  let bestScore = Infinity;

  candidateTerms.forEach((displayLabel, normCandidate) => {
    if (normCandidate === fullNorm) return;
    const maxDist = fullNorm.length <= 5 ? 1 : 2;
    const dist = damerauLevenshteinBounded(fullNorm, normCandidate, maxDist);
    if (dist <= maxDist && dist < bestScore) {
      bestScore = dist;
      bestLabel = displayLabel;
    }
  });

  return bestLabel;
}
