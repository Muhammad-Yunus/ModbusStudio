interface ModbusLogoProps {
  className?: string;
  compact?: boolean;
}

/**
 * Playful layered 3D sticker wordmark inspired directly by the reference hero graphic,
 * adapted specifically for Modbus Studio with tilted letters, crisp white sticker outlines,
 * hard ink shadows, and tiny industrial TCP / PLC motif stickers.
 */
export function ModbusLogo({ className = '', compact = false }: ModbusLogoProps) {
  return (
    <div className={`relative select-none flex justify-center ${className}`}>
      <svg
        viewBox="0 0 540 165"
        role="img"
        aria-label="Modbus Studio"
        className={`h-auto overflow-visible ${
          compact ? 'w-[240px] sm:w-[300px] md:w-[340px]' : 'w-[310px] sm:w-[400px] md:w-[460px]'
        }`}
      >
        <defs>
          <filter id="msStickerShadow" x="-10%" y="-10%" width="125%" height="130%">
            <feDropShadow dx="3" dy="4" stdDeviation="0" floodColor="#111111" floodOpacity="0.95" />
          </filter>
          <filter id="msSoftShadow" x="-10%" y="-10%" width="125%" height="125%">
            <feDropShadow dx="2" dy="3" stdDeviation="0" floodColor="#111111" floodOpacity="0.85" />
          </filter>
        </defs>

        {/* Decorative subtle floating TCP connector sticker (top-left) */}
        <g transform="translate(36, 30) rotate(-14)" filter="url(#msSoftShadow)">
          <rect x="0" y="0" width="38" height="26" rx="6" fill="#ffcf33" stroke="#111111" strokeWidth="2.5" />
          <line x1="8" y1="9" x2="30" y2="9" stroke="#111111" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="12" cy="18" r="2.5" fill="#111111" />
          <circle cx="20" cy="18" r="2.5" fill="#315eff" />
          <circle cx="28" cy="18" r="2.5" fill="#111111" />
        </g>

        {/* Decorative dark chip badge (top-center-right) */}
        <g transform="translate(274, 14) rotate(8)" filter="url(#msSoftShadow)">
          <rect x="0" y="0" width="38" height="34" rx="8" fill="#1d2433" stroke="#ffffff" strokeWidth="4" />
          <rect x="0" y="0" width="38" height="34" rx="8" fill="none" stroke="#111111" strokeWidth="2" />
          <rect x="10" y="8" width="18" height="18" rx="3" fill="#4f83ff" />
          <rect x="15" y="13" width="8" height="8" rx="1.5" fill="#ffcf33" />
        </g>

        {/* Primary top word: "Modbus" */}
        <g filter="url(#msStickerShadow)">
          {/* M */}
          <g transform="translate(76, 88) rotate(-7)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="74"
              fill="#315eff"
              stroke="#ffffff"
              strokeWidth="12"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              M
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="74"
              fill="#315eff"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              M
            </text>
          </g>

          {/* o */}
          <g transform="translate(148, 92) rotate(5)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="58"
              fill="#55a8ff"
              stroke="#ffffff"
              strokeWidth="11"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              o
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="58"
              fill="#55a8ff"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              o
            </text>
          </g>

          {/* d */}
          <g transform="translate(190, 74) rotate(-4)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="62"
              fill="#315eff"
              stroke="#ffffff"
              strokeWidth="11"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              d
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="62"
              fill="#315eff"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              d
            </text>
          </g>

          {/* b */}
          <g transform="translate(236, 94) rotate(4)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="60"
              fill="#ff6b9e"
              stroke="#ffffff"
              strokeWidth="11"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              b
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="60"
              fill="#ff6b9e"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              b
            </text>
          </g>

          {/* u */}
          <g transform="translate(284, 96) rotate(-5)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="58"
              fill="#ff9642"
              stroke="#ffffff"
              strokeWidth="11"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              u
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="58"
              fill="#ff9642"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              u
            </text>
          </g>

          {/* s */}
          <g transform="translate(328, 86) rotate(11)">
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="64"
              fill="#ffcf33"
              stroke="#ffffff"
              strokeWidth="11"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              s
            </text>
            <text
              x="0"
              y="0"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="64"
              fill="#ffcf33"
              stroke="#111111"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              s
            </text>
          </g>

          {/* Small bold "TCP" sticker pill on upper right */}
          <g transform="translate(384, 24) rotate(12)">
            <rect x="0" y="0" width="70" height="32" rx="10" fill="#ffcf33" stroke="#ffffff" strokeWidth="5" />
            <rect x="0" y="0" width="70" height="32" rx="10" fill="#ffcf33" stroke="#111111" strokeWidth="2.5" />
            <text
              x="35"
              y="22"
              textAnchor="middle"
              fontFamily="'JetBrains Mono', monospace"
              fontWeight="700"
              fontSize="17"
              fill="#111111"
            >
              TCP
            </text>
          </g>

          {/* Second line layered sticker: "STUDIO" */}
          <g transform="translate(274, 142) rotate(-2)">
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="40"
              letterSpacing="4"
              fill="#ffffff"
              stroke="#ffffff"
              strokeWidth="12"
              paintOrder="stroke fill"
              strokeLinejoin="round"
            >
              STUDIO
            </text>
            <text
              x="0"
              y="0"
              textAnchor="middle"
              fontFamily="'Plus Jakarta Sans', sans-serif"
              fontWeight="800"
              fontSize="40"
              letterSpacing="4"
              fill="#111111"
            >
              STUDIO
            </text>
          </g>

          {/* Tiny yellow lightning/signal badge bottom-left */}
          <g transform="translate(114, 108) rotate(-14)">
            <rect x="0" y="0" width="44" height="22" rx="6" fill="#ffcf33" stroke="#111111" strokeWidth="2" />
            <text
              x="22"
              y="15"
              textAnchor="middle"
              fontFamily="'JetBrains Mono', monospace"
              fontWeight="700"
              fontSize="11"
              fill="#111111"
            >
              502
            </text>
          </g>

          {/* Tiny mint register badge bottom-right */}
          <g transform="translate(388, 114) rotate(8)">
            <rect x="0" y="0" width="58" height="22" rx="6" fill="#4ade80" stroke="#111111" strokeWidth="2" />
            <text
              x="29"
              y="15"
              textAnchor="middle"
              fontFamily="'JetBrains Mono', monospace"
              fontWeight="700"
              fontSize="10"
              fill="#111111"
            >
              FC01-16
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}
