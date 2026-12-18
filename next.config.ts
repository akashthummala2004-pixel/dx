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
  // Files read with fs at runtime: SQL migrations and the built-in NCERT question bank.
  outputFileTracingIncludes: {
    "/*": ["./db/migrations/**/*", "./data/**/*"],
    "/**/*": ["./db/migrations/**/*", "./data/**/*"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\")" },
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
