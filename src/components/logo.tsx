/**
 * Mind Masters mark: an open book whose pages form an "M", with a marigold sun rising
 * above the spine — learning that opens up, and the idea that dawns from it.
 */
export function LogoMark({ size = 32, tone = "ink", className = "" }: { size?: number; tone?: "ink" | "paper"; className?: string }) {
  const left = tone === "ink" ? "#0e4f4a" : "#fbf6ec";
  const right = tone === "ink" ? "#1a7a70" : "#e9dfcb";
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <circle cx="24" cy="10.5" r="5" fill="#f4a62a" />
      <path d="M4 12.5 L22.6 22.4 Q24 23.2 24 24.8 V43 Q24 41.2 22.4 40.4 L4 34.6 Z" fill={left} />
      <path d="M44 12.5 L25.4 22.4 Q24 23.2 24 24.8 V43 Q24 41.2 25.6 40.4 L44 34.6 Z" fill={right} />
    </svg>
  );
}

export function Logo({ tone = "ink", sub, className = "" }: { tone?: "ink" | "paper"; sub?: React.ReactNode; className?: string }) {
  const text = tone === "ink" ? "text-brand-900" : "text-[#fbf6ec]";
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark size={34} tone={tone} />
      <span className="leading-none">
        <span className={`font-display text-[19px] font-semibold tracking-tight ${text}`}>Mind<span className="text-accent-500">·</span>Masters</span>
        {sub && <span className={`mt-1 block text-xs font-normal ${tone === "ink" ? "text-slate-500" : "text-brand-100/80"}`}>{sub}</span>}
      </span>
    </span>
  );
}
