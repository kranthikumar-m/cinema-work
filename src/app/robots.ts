import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // Image endpoints stay open so share previews can load admin artwork.
      allow: ["/", "/api/images/", "/api/image-proxy"],
      disallow: ["/admin", "/account", "/api/"],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
