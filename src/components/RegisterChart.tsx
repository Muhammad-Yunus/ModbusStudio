import { useState, type MouseEvent } from 'react';
import type { ByteOrder, RegisterItem } from '../lib/modbusTypes';
import {
  decodeNumericSample,
  formatCompactNumber,
  formatHexWord,
  formatTimeClock,
} from '../lib/modbusFormat';

interface RegisterChartProps {
  item: RegisterItem;
  byteOrder: ByteOrder;
}

interface PlottedPoint {
  ts: number;
  raw: number;
  val: number;
  x: number;
  y: number;
}

/**
 * Production-grade universal Modbus trend chart.
 * - Decodes raw samples dynamically using the active format (UINT16/INT16/FLOAT32/UINT32/HEX/BIN),
 *   scale, and byteOrder so format switches immediately re-plot accurate data with zero spikes.
 * - Uses authentic digital step-wave rendering for Coil/Discrete (0/1) signals.
 * - Handles empty (0 samples), single sample, flat constant lines, negative values (zero baseline),
 *   huge/tiny floats, and NaN/missing 32-bit companion words honestly with zero fake points.
 */
export function RegisterChart({ item, byteOrder }: RegisterChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isBit = item.table === 'coil' || item.table === 'discrete';

  const decoded = item.samples
    .map((s) => {
      const val = decodeNumericSample(s, item.table, item.format, item.scale ?? 1, byteOrder);
      return val === null ? null : { ts: s.ts, raw: s.raw, val };
    })
    .filter((x): x is { ts: number; raw: number; val: number } => x !== null);

  if (!item.hasValue || item.samples.length === 0) {
    return (
      <div className="w-full h-[188px] flex flex-col items-center justify-center px-4 text-center">
        <div className="text-xs font-extrabold text-[var(--ms-text)] mb-1">
          Waiting for first Modbus RX sample
        </div>
        <div className="text-[11px] font-medium text-[var(--ms-muted)]">
          Click Read or enable Auto Poll to plot live data from the device.
        </div>
      </div>
    );
  }

  if (decoded.length === 0) {
    return (
      <div className="w-full h-[188px] flex flex-col items-center justify-center px-4 text-center">
        <div className="text-xs font-extrabold text-[var(--ms-text)] mb-1">
          {item.format === 'FLOAT32' || item.format === 'UINT32'
            ? 'Cannot plot 32-bit value'
            : 'Non-finite sample value'}
        </div>
        <div className="text-[11px] font-medium text-[var(--ms-muted)]">
          {item.format === 'FLOAT32' || item.format === 'UINT32'
            ? 'Requires a valid companion word at offset + 1 (or try another byte order).'
            : 'Latest raw frames decoded to NaN or Infinity.'}
        </div>
      </div>
    );
  }

  const w = 380;
  const h = 118;
  const padLeft = 14;
  const padRight = 14;
  const padTop = 20;
  const padBottom = 20;
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const vals = decoded.map((d) => d.val);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const isFlat = rawMax === rawMin;

  let yMin: number;
  let yMax: number;

  if (isBit) {
    yMin = 0;
    yMax = 1;
  } else if (isFlat) {
    const pad = Math.max(1, Math.abs(rawMax) * 0.05);
    yMin = rawMax - pad;
    yMax = rawMax + pad;
  } else {
    const margin = (rawMax - rawMin) * 0.1;
    yMin = rawMin - margin;
    yMax = rawMax + margin;
  }

  const ySpan = yMax - yMin || 1;
  const toY = (v: number) => padTop + (1 - (v - yMin) / ySpan) * plotH;

  const firstTs = decoded[0].ts;
  const lastTs = decoded[decoded.length - 1].ts;
  const tsSpan = lastTs - firstTs;

  const pts: PlottedPoint[] = decoded.map((d, i) => {
    const x =
      decoded.length === 1
        ? padLeft + plotW / 2
        : tsSpan > 0
        ? padLeft + ((d.ts - firstTs) / tsSpan) * plotW
        : padLeft + (i / (decoded.length - 1)) * plotW;
    return { ...d, x, y: toY(d.val) };
  });

  // Build authentic path: step-wave for digital coils/discrete, linear for analog registers
  let linePath = '';
  let areaPath = '';
  if (pts.length > 1) {
    if (isBit) {
      const segs: string[] = [`M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`];
      for (let i = 1; i < pts.length; i++) {
        segs.push(`L${pts[i].x.toFixed(1)},${pts[i - 1].y.toFixed(1)}`);
        segs.push(`L${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)}`);
      }
      linePath = segs.join(' ');
      areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${pts[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`;
    } else {
      linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const baselineY = yMin < 0 && yMax > 0 ? toY(0) : padTop + plotH;
      areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${baselineY.toFixed(1)} L${pts[0].x.toFixed(1)},${baselineY.toFixed(1)} Z`;
    }
  }

  const showZeroLine = !isBit && yMin < 0 && yMax > 0;
  const zeroY = showZeroLine ? toY(0) : 0;
  const strokeColor = isBit ? '#d99a00' : '#315eff';
  const activePt = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : pts[pts.length - 1];

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    let nearest = 0;
    let bestDist = Infinity;
    pts.forEach((p, idx) => {
      const dist = Math.abs(p.x - relX);
      if (dist < bestDist) {
        bestDist = dist;
        nearest = idx;
      }
    });
    setHoverIdx(nearest);
  };

  return (
    <div className="w-full h-full flex flex-col justify-center px-2 pt-9 pb-10">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-[118px] overflow-visible select-none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`Live plot for ${item.name} with ${pts.length} samples`}
      >
        <defs>
          <linearGradient id={`msFill-${item.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.03" />
          </linearGradient>
        </defs>

        {/* Outer bounds guide lines */}
        <line x1={padLeft} y1={padTop} x2={w - padRight} y2={padTop} stroke="currentColor" strokeOpacity="0.16" strokeDasharray="3 3" />
        <line x1={padLeft} y1={padTop + plotH} x2={w - padRight} y2={padTop + plotH} stroke="currentColor" strokeOpacity="0.16" strokeDasharray="3 3" />

        {/* Zero reference baseline when data spans negative & positive */}
        {showZeroLine && (
          <line
            x1={padLeft}
            y1={zeroY}
            x2={w - padRight}
            y2={zeroY}
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.2"
          />
        )}

        {/* Area & Line */}
        {pts.length > 1 && (
          <>
            <path d={areaPath} fill={`url(#msFill-${item.id})`} />
            <path
              d={linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* Vertical crosshair on active/hovered point */}
        {hoverIdx !== null && (
          <line
            x1={activePt.x}
            y1={padTop}
            x2={activePt.x}
            y2={padTop + plotH}
            stroke="currentColor"
            strokeOpacity="0.35"
            strokeDasharray="2 2"
          />
        )}

        {/* Sample nodes */}
        {pts.map((p, idx) => {
          const isHighlighted = idx === (hoverIdx ?? pts.length - 1);
          return (
            <circle
              key={`${p.ts}-${idx}`}
              cx={p.x}
              cy={p.y}
              r={isHighlighted ? 4.8 : 2.3}
              fill={isHighlighted ? '#ffcf33' : strokeColor}
              stroke={isHighlighted ? '#111111' : 'none'}
              strokeWidth={isHighlighted ? 1.8 : 0}
            />
          );
        })}

        {/* Min/Max labels */}
        <text x={padLeft} y={11} fontSize="10" fontWeight="700" fontFamily="'Plus Jakarta Sans', sans-serif" fill="currentColor" opacity="0.7">
          {isBit ? 'HIGH (1)' : `max ${formatCompactNumber(rawMax)}${item.unit ? ` ${item.unit}` : ''}${isFlat ? ' (flat)' : ''}`}
        </text>
        <text x={padLeft} y={h - 4} fontSize="10" fontWeight="700" fontFamily="'Plus Jakarta Sans', sans-serif" fill="currentColor" opacity="0.7">
          {isBit ? 'LOW (0)' : `min ${formatCompactNumber(rawMin)}${item.unit ? ` ${item.unit}` : ''}`}
        </text>

        {/* Active / hover readout on top right */}
        <text
          x={w - padRight}
          y={11}
          textAnchor="end"
          fontSize="10"
          fontWeight="800"
          fontFamily="'Plus Jakarta Sans', sans-serif"
          fill={strokeColor}
        >
          {isBit ? (activePt.val ? 'ON (1)' : 'OFF (0)') : `${formatCompactNumber(activePt.val)}${item.unit ? ` ${item.unit}` : ''}`}{' '}
          · {formatTimeClock(activePt.ts).slice(0, 8)}
        </text>

        {/* Right footer: sample count + hex word */}
        <text
          x={w - padRight}
          y={h - 4}
          textAnchor="end"
          fontSize="9.5"
          fontWeight="700"
          fontFamily="'JetBrains Mono', monospace"
          fill="currentColor"
          opacity="0.58"
        >
          {pts.length} pts · {formatHexWord(activePt.raw)}
        </text>
      </svg>
    </div>
  );
}
