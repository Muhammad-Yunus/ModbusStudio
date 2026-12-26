/**
 * Continuous crisp sawtooth zigzag border matching the exact transition
 * between the pastel sky-blue hero band and warm cream features band.
 */
export function ZigzagDivider() {
  return (
    <div className="w-full overflow-hidden leading-none ms-cream-bg relative -mt-px" aria-hidden="true">
      <svg
        viewBox="0 0 1440 22"
        preserveAspectRatio="none"
        className="w-full h-[18px] sm:h-[22px] block"
      >
        <path
          d="M0,0 L1440,0 L1440,12 L1410,2 L1380,18 L1350,2 L1320,18 L1290,2 L1260,18 L1230,2 L1200,18 L1170,2 L1140,18 L1110,2 L1080,18 L1050,2 L1020,18 L990,2 L960,18 L930,2 L900,18 L870,2 L840,18 L810,2 L780,18 L750,2 L720,18 L690,2 L660,18 L630,2 L600,18 L570,2 L540,18 L510,2 L480,18 L450,2 L420,18 L390,2 L360,18 L330,2 L300,18 L270,2 L240,18 L210,2 L180,18 L150,2 L120,18 L90,2 L60,18 L30,2 L0,18 Z"
          fill="var(--ms-sky-bottom)"
        />
        <polyline
          points="0,18 30,2 60,18 90,2 120,18 150,2 180,18 210,2 240,18 270,2 300,18 330,2 360,18 390,2 420,18 450,2 480,18 510,2 540,18 570,2 600,18 630,2 660,18 690,2 720,18 750,2 780,18 810,2 840,18 870,2 900,18 930,2 960,18 990,2 1020,18 1050,2 1080,18 1110,2 1140,18 1170,2 1200,18 1230,2 1260,18 1290,2 1320,18 1350,2 1380,18 1410,2 1440,12"
          fill="none"
          stroke="var(--ms-ink)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
