import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every screen in this app is per-user and per-tenant, so we use classic
  // request-time rendering instead of Cache Components.
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "unpdf", "bcryptjs", "@napi-rs/canvas"],
  experimental: {
    serverActions: {
      bodySizeLimit: "25mb", // textbook / worksheet PDF uploads
    },
  },
  poweredByHeader: false,
  // Vercel caps a request at ~4.5 MB; elsewhere uploads may be up to 25 MB (see components/upload-guard.tsx).
  env: { NEXT_PUBLIC_MAX_UPLOAD_MB: process.env.VERCEL ? "4" : "25" },
  // Files read with fs at runtime: SQL migrations and the built-in NCERT question bank.
  outputFileTracingIncludes: {
    "/*": ["./db/migrations/**/*", "./data/**/*"],
    "/**/*": ["./db/migrations/**/*", "./data/**/*"],
  },
  async headers() {
    return [
      {
        // the service worker must always be re-checked so updates reach installed apps
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://api.razorpay.com" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
