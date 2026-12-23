/** App-icon artwork (rendered to PNG by next/og): the book-M with the marigold sun on ink teal. */
export function BrandIcon({ px, maskable = false }: { px: number; maskable?: boolean }) {
  // maskable: square, edge-to-edge background, artwork kept inside the central safe zone
  const art = maskable ? 0.56 : 0.72;
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b3f3b", borderRadius: maskable ? 0 : "22%" }}>
      <svg width={px * art} height={px * art} viewBox="0 0 48 48">
        <circle cx="24" cy="10.5" r="5" fill="#f4a62a" />
        <path d="M4 12.5 L22.6 22.4 Q24 23.2 24 24.8 V43 Q24 41.2 22.4 40.4 L4 34.6 Z" fill="#fbf6ec" />
        <path d="M44 12.5 L25.4 22.4 Q24 23.2 24 24.8 V43 Q24 41.2 25.6 40.4 L44 34.6 Z" fill="#e3d6bd" />
      </svg>
    </div>
  );
}
