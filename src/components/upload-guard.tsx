"use client";

import { useEffect } from "react";

/**
 * One guard for every <input type="file"> in the app.
 * - Photos are shrunk in the browser (longest side 2000 px, JPEG): faster uploads on mobile data,
 *   and still sharp enough for the AI to read handwriting.
 * - Anything still over the host's request limit is refused with a clear message instead of a
 *   confusing server error. The limit is 4 MB on Vercel (4.5 MB request cap) and 25 MB elsewhere.
 */
const MAX_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB || 25);
const SHRINK_OVER = 1.5 * 1024 * 1024;
const MAX_SIDE = 2000;

async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size <= SHRINK_OVER) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g)$/i, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file; // old browser: send as is
  }
}

export function UploadGuard() {
  useEffect(() => {
    const busy = new WeakSet<HTMLInputElement>();
    const onChange = async (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (!(input instanceof HTMLInputElement) || input.type !== "file" || !input.files?.length || busy.has(input)) return;
      busy.add(input);
      try {
        const out = await Promise.all([...input.files].map(shrink));
        const total = out.reduce((n, f) => n + f.size, 0);
        if (total > MAX_MB * 1024 * 1024) {
          const mb = (total / 1024 / 1024).toFixed(1);
          window.alert(
            out.some((f) => f.type === "application/pdf")
              ? `This PDF is ${mb} MB. The limit is ${MAX_MB} MB. Upload one chapter at a time, or compress the PDF (e.g. ilovepdf.com → Compress) and try again.`
              : `This file is ${mb} MB. The limit is ${MAX_MB} MB. Please choose a smaller file.`,
          );
          input.value = "";
          return;
        }
        if (out.some((f, i) => f !== input.files![i])) {
          const dt = new DataTransfer();
          out.forEach((f) => dt.items.add(f));
          input.files = dt.files;
        }
      } finally {
        busy.delete(input);
      }
    };
    document.addEventListener("change", onChange, true);
    return () => document.removeEventListener("change", onChange, true);
  }, []);
  return null;
}
