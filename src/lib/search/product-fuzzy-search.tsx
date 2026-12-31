import Fuse, { type FuseResult, type FuseResultMatch, type IFuseOptions } from "fuse.js";
import type { ReactNode } from "react";
import type { ProductRecord } from "@/lib/offline/db";
import { scoreWord, splitSearchWords, stripSeparators, withJoinedWords } from "@/lib/search/word-match";

type SearchableProduct = {
  product: ProductRecord;
  nama_produk: string;
  sku: string;
  alternate_names: string[];
  nama_compact: string;
  nama_word_bag: string;
  sku_compact: string;
};

export type ProductSearchMatchKey = "nama_produk" | "sku";

export type ProductSearchMatch = {
  key: ProductSearchMatchKey;
  indices: Array<[number, number]>;
};

export type ProductSearchResult = {
  product: ProductRecord;
  score: number;
  matches: ProductSearchMatch[];
};

type QueryVariant = {
  penalty: number;
  value: string;
};

const FUSE_OPTIONS = {
  distance: 300,
  findAllMatches: true,
  ignoreLocation: true,
  includeMatches: true,
  includeScore: true,
  keys: [
    { name: "nama_produk", weight: 0.72 },
    { name: "alternate_names", weight: 0.72 },
    { name: "sku", weight: 0.14 },
    { name: "nama_compact", weight: 0.08 },
    { name: "nama_word_bag", weight: 0.04 },
    { name: "sku_compact", weight: 0.02 },
  ],
  minMatchCharLength: 1,
  shouldSort: true,
  useExtendedSearch: true,
  threshold: 0.4,
} satisfies IFuseOptions<SearchableProduct>;

function normalizeSearchText(value: string | undefined) {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

function compactSearchText(value: string | undefined) {
  return normalizeSearchText(value).replace(/\s+/g, "");
}

function buildWordBag(value: string | undefined) {
  return normalizeSearchText(value)
    .split(/\s+/)
    .filter(Boolean)
    .sort((left, right) => left.localeCompare(right))
    .join(" ");
}

function createSearchableProducts(products: ProductRecord[]) {
  return products.map((product) => ({
    product,
    nama_produk: product.nama_produk,
    sku: product.sku ?? "",
    alternate_names: product.alternate_names ?? [],
    nama_compact: compactSearchText(product.nama_produk),
    nama_word_bag: buildWordBag(product.nama_produk),
    sku_compact: compactSearchText(product.sku),
  }));
}

function createQueryVariants(query: string) {
  const normalized = normalizeSearchText(query);
  const compact = compactSearchText(query);
  const wordBag = buildWordBag(query);
  const variants: QueryVariant[] = [];
  const seen = new Set<string>();

  const pushVariant = (value: string, penalty: number) => {
    const normalizedValue = value.trim();
    if (!normalizedValue || seen.has(normalizedValue)) return;
    seen.add(normalizedValue);
    variants.push({ value: normalizedValue, penalty });
  };

  pushVariant(query.trim(), 0);
  pushVariant(normalized, 0.01);
  pushVariant(compact, 0.02);
  if (wordBag !== normalized) {
    pushVariant(wordBag, 0.03);
  }

  return variants;
}

function normalizeMatchKey(key: string | number | symbol | undefined): ProductSearchMatchKey | null {
  if (key === "nama_produk" || key === "sku") {
    return key;
  }
  return null;
}

function extractMatches(matches: readonly FuseResultMatch[] | undefined) {
  if (!matches) return [] as ProductSearchMatch[];
  return matches
    .map((match) => {
      const key = normalizeMatchKey(match.key);
      if (!key) return null;
      return {
        key,
        indices: match.indices.map(([start, end]) => [start, end] as [number, number]),
      };
    })
    .filter((match): match is ProductSearchMatch => match !== null);
}

function mergeMatchIndices(indices: Array<[number, number]>) {
  if (indices.length === 0) return [] as Array<[number, number]>;
  const sorted = [...indices].sort((left, right) => left[0] - right[0]);
  const merged: Array<[number, number]> = [sorted[0]];

  for (const [start, end] of sorted.slice(1)) {
    const current = merged[merged.length - 1];
    if (start <= current[1] + 1) {
      current[1] = Math.max(current[1], end);
      continue;
    }
    merged.push([start, end]);
  }

  return merged;
}

function mergeMatches(existing: ProductSearchMatch[], incoming: ProductSearchMatch[]) {
  const grouped = new Map<ProductSearchMatchKey, Array<[number, number]>>();

  for (const match of [...existing, ...incoming]) {
    const current = grouped.get(match.key) ?? [];
    current.push(...match.indices);
    grouped.set(match.key, current);
  }

  return Array.from(grouped.entries()).map(([key, indices]) => ({
    key,
    indices: mergeMatchIndices(indices),
  }));
}

function toSearchResult(
  hit: FuseResult<SearchableProduct>,
  penalty: number,
): ProductSearchResult {
  return {
    product: hit.item.product,
    score: (hit.score ?? 0) + penalty,
    matches: extractMatches(hit.matches),
  };
}

// Numeric: "2A" comes before "10A".
const nameCollator = new Intl.Collator("id-ID", { numeric: true });

function compareResults(left: ProductSearchResult, right: ProductSearchResult) {
  if (left.score !== right.score) {
    return left.score - right.score;
  }
  const nameCompare = nameCollator.compare(left.product.nama_produk, right.product.nama_produk);
  if (nameCompare !== 0) {
    return nameCompare;
  }
  return left.product.id_produk.localeCompare(right.product.id_produk, "id-ID");
}

// Loose search: similar-looking text, without knowing that 1/6 and 1/2 are different sizes.
function createLooseSearch(products: ProductRecord[]) {
  const items = createSearchableProducts(products);
  const index = Fuse.createIndex(FUSE_OPTIONS.keys ?? [], items);
  const fuse = new Fuse(items, FUSE_OPTIONS, index);

  return (query: string) => {
    const mergedResults = new Map<string, ProductSearchResult>();

    for (const variant of createQueryVariants(query)) {
      const hits = fuse.search(variant.value);
      for (const hit of hits) {
        const candidate = toSearchResult(hit, variant.penalty);
        const existing = mergedResults.get(candidate.product.id_produk);
        if (!existing) {
          mergedResults.set(candidate.product.id_produk, candidate);
          continue;
        }

        const merged = {
          product: candidate.product,
          score: Math.min(existing.score, candidate.score),
          matches: mergeMatches(existing.matches, candidate.matches),
        } satisfies ProductSearchResult;

        mergedResults.set(candidate.product.id_produk, merged);
      }
    }

    return mergedResults;
  };
}

const ALTERNATE_NAME_WEIGHT = 0.98;
// Keeps the loose score a tie-breaker: it never outweighs a difference in matched words.
const LOOSE_SCORE_WEIGHT = 0.0001;

/**
 * Products where every typed word matches come first, best match on top. Products found only by
 * the loose search follow, so a mistyped size still shows something to pick from.
 */
export function createProductSearch(products: ProductRecord[]) {
  const looseSearch = createLooseSearch(products);
  const items = products.map((product) => ({
    product,
    nameWords: withJoinedWords(splitSearchWords(product.nama_produk)),
    alternateWords: (product.alternate_names ?? []).flatMap((name) => withJoinedWords(splitSearchWords(name))),
    sku: compactSearchText(product.sku),
  }));
  const allProducts = products.map((product) => ({
    product,
    score: 0,
    matches: [],
  })) satisfies ProductSearchResult[];

  return (query: string): ProductSearchResult[] => {
    if (!query.trim()) {
      return allProducts;
    }

    const looseResults = looseSearch(query);
    const typedWords = splitSearchWords(query).map((word) => word.text);
    if (typedWords.length === 0) {
      return Array.from(looseResults.values()).sort(compareResults);
    }

    // Names share many words, so each pair is scored once.
    const scoresByWord = typedWords.map(() => new Map<string, number>());
    const getScore = (wordIndex: number, target: string) => {
      const known = scoresByWord[wordIndex].get(target);
      if (known !== undefined) return known;
      const score = scoreWord(typedWords[wordIndex], target);
      scoresByWord[wordIndex].set(target, score);
      return score;
    };

    const typedSku = typedWords.map(stripSeparators).join("");
    const results: ProductSearchResult[] = [];

    for (const { product, nameWords, alternateWords, sku } of items) {
      // The SKU counts only when the whole query is its beginning, not for a loose number.
      const skuScore = typedSku.length > 1 && sku.startsWith(typedSku) ? (sku === typedSku ? 0.95 : 0.45) : 0;
      const indices: Array<[number, number]> = [];
      let total = 0;
      let missing = 0;

      typedWords.forEach((typed, wordIndex) => {
        let best = skuScore;
        let span: [number, number] | null = null;
        for (const word of nameWords) {
          const score = getScore(wordIndex, word.text);
          if (score <= best) continue;
          best = score;
          // Mark only the typed part, or the whole word when it was typed differently.
          const at = word.end - word.start + 1 === word.text.length ? word.text.indexOf(typed) : -1;
          span = at >= 0 ? [word.start + at, word.start + at + typed.length - 1] : [word.start, word.end];
        }
        for (const word of alternateWords) {
          const score = getScore(wordIndex, word.text) * ALTERNATE_NAME_WEIGHT;
          if (score <= best) continue;
          best = score;
          span = null;
        }
        if (span) indices.push(span);
        if (best === 0) missing += 1;
        total += best;
      });

      const loose = looseResults.get(product.id_produk);
      if (missing > 0 && !loose) continue;

      const wordMatches: ProductSearchMatch[] = [];
      if (indices.length > 0) wordMatches.push({ key: "nama_produk", indices: mergeMatchIndices(indices) });
      results.push({
        product,
        // Lower is better. Below 1 means that every typed word matched.
        score:
          (missing > 0 ? 1 + (loose?.score ?? 0) * LOOSE_SCORE_WEIGHT : 0) + 1 - total / typedWords.length,
        matches: wordMatches.length > 0 ? wordMatches : (loose?.matches ?? []),
      });
    }

    return results.sort(compareResults);
  };
}

export function getProductMatchIndices(
  matches: ProductSearchMatch[],
  key: ProductSearchMatchKey,
) {
  return mergeMatchIndices(
    matches.filter((match) => match.key === key).flatMap((match) => match.indices),
  );
}

export function highlightMatchedText(text: string, indices: Array<[number, number]>): ReactNode {
  if (indices.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const [start, end] of mergeMatchIndices(indices)) {
    if (start > cursor) {
      parts.push(text.slice(cursor, start));
    }
    parts.push(
      <strong className="font-black text-foreground" key={`${start}-${end}`}>
        {text.slice(start, end + 1)}
      </strong>,
    );
    cursor = end + 1;
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return <>{parts}</>;
}
