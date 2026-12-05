import { useState } from "react";
import { formatINR } from "../../utils/financeService";

export function BarTrendChart({
  data = [],
  labelKey = "label",
  series = [{ key: "revenue", label: "Revenue", color: "#4f46e5" }],
  height = 220,
  emptyMessage = "No transaction data in selected period",
}) {
  const [hoverIdx, setHoverIdx] = useState(null);

  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div
        style={{
          height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "#94a3b8",
          fontSize: "13px",
          backgroundColor: "#f8fafc",
          borderRadius: "10px",
          border: "1px dashed #e2e8f0",
        }}
      >
        <span style={{ fontSize: "24px", marginBottom: "6px" }}>📊</span>
        <span>{emptyMessage}</span>
      </div>
    );
  }

  const slice = data.slice(-14);
  const maxVal = Math.max(
    1,
    ...slice.flatMap((d) => series.map((s) => Math.max(0, Number(d[s.key] || 0))))
  );

  const svgWidth = Math.max(460, slice.length * 46);
  const padL = 14;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const chartW = svgWidth - padL - padR;
  const chartH = height - padT - padB;
  const groupW = chartW / slice.length;
  const barW = Math.min(22, Math.max(8, (groupW - 10) / Math.max(1, series.length)));

  return (
    <div style={{ position: "relative", width: "100%", overflowX: "auto" }}>
      {/* Legend */}
      <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", marginBottom: "8px", fontSize: "11.5px" }}>
        {series.map((s) => (
          <div key={s.key} style={{ display: "flex", alignItems: "center", gap: "6px", color: "#475569", fontWeight: "700" }}>
            <span style={{ width: "10px", height: "10px", borderRadius: "3px", backgroundColor: s.color, display: "inline-block" }} />
            <span>{s.label}</span>
          </div>
        ))}
      </div>

      <svg
        viewBox={`0 0 ${svgWidth} ${height}`}
        style={{ width: "100%", minWidth: "360px", height: `${height}px`, display: "block" }}
      >
        {/* Grid lines */}
        {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
          const y = padT + chartH * (1 - t);
          return (
            <line
              key={i}
              x1={padL}
              x2={svgWidth - padR}
              y1={y}
              y2={y}
              stroke="#e2e8f0"
              strokeDasharray={t === 0 ? undefined : "3 3"}
              strokeWidth="1"
            />
          );
        })}

        {slice.map((row, idx) => {
          const groupX = padL + idx * groupW;
          const totalBarsW = series.length * barW + (series.length - 1) * 3;
          const startX = groupX + (groupW - totalBarsW) / 2;
          const isHovered = hoverIdx === idx;

          return (
            <g
              key={idx}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              {isHovered && (
                <rect
                  x={groupX + 2}
                  y={padT}
                  width={Math.max(10, groupW - 4)}
                  height={chartH}
                  rx="6"
                  fill="#f1f5f9"
                />
              )}

              {series.map((s, sIdx) => {
                const val = Math.max(0, Number(row[s.key] || 0));
                const h = (val / maxVal) * chartH;
                const x = startX + sIdx * (barW + 3);
                const y = padT + chartH - h;
                return (
                  <rect
                    key={s.key}
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(val > 0 ? 3 : 0, h)}
                    rx="4"
                    fill={s.color}
                    opacity={hoverIdx === null || isHovered ? 1 : 0.65}
                  />
                );
              })}

              <text
                x={groupX + groupW / 2}
                y={height - 10}
                textAnchor="middle"
                fontSize="10"
                fontWeight="600"
                fill="#64748b"
              >
                {String(row[labelKey] || "").slice(0, 10)}
              </text>
            </g>
          );
        })}
      </svg>

      {hoverIdx !== null && slice[hoverIdx] && (
        <div
          style={{
            marginTop: "6px",
            padding: "8px 12px",
            backgroundColor: "#0f172a",
            color: "#ffffff",
            borderRadius: "8px",
            fontSize: "12px",
            display: "flex",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <strong>{slice[hoverIdx][labelKey]}</strong>
          <div style={{ display: "flex", gap: "14px", flexWrap: "wrap" }}>
            {series.map((s) => (
              <span key={s.key}>
                {s.label}: <strong>{formatINR(slice[hoverIdx][s.key] || 0)}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function HorizontalBreakdownChart({
  items = [], // [{ label, value, color }]
  emptyMessage = "No data available",
}) {
  if (!items || items.length === 0) {
    return (
      <div
        style={{
          padding: "32px 16px",
          textAlign: "center",
          color: "#94a3b8",
          fontSize: "13px",
          backgroundColor: "#f8fafc",
          borderRadius: "10px",
          border: "1px dashed #e2e8f0",
        }}
      >
        {emptyMessage}
      </div>
    );
  }

  const total = items.reduce((s, it) => s + Math.max(0, Number(it.value || 0)), 0);
  const maxVal = Math.max(1, ...items.map((it) => Number(it.value || 0)));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "11px" }}>
      {items.map((it, idx) => {
        const val = Math.max(0, Number(it.value || 0));
        const pctWidth = Math.min(100, (val / maxVal) * 100);
        const share = total > 0 ? ((val / total) * 100).toFixed(1) : "0.0";
        return (
          <div key={it.label || idx}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: "4px" }}>
              <span style={{ fontWeight: "700", color: "#1e293b" }}>{it.label}</span>
              <span style={{ fontWeight: "700", color: "#475569" }}>
                {formatINR(val)} <span style={{ color: "#94a3b8", fontWeight: "600" }}>({share}%)</span>
              </span>
            </div>
            <div style={{ height: "8px", backgroundColor: "#f1f5f9", borderRadius: "999px", overflow: "hidden" }}>
              <div
                style={{
                  width: `${pctWidth}%`,
                  height: "100%",
                  backgroundColor: it.color || "#4f46e5",
                  borderRadius: "999px",
                  transition: "width 0.3s ease",
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PaymentDonutChart({ paymentMethodTotals = {} }) {
  const segments = [
    { key: "cash", label: "Cash", color: "#16a34a", value: Number(paymentMethodTotals.cash || 0) },
    { key: "upi", label: "UPI / QR", color: "#4f46e5", value: Number(paymentMethodTotals.upi || 0) },
    { key: "card", label: "Card", color: "#0284c7", value: Number(paymentMethodTotals.card || 0) },
    { key: "bank", label: "Bank / Online", color: "#0d9488", value: Number(paymentMethodTotals.bank || 0) },
    { key: "credit", label: "Credit / Khata", color: "#f59e0b", value: Number(paymentMethodTotals.credit || 0) },
  ].filter((s) => s.value > 0);

  const total = segments.reduce((s, seg) => s + seg.value, 0);

  if (total <= 0) {
    return (
      <div
        style={{
          padding: "32px 16px",
          textAlign: "center",
          color: "#94a3b8",
          fontSize: "13px",
          backgroundColor: "#f8fafc",
          borderRadius: "10px",
          border: "1px dashed #e2e8f0",
        }}
      >
        No payment collections in selected period
      </div>
    );
  }

  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "20px", flexWrap: "wrap" }}>
      <svg width="144" height="144" viewBox="0 0 144 144" style={{ flexShrink: 0 }}>
        <circle cx="72" cy="72" r={radius} fill="none" stroke="#f1f5f9" strokeWidth="20" />
        {segments.map((seg) => {
          const frac = seg.value / total;
          const dash = frac * circumference;
          const curOffset = offset;
          offset += dash;
          return (
            <circle
              key={seg.key}
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth="20"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-curOffset}
              transform="rotate(-90 72 72)"
            />
          );
        })}
        <text x="72" y="68" textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">
          COLLECTED
        </text>
        <text x="72" y="84" textAnchor="middle" fontSize="12" fontWeight="800" fill="#0f172a">
          {total >= 100000 ? `₹${(total / 100000).toFixed(1)}L` : `₹${Math.round(total).toLocaleString("en-IN")}`}
        </text>
      </svg>

      <div style={{ flex: 1, minWidth: "160px", display: "flex", flexDirection: "column", gap: "8px" }}>
        {segments.map((seg) => (
          <div key={seg.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12.5px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ width: "10px", height: "10px", borderRadius: "50%", backgroundColor: seg.color }} />
              <span style={{ fontWeight: "700", color: "#334155" }}>{seg.label}</span>
            </div>
            <span style={{ fontWeight: "800", color: "#0f172a" }}>
              {formatINR(seg.value)}{" "}
              <span style={{ color: "#94a3b8", fontWeight: "600", fontSize: "11px" }}>
                ({((seg.value / total) * 100).toFixed(0)}%)
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LineTrendChart({
  data = [],
  xKey = "date",
  yKey = "revenue",
  color = "#4f46e5",
  height = 220,
  emptyMessage = "No transaction data in selected period",
  valueFormatter = (value) => formatINR(value),
}) {
  if (!Array.isArray(data) || data.length === 0) {
    return (
      <div
        style={{
          height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          color: "#94a3b8",
          fontSize: "13px",
          backgroundColor: "#f8fafc",
          borderRadius: "10px",
          border: "1px dashed #e2e8f0",
        }}
      >
        <span>{emptyMessage}</span>
      </div>
    );
  }

  const points = data.slice(-16);
  const values = points.map((row) => Number(row[yKey] || 0));
  const maxVal = Math.max(1, ...values.map((value) => Math.max(0, value)));
  const minVal = Math.min(0, ...values);
  const range = Math.max(1, maxVal - minVal);
  const width = Math.max(480, points.length * 54);
  const padL = 18;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const chartW = width - padL - padR;
  const chartH = height - padT - padB;
  const step = points.length > 1 ? chartW / (points.length - 1) : 0;

  const coords = points.map((row, index) => {
    const value = Number(row[yKey] || 0);
    const x = padL + index * step;
    const y = padT + chartH - ((value - minVal) / range) * chartH;
    return { x, y, value, row };
  });

  const line = coords.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${padL},${padT + chartH} ${line} ${padL + chartW},${padT + chartH}`;

  return (
    <div style={{ width: "100%", overflowX: "auto" }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", minWidth: "360px", height: `${height}px`, display: "block" }}
      >
        <defs>
          <linearGradient id={`finance-line-${yKey}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((tick, index) => {
          const y = padT + chartH * (1 - tick);
          return (
            <line
              key={index}
              x1={padL}
              x2={width - padR}
              y1={y}
              y2={y}
              stroke="#e2e8f0"
              strokeDasharray={tick === 0 ? undefined : "3 3"}
              strokeWidth="1"
            />
          );
        })}

        <polygon points={area} fill={`url(#finance-line-${yKey})`} />
        <polyline
          points={line}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {coords.map((point, index) => (
          <g key={index}>
            <circle cx={point.x} cy={point.y} r="4" fill="#ffffff" stroke={color} strokeWidth="2.5" />
            <text
              x={point.x}
              y={height - 10}
              textAnchor="middle"
              fontSize="10"
              fontWeight="600"
              fill="#64748b"
            >
              {String(point.row[xKey] || "").slice(-5)}
            </text>
            <title>{`${point.row[xKey]}: ${valueFormatter(point.value)}`}</title>
          </g>
        ))}
      </svg>
    </div>
  );
}
