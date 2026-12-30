import type { MetadataRoute } from "next";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://aiinventoryintelligence.in";

const PUBLIC_ROUTES = [
  "",
  "/platform",
  "/solutions",
  "/how-it-works",
  "/integrations",
  "/pricing",
  "/about",
  "/contact",
  "/book-demo",
  "/login",
  "/register",
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-17T00:00:00.000Z");

  return PUBLIC_ROUTES.map((route) => ({
    url: `${SITE_URL}${route}`,
    lastModified,
    changeFrequency: route === "" ? "weekly" : "monthly",
    priority: route === "" ? 1.0 : route === "/book-demo" ? 0.9 : 0.8,
  }));
}
