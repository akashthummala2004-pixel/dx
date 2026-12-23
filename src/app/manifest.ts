import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app",
    name: "Mind Masters",
    short_name: "Mind Masters",
    description: "AI-first learning and school management for teachers, students, parents and leaders.",
    start_url: "/app?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#faf7f1",
    theme_color: "#0b3f3b",
    categories: ["education", "productivity"],
    lang: "en-IN",
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // long-press the home-screen icon (Android) for these
    shortcuts: [
      { name: "Attendance", url: "/app/attendance", icons: [{ src: "/icons/192.png", sizes: "192x192" }] },
      { name: "Assignments", url: "/app/assignments", icons: [{ src: "/icons/192.png", sizes: "192x192" }] },
      { name: "Messages", url: "/app/messages", icons: [{ src: "/icons/192.png", sizes: "192x192" }] },
      { name: "Calendar", url: "/app/calendar", icons: [{ src: "/icons/192.png", sizes: "192x192" }] },
    ],
  };
}
