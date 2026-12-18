import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mind Masters",
    short_name: "Mind Masters",
    description: "AI-first learning and school management for teachers, students, parents and leaders.",
    start_url: "/app",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#2952e3",
    icons: [
      { src: "/icon", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
