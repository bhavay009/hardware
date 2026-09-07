import type { Category } from "@/lib/types";

/**
 * Real, stable Unsplash photography used only where a category has no
 * `imageUrl` of its own — matched by keyword against the category's real name
 * so the picture is at least topically honest, with a rotating pool as the
 * last resort so nothing renders blank.
 *
 * Shared between the homepage's category strip and the standalone
 * `/categories` page so the two never drift apart.
 */
const CATEGORY_IMAGE_FALLBACKS: { match: RegExp; url: string }[] = [
  { match: /power|drill|machine/i, url: "https://images.unsplash.com/photo-1504148455328-c376907d081c?q=80&w=1200&auto=format&fit=crop" },
  { match: /hand ?tool|tool/i, url: "https://images.unsplash.com/photo-1530124566582-a618bc2615dc?q=80&w=1200&auto=format&fit=crop" },
  { match: /electric|wiring|switch|cable/i, url: "https://images.unsplash.com/photo-1621905251189-08b45d6a269e?q=80&w=1200&auto=format&fit=crop" },
  { match: /paint|adhesive|putty|primer/i, url: "https://images.unsplash.com/photo-1562259949-e8e7689d7828?q=80&w=1200&auto=format&fit=crop" },
  { match: /plumb|pipe|fitting|tap|sanitary/i, url: "https://images.unsplash.com/photo-1517646287270-a5a9ca602e5c?q=80&w=1200&auto=format&fit=crop" },
  { match: /safety|helmet|glove|protective/i, url: "https://images.unsplash.com/photo-1589939705384-5185137a7f0f?q=80&w=1200&auto=format&fit=crop" },
  { match: /construction|cement|material|brick|steel|tmt/i, url: "https://images.unsplash.com/photo-1504307651254-35680f356dfd?q=80&w=1200&auto=format&fit=crop" },
  { match: /fastener|screw|nail|bolt|nut/i, url: "https://images.unsplash.com/photo-1553413077-190dd305871c?q=80&w=1200&auto=format&fit=crop" },
];

const CATEGORY_IMAGE_POOL = CATEGORY_IMAGE_FALLBACKS.map((f) => f.url);

export function categoryImage(c: Pick<Category, "name" | "imageUrl">, index: number): string {
  if (c.imageUrl) return c.imageUrl;
  const match = CATEGORY_IMAGE_FALLBACKS.find((f) => f.match.test(c.name));
  return match ? match.url : CATEGORY_IMAGE_POOL[index % CATEGORY_IMAGE_POOL.length];
}
