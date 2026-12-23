import { ImageResponse } from "next/og";
import { BrandIcon } from "@/lib/brand-icon";

/**
 * PWA icons: /icons/192.png, /icons/512.png and /icons/maskable-512.png.
 * Maskable icons are full-bleed with the artwork inside Android's 80% safe zone.
 */
const SIZES: Record<string, { px: number; maskable: boolean }> = {
  "192.png": { px: 192, maskable: false },
  "512.png": { px: 512, maskable: false },
  "maskable-512.png": { px: 512, maskable: true },
};

export function generateStaticParams() {
  return Object.keys(SIZES).map((name) => ({ name }));
}

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const s = SIZES[(await params).name];
  if (!s) return new Response("Not found", { status: 404 });
  const img = new ImageResponse(<BrandIcon px={s.px} maskable={s.maskable} />, { width: s.px, height: s.px });
  img.headers.set("cache-control", "public, max-age=604800, immutable");
  return img;
}
