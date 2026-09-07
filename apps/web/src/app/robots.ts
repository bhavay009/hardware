import type { MetadataRoute } from "next";

// TODO: same placeholder domain as app/layout.tsx's metadataBase — update both
// together once the real domain is registered.
const SITE_URL = "https://shreeluxmihardware.in";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/login"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
