import type { MetadataRoute } from "next";
import { serverFetch } from "@/lib/api-client";
import type { Category, Page, ProductCard } from "@/lib/types";

// TODO: same placeholder domain as app/layout.tsx's metadataBase — update both
// together once the real domain is registered.
const SITE_URL = "https://shreelaxmihardware.shop";

const STATIC_ROUTES = [
  "",
  "/products",
  "/categories",
  "/list",
  "/delivery",
  "/bulk-orders",
  "/about",
  "/contact",
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticEntries: MetadataRoute.Sitemap = STATIC_ROUTES.map((path) => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
    changeFrequency: path === "" ? "daily" : "weekly",
    priority: path === "" ? 1 : 0.7,
  }));

  // The catalogue can be unreachable during a deploy — a broken sitemap.xml
  // should never take the rest of the (already-static) sitemap down with it.
  const [categories, products] = await Promise.allSettled([
    serverFetch<{ data: Category[] }>("/catalog/categories", { revalidate: 3600 }),
    serverFetch<Page<ProductCard>>("/catalog/products?limit=100", { revalidate: 3600 }),
  ]);

  const categoryEntries: MetadataRoute.Sitemap =
    categories.status === "fulfilled"
      ? categories.value.data.map((c) => ({
          url: `${SITE_URL}/products?category=${c.slug}`,
          lastModified: new Date(),
          changeFrequency: "weekly",
          priority: 0.6,
        }))
      : [];

  const productEntries: MetadataRoute.Sitemap =
    products.status === "fulfilled"
      ? products.value.data.map((p) => ({
          url: `${SITE_URL}/products/${p.slug}`,
          lastModified: new Date(),
          changeFrequency: "weekly",
          priority: 0.5,
        }))
      : [];

  return [...staticEntries, ...categoryEntries, ...productEntries];
}
