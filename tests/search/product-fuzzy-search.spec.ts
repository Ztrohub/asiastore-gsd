import { render, screen } from "@testing-library/react";
import { Fragment, createElement } from "react";
import { describe, expect, it } from "vitest";
import { createProductSearch, highlightMatchedText } from "@/lib/search/product-fuzzy-search";
import type { ProductRecord } from "@/lib/offline/db";

const products: ProductRecord[] = [
  {
    id_produk: "p-1",
    nama_produk: "Kopi Tubruk",
    sku: "KOPI-001",
    harga_jual: 15000,
    stok_saat_ini: 10,
    is_active: true,
    updatedAt: Date.now(),
  },
  {
    id_produk: "p-2",
    nama_produk: "Teh Tarik",
    sku: "TEH-001",
    harga_jual: 12000,
    stok_saat_ini: 9,
    is_active: true,
    updatedAt: Date.now(),
  },
  {
    id_produk: "p-3",
    nama_produk: "Kopi Susu",
    sku: "KOPI-002",
    harga_jual: 17000,
    stok_saat_ini: 8,
    is_active: true,
    updatedAt: Date.now(),
  },
];

describe("product fuzzy search", () => {
  it("ranks the closest product name first for typo-tolerant queries", () => {
    const search = createProductSearch(products);

    const results = search("kopi tbruk");

    expect(results[0]?.product.nama_produk).toBe("Kopi Tubruk");
    expect(results[0]?.score).toBeLessThanOrEqual(results[1]?.score ?? Number.POSITIVE_INFINITY);
  });

  it("matches product names even when words are typed out of order", () => {
    const search = createProductSearch(products);

    const results = search("susu kopi");

    expect(results[0]?.product.nama_produk).toBe("Kopi Susu");
  });

  it("keeps exact sku matches discoverable without outranking a closer product-name hit", () => {
    const search = createProductSearch(products);

    const results = search("kopi 002");

    expect(results.slice(0, 2).map((item) => item.product.nama_produk)).toEqual([
      "Kopi Susu",
      "Kopi Tubruk",
    ]);
  });

  it("returns product-name match indices so the UI can highlight bold segments", () => {
    const search = createProductSearch(products);

    const results = search("tbruk");
    const nameMatch = results[0]?.matches.find((match) => match.key === "nama_produk");

    expect(results[0]?.product.nama_produk).toBe("Kopi Tubruk");
    expect(nameMatch?.indices.length).toBeGreaterThan(0);
  });

  it("renders highlighted segments with a much stronger visual emphasis", () => {
    render(createElement(Fragment, null, highlightMatchedText("Kopi Susu", [[0, 3]])));

    const highlighted = screen.getByText("Kopi");

    expect(highlighted.tagName).toBe("STRONG");
    expect(highlighted).toHaveClass("font-black");
    expect(highlighted).not.toHaveClass("underline");
  });
});

describe("alternate names", () => {
  it("finds a product by another name, ahead of loose matches", () => {
    const search = createProductSearch([
      ...products,
      { ...products[0], id_produk: "p-9", nama_produk: "Buku", sku: undefined, alternate_names: ["Book", "Notes"] },
    ]);
    expect(search("book")[0]?.product.nama_produk).toBe("Buku");
    expect(search("notes")[0]?.product.nama_produk).toBe("Buku");
  });
});

describe("sizes and types", () => {
  const compressors = ["1/2 R134a", "1/3 R134a", "1/4 R134a", "1/4 R600", "1/5 R134a", "1/6 R134a", "1/2 R600", "1/6 R600"];
  const names = [
    ...compressors.map((size) => `Kompresor GMCC ${size}`),
    ...["3uF", "3.5uF", "30uF", "35uF"].map((size) => `Kapasitor Fan ${size}`),
    ...["2A", "6A", "10A", "16A"].map((size) => `MCB Schneider ${size}`),
    ...["5W", "15W"].map((size) => `Lampu LED ${size}`),
    ...["2x1.5", "2x2.5"].map((size) => `Kabel NYM ${size}`),
    ...["R32", "R134a"].map((type) => `Freon ${type}`),
    "Saklar Broco Tunggal",
    "Thermostat Kulkas",
    "WD-40 333ml",
  ];
  const search = createProductSearch(
    // SKUs with numbers: "35" must not find the product that happens to be number 35.
    names.map((name, index) => ({ ...products[0], id_produk: `n-${index}`, nama_produk: name, sku: `SKU-${index + 30}` })),
  );
  const find = (query: string) => search(query).map((result) => result.product.nama_produk);

  it.each([
    ["gmcc 1/6", ["Kompresor GMCC 1/6 R134a", "Kompresor GMCC 1/6 R600"]],
    ["1/6 gmcc", ["Kompresor GMCC 1/6 R134a", "Kompresor GMCC 1/6 R600"]],
    ["gmcc 16", ["Kompresor GMCC 1/6 R134a", "Kompresor GMCC 1/6 R600"]],
    ["kompersor gmcc 1/6", ["Kompresor GMCC 1/6 R134a", "Kompresor GMCC 1/6 R600"]],
    ["gmcc 1/6 r600", ["Kompresor GMCC 1/6 R600"]],
    ["mcb 6a", ["MCB Schneider 6A"]],
    ["lmapu 5w", ["Lampu LED 5W"]],
    ["kapasitor 3uf", ["Kapasitor Fan 3uF"]],
    ["kapsitor 3 uf", ["Kapasitor Fan 3uF"]],
    ["kapasitor 35", ["Kapasitor Fan 35uF"]],
    ["kabel 2x1,5", ["Kabel NYM 2x1.5"]],
    ["freon r134", ["Freon R134a"]],
    ["saklr broco", ["Saklar Broco Tunggal"]],
    ["termostat", ["Thermostat Kulkas"]],
    ["wd40", ["WD-40 333ml"]],
    ["sku-32", ["Kompresor GMCC 1/4 R134a"]],
  ])("puts the right products first for %s", (query, expected) => {
    expect(find(query).slice(0, expected.length)).toEqual(expected);
  });

  it("still lists other sizes below, also when the typed size does not exist", () => {
    expect(new Set(find("gmcc 1/6"))).toEqual(new Set(names.slice(0, 8)));
    expect(new Set(find("gmcc 1/7"))).toEqual(new Set(names.slice(0, 8)));
  });

  it("marks only the words that matched", () => {
    const [first] = search("gmcc 1/6");
    expect(first.matches).toEqual([{ key: "nama_produk", indices: [[10, 13], [15, 17]] }]);
  });

  it("finds every product by its full name, reversed or shortened", () => {
    for (const name of names) {
      const words = name.toLowerCase().split(" ");
      expect(find(words.join(" "))[0]).toBe(name);
      expect(find([...words].reverse().join(" "))[0]).toBe(name);
      expect(find(words.map((word) => (/\d/.test(word) ? word : word.slice(0, 4))).join(" "))[0]).toBe(name);
    }
  });
});
