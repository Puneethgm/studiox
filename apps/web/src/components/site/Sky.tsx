// The one sky used across the marketing site (home hero, pricing, login, auth/status pages, pitch).
// Parent must be `relative isolate overflow-clip` (or overflow-hidden) with a border radius.

/** Gradient + soft white wash + paper texture. Sits behind everything (-z-10). */
export function SkyLayers() {
  return (
    <>
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,#9ED4EF_0%,#D1EEF9_100%)]" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent to-white opacity-30" />
      <div className="absolute inset-0 -z-10 opacity-50 mix-blend-overlay" style={{ backgroundImage: 'url(/assets/paper-texture.webp)', backgroundSize: '298px 211px' }} />
    </>
  );
}

/** Halftone cloud (two shapes). Position and size it with className. */
export function SkyCloud({ variant = 1, className = '' }: { variant?: 1 | 2; className?: string }) {
  return <img src={`/assets/cloud-halftone-${variant}.webp`} alt="" aria-hidden="true" className={`site-fade pointer-events-none absolute select-none ${className}`} />;
}

/** Torn paper hills along the bottom of the hero (SVG + displacement for ragged edges). */
export function PaperHills({ className = 'h-[120px] sm:h-[170px]' }: { className?: string }) {
  return (
    <svg viewBox="0 0 1400 170" preserveAspectRatio="none" className={`pointer-events-none absolute inset-x-0 bottom-0 w-full ${className}`} aria-hidden="true">
      <defs>
        <filter id="torn" x="-2%" y="-20%" width="104%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.045 0.09" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="7" />
          <feDropShadow dx="0" dy="-2" stdDeviation="3" floodColor="#1e190f" floodOpacity=".10" />
        </filter>
      </defs>
      <path filter="url(#torn)" fill="#F3E3A2" d="M-20 70C120 40 260 46 400 66S640 100 760 84 980 34 1120 44 1330 78 1420 62V190H-20Z" />
      <path filter="url(#torn)" fill="#BFE2C9" d="M-20 118C140 96 300 92 470 112S720 140 880 124 1150 92 1420 108V190H-20Z" />
    </svg>
  );
}
