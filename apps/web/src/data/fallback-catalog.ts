import type { Brand, Category, Page, ProductCard, ProductDetail } from "@/lib/types";

type Item = {
  name: string;
  slug: string;
  category: string;
  brand: string;
  description: string;
  unit: string;
  price: number;
};

const ITEMS: Item[] = [
  { name: "Astral CPVC Pro Pipe", slug: "astral-cpvc-pro-pipe", category: "Pipes & Fittings", brand: "Astral", description: "CPVC pipe for hot and cold water plumbing.", unit: "PIECE", price: 42000 },
  { name: "Supreme UPVC Drainage Pipe", slug: "supreme-upvc-drainage-pipe", category: "Pipes & Fittings", brand: "Supreme", description: "Durable UPVC drainage pipe for residential sites.", unit: "PIECE", price: 68000 },
  { name: "Jaquar Bib Tap", slug: "jaquar-bib-tap", category: "Sanitaryware", brand: "Jaquar", description: "Chrome-plated brass bib tap for bathrooms and utility areas.", unit: "PIECE", price: 95000 },
  { name: "Cera Wash Basin", slug: "cera-wash-basin", category: "Sanitaryware", brand: "Cera", description: "Wall-mounted ceramic wash basin in white.", unit: "PIECE", price: 285000 },
  { name: "Birla White Wall Care Putty", slug: "birla-white-wall-putty", category: "Paints & Putty", brand: "Birla White", description: "White cement wall putty for smooth interior and exterior finishes.", unit: "BAG", price: 108000 },
  { name: "Asian Paints Tractor Emulsion", slug: "asian-paints-tractor-emulsion", category: "Paints & Putty", brand: "Asian Paints", description: "Interior wall emulsion with a smooth matt finish.", unit: "BUCKET", price: 245000 },
  { name: "Bosch Professional Drill", slug: "bosch-professional-drill", category: "Tools", brand: "Bosch", description: "Compact impact drill for masonry, metal and wood.", unit: "PIECE", price: 425000 },
  { name: "Taparia Combination Pliers", slug: "taparia-combination-pliers", category: "Tools", brand: "Taparia", description: "Heavy-duty insulated combination pliers.", unit: "PIECE", price: 48000 },
  { name: "Birlanu Tough Tile Adhesive", slug: "birlanu-tile-adhesive", category: "Tile Adhesives", brand: "Birlanu", description: "Polymer-modified adhesive for wall and floor tiles.", unit: "BAG", price: 72000 },
  { name: "Astral 3-Layer Water Tank", slug: "astral-3-layer-water-tank", category: "Water Tanks", brand: "Astral", description: "Food-grade, UV-stabilised three-layer water tank.", unit: "PIECE", price: 740000 },
  { name: "Havells House Wire", slug: "havells-house-wire", category: "Electrical", brand: "Havells", description: "Flame-retardant copper house wire, 90 metre coil.", unit: "ROLL", price: 207000 },
  { name: "Godrej Cabinet Hinges", slug: "godrej-cabinet-hinges", category: "Hardware", brand: "Godrej", description: "Soft-close cabinet hinges for modular furniture.", unit: "PAIR", price: 36000 },
];

const categoryNames = [...new Set(ITEMS.map((item) => item.category))];
const brandNames = [...new Set(ITEMS.map((item) => item.brand))];

export const FALLBACK_CATEGORIES: Category[] = categoryNames.map((name, index) => ({
  id: `fallback-category-${index + 1}`,
  name,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
  imageUrl: null,
  iconName: null,
  parentId: null,
  depth: 0,
  path: name,
  _count: { products: ITEMS.filter((item) => item.category === name).length },
}));

export const FALLBACK_BRANDS: Brand[] = brandNames.map((name, index) => ({
  id: `fallback-brand-${index + 1}`,
  name,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""),
  logoUrl: null,
}));

export const FALLBACK_PRODUCTS: ProductCard[] = ITEMS.map((item, index) => {
  const category = FALLBACK_CATEGORIES.find((entry) => entry.name === item.category)!;
  const brand = FALLBACK_BRANDS.find((entry) => entry.name === item.brand)!;
  return {
    id: `fallback-product-${index + 1}`,
    name: item.name,
    slug: item.slug,
    shortDescription: item.description,
    brand: { id: brand.id, name: brand.name, slug: brand.slug },
    category: { id: category.id, name: category.name, slug: category.slug },
    image: null,
    rating: { average: 0, count: 0 },
    price: { sellingPrice: item.price, mrp: item.price, unit: item.unit },
    defaultVariantId: `fallback-variant-${index + 1}`,
    inStock: true,
  };
});

export function fallbackProducts(params: Record<string, string | number | undefined> = {}): Page<ProductCard> {
  const search = String(params.search ?? "").trim().toLowerCase();
  const categoryId = String(params.categoryId ?? "");
  const brandId = String(params.brandId ?? "");
  const data = FALLBACK_PRODUCTS.filter((product) => {
    const haystack = `${product.name} ${product.shortDescription ?? ""} ${product.brand?.name ?? ""} ${product.category.name}`.toLowerCase();
    return (!search || haystack.includes(search)) && (!categoryId || product.category.id === categoryId) && (!brandId || product.brand?.id === brandId);
  });
  return { data, nextCursor: null, hasMore: false };
}

export function fallbackProductDetail(slug: string): ProductDetail | null {
  const card = FALLBACK_PRODUCTS.find((product) => product.slug === slug);
  if (!card || !card.defaultVariantId || !card.price) return null;
  return {
    id: card.id,
    name: card.name,
    slug: card.slug,
    shortDescription: card.shortDescription,
    description: card.shortDescription,
    hsnCode: null,
    ratingAverage: 0,
    ratingCount: 0,
    brand: card.brand,
    category: card.category,
    taxRate: null,
    images: [],
    specifications: [],
    variants: [{
      id: card.defaultVariantId,
      sku: `WEB-${card.id.replace("fallback-product-", "")}`,
      name: card.price.unit.toLowerCase(),
      barcode: null,
      mrp: card.price.mrp,
      sellingPrice: card.price.sellingPrice,
      unit: card.price.unit,
      minOrderQuantity: "1",
      maxOrderQuantity: null,
      stepQuantity: "1",
      weightKg: null,
      attributes: {},
      isDefault: true,
      inStock: true,
      availableQuantity: "999",
    }],
  };
}
