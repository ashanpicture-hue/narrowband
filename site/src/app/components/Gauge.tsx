interface GaugeProps {
  value: number;
  color?: string;
  showLabels?: boolean;
  min?: string | number;
  max?: string | number;
}

const TICKS = 40;

export default function Gauge({ value, color = "#ef4d23", showLabels, min, max }: GaugeProps) {
  const active = Math.round((value / 100) * TICKS);
  const r = 80;
  return (
    <div className="mx-auto w-full max-w-[260px]">
      <svg viewBox="0 0 200 120" className="block w-full" role="img" aria-label={`${value}%`}>
        {Array.from({ length: TICKS }, (_, i) => {
          const a = Math.PI + (i / (TICKS - 1)) * Math.PI;
          const c = Math.cos(a);
          const s = Math.sin(a);
          return (
            <line
              key={i}
              x1={100 + c * (r - 10)}
              y1={100 + s * (r - 10)}
              x2={100 + c * r}
              y2={100 + s * r}
              stroke={i < active ? color : "#d4d4d8"}
              strokeWidth={2.5}
              strokeLinecap="round"
            />
          );
        })}
        <text x={100} y={105} textAnchor="middle" fontSize={22} fontWeight={600} fill="#171717" style={{ fontVariantNumeric: "tabular-nums" }}>
          {value}%
        </text>
      </svg>
      {showLabels && (
        <div className="flex justify-between text-[11px] text-neutral-500 tabular-nums">
          <span>{min}</span>
          <span>{max}</span>
        </div>
      )}
    </div>
  );
}
