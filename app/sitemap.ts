import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();

  return [
    {
      changeFrequency: "weekly",
      lastModified: now,
      priority: 1,
      url: `${SITE_URL}/`,
    },
    {
      changeFrequency: "yearly",
      lastModified: now,
      priority: 0.4,
      url: `${SITE_URL}/privacy`,
    },
    {
      changeFrequency: "yearly",
      lastModified: now,
      priority: 0.4,
      url: `${SITE_URL}/terms`,
    },
    {
      changeFrequency: "monthly",
      lastModified: now,
      priority: 0.6,
      url: `${SITE_URL}/support`,
    },
  ];
}
