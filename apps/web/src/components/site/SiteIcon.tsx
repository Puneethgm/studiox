// The marketing site's one icon style: a bare lucide line icon (no tile, no circle) in ink, roughened by the
// #site-rough SVG filter for a hand-drawn, stamped-ink edge. Used by the "one place" row, feature panels and
// the pricing compare table. Render <RoughFilter /> once per page that uses <SiteIcon />.

export function RoughFilter() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <filter id="site-rough">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
        <feDisplacementMap in="SourceGraphic" scale="1.6" />
      </filter>
    </svg>
  );
}

export function SiteIcon({ icon: Icon, className = 'h-8 w-8', strokeWidth = 1.6 }: { icon: React.ElementType; className?: string; strokeWidth?: number }) {
  return <Icon className={`shrink-0 text-site-ink2 ${className}`} strokeWidth={strokeWidth} style={{ filter: 'url(#site-rough)' }} aria-hidden="true" />;
}
