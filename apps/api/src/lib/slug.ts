/**
 * Lowercase-hyphenated slug from a display name — the same shape the catalogue
 * already requires for product/category/brand slugs
 * (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`), so a caller-supplied slug and a derived one
 * are always interchangeable.
 */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);
}
