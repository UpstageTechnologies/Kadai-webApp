import { useState } from "react";
import PosTerminalBar from "../components/PosTerminalBar";
import { SalesControls } from "../components/PosProductCatalog";

const salesIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a4.5 4.5 0 0 0 0-9" />
  </svg>
);

const ordersIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="4" width="14" height="16" rx="2" />
    <path d="M9 4a2 2 0 0 1 4 0" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);

const customersIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const averageOrderIcon = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
    <line x1="3" y1="6" x2="21" y2="6" />
    <path d="M16 10a4 4 0 0 1-8 0" />
  </svg>
);

const financeIncomeIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#0d9488" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="1" x2="12" y2="23" />
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
  </svg>
);

const financeExpenseIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#e11d48" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <line x1="2" y1="10" x2="22" y2="10" />
  </svg>
);

const financeBalanceIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 21h18" />
    <path d="M3 10h18" />
    <path d="M5 6l7-3 7 3" />
    <path d="M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
  </svg>
);

const staffPresentIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <polyline points="17 11 19 13 23 9" />
  </svg>
);

const staffAbsentIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </svg>
);

const staffTotalIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const branchActiveIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    <polyline points="9 22 9 12 15 12 15 22" />
  </svg>
);

const branchCountIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="2" width="16" height="20" rx="2" />
    <path d="M9 22v-4h6v4" />
    <path d="M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01" />
  </svg>
);

const branchTerminalIcon = (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

function formatCompactCurrency(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return "₹0";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  if (abs >= 10000000) {
    return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  }
  if (abs >= 100000) {
    return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  }
  const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.005;
  return `${sign}₹${abs.toLocaleString("en-IN", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

function formatPct(value) {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return "0%";
  const rounded = Math.round(num * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function StatCard({ icon, title, hint, value, growth }) {
  return (
    <div style={styles.statCard}>
      <div style={styles.statCardHeader}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", minWidth: 0 }}>
          <div style={styles.statCardIconCircle}>{icon}</div>
          <span style={styles.statCardTitle}>{title}</span>
        </div>
        <span style={styles.statCardThreeDots} title={hint}>⋮</span>
      </div>
      <div style={styles.statCardValue}>{value}</div>
      <div style={styles.statCardSubtext}>
        <span style={styles.statCardArrowUp}>↑</span> {growth}
      </div>
    </div>
  );
}

function SegmentedDonut({ segments = [], centerLabel, centerValue, centerColor = "#0f172a" }) {
  const size = 110;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 40;
  const strokeWidth = 13;
  const circumference = 2 * Math.PI * radius;

  const positiveSegments = segments.filter((s) => Number(s.value || 0) > 0);
  const total = positiveSegments.reduce((sum, s) => sum + Number(s.value || 0), 0);
  const gapLen = positiveSegments.length > 1 ? 3 : 0;

  let cumulative = 0;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill="none"
        stroke="#f1f5f9"
        strokeWidth={strokeWidth}
      />
      {total > 0 &&
        positiveSegments.map((seg) => {
          const frac = Number(seg.value) / total;
          const rawArc = frac * circumference;
          const drawArc = Math.max(2, rawArc - gapLen);
          const offset = cumulative;
          cumulative += rawArc;

          return (
            <circle
              key={seg.key || seg.label}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${drawArc} ${circumference - drawArc}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          );
        })}
      <text
        x={cx}
        y={cy - 6}
        textAnchor="middle"
        fontSize="10"
        fontWeight="600"
        fill="#94a3b8"
      >
        {centerLabel}
      </text>
      <text
        x={cx}
        y={cy + 13}
        textAnchor="middle"
        fontSize="16"
        fontWeight="800"
        fill={centerColor}
      >
        {centerValue}
      </text>
    </svg>
  );
}

function DonutPercentageCard({
  title,
  centerLabel,
  centerValue,
  centerColor = "#0f172a",
  accentColor = "#0d9488",
  segments = [],
  onClick,
}) {
  const [hovered, setHovered] = useState(false);

  const handleKeyDown = (e) => {
    if (onClick && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...styles.moduleCard,
        cursor: onClick ? "pointer" : "default",
        borderColor: hovered && onClick ? accentColor : "#e2e8f0",
        boxShadow:
          hovered && onClick
            ? "0 10px 24px -6px rgba(15, 23, 42, 0.08), 0 4px 10px -2px rgba(15, 23, 42, 0.04)"
            : styles.moduleCard.boxShadow,
        transform: hovered && onClick ? "translateY(-2px)" : "translateY(0)",
      }}
    >
      <div style={styles.moduleCardHeader}>
        <h3 style={styles.moduleCardTitle}>{title}</h3>
        {onClick && (
          <span
            style={{
              ...styles.cardArrow,
              color: hovered ? accentColor : "#cbd5e1",
              transform: hovered ? "translateX(2px)" : "translateX(0)",
            }}
          >
            →
          </span>
        )}
      </div>

      <div style={styles.donutBody}>
        <SegmentedDonut
          segments={segments}
          centerLabel={centerLabel}
          centerValue={centerValue}
          centerColor={centerColor}
        />

        <div style={styles.legendGrid}>
          {segments.map((seg) => (
            <div key={seg.key || seg.label} style={styles.legendItem}>
              <div style={styles.legendLabelRow}>
                <span style={{ ...styles.legendDot, backgroundColor: seg.color }} />
                <span style={styles.legendLabel}>{seg.label}</span>
              </div>
              <div style={styles.legendValue}>{seg.displayValue}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SummaryModuleCard({
  title,
  accentColor = "#0d9488",
  rows = [],
  onClick,
}) {
  const [hovered, setHovered] = useState(false);

  const handleKeyDown = (e) => {
    if (onClick && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        ...styles.moduleCard,
        cursor: onClick ? "pointer" : "default",
        borderColor: hovered && onClick ? accentColor : "#e2e8f0",
        boxShadow:
          hovered && onClick
            ? "0 10px 24px -6px rgba(15, 23, 42, 0.08), 0 4px 10px -2px rgba(15, 23, 42, 0.04)"
            : styles.moduleCard.boxShadow,
        transform: hovered && onClick ? "translateY(-2px)" : "translateY(0)",
      }}
    >
      <div style={styles.moduleCardHeader}>
        <h3 style={styles.moduleCardTitle}>{title}</h3>
        {onClick && (
          <span
            style={{
              ...styles.cardArrow,
              color: hovered ? accentColor : "#cbd5e1",
              transform: hovered ? "translateX(2px)" : "translateX(0)",
            }}
          >
            →
          </span>
        )}
      </div>

      <div style={styles.summaryRowsList}>
        {rows.map((row) => (
          <div key={row.label} style={styles.summaryRow}>
            <div style={{ ...styles.summaryIconCircle, backgroundColor: row.iconBg }}>
              {row.icon}
            </div>
            <div style={styles.summaryRowText}>
              <span style={styles.summaryRowLabel}>{row.label}</span>
              <span style={styles.summaryRowValue}>{row.value}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardOverview({
  shopId,
  storeName,
  isStaff,
  staffId,
  staffName,
  floors = [],
  terminals = [],
  terminalsLoaded = false,
  activeTerminal,
  activeSession,
  onSelectTerminal,
  onSessionOpened,
  onSessionClosed,
  onOpenTerminalManagement,
  statTotalSalesText,
  statOrdersText,
  statCustomersText,
  statAvgOrderText,
  statSalesGrowth,
  statOrdersGrowth,
  statCustomersGrowth,
  statAvgGrowth,
  showPnlButton,
  statsTimeframe,
  onOpenPnl,
  onSelectTimeframe,
  dashboardMetrics = {},
  onOpenSales,
  onOpenPurchases,
  onOpenProfitLoss,
  onOpenWaste,
  onOpenFinance,
  onOpenStaff,
  onOpenBranches,
}) {
  const salesMetric = dashboardMetrics.sales || {};
  const purchaseMetric = dashboardMetrics.purchase || {};
  const pnlMetric = dashboardMetrics.profitLoss || {};
  const wasteMetric = dashboardMetrics.waste || {};
  const financeMetric = dashboardMetrics.finance || {};
  const staffMetric = dashboardMetrics.staff || {};
  const branchMetric = dashboardMetrics.branches || {};

  const salesTotal = Number(salesMetric.total || 0);
  const purchaseTotal = Number(purchaseMetric.total || 0);
  const turnoverTotal = salesTotal + purchaseTotal;

  const salesRatioPct = turnoverTotal > 0 ? (salesTotal / turnoverTotal) * 100 : 0;
  const purchaseRatioPct = turnoverTotal > 0 ? (purchaseTotal / turnoverTotal) * 100 : 0;

  const salesSegments = [
    {
      key: "cash",
      label: "Cash",
      color: "#10b981",
      value: Number(salesMetric.cash || 0),
      displayValue: formatCompactCurrency(salesMetric.cash || 0),
    },
    {
      key: "upi",
      label: "UPI",
      color: "#0ea5e9",
      value: Number(salesMetric.upi || 0),
      displayValue: formatCompactCurrency(salesMetric.upi || 0),
    },
    {
      key: "other",
      label: "Card",
      color: "#6366f1",
      value: Number(salesMetric.other || 0),
      displayValue: formatCompactCurrency(salesMetric.other || 0),
    },
  ];

  const purchaseSegments = [
    {
      key: "cash",
      label: "Cash",
      color: "#0d9488",
      value: Number(purchaseMetric.cash || 0),
      displayValue: formatCompactCurrency(purchaseMetric.cash || 0),
    },
    {
      key: "upi_bank",
      label: "Bank",
      color: "#3b82f6",
      value: Number(purchaseMetric.upiBank || 0),
      displayValue: formatCompactCurrency(purchaseMetric.upiBank || 0),
    },
    {
      key: "credit",
      label: "Credit",
      color: "#f59e0b",
      value: Number(purchaseMetric.credit || 0),
      displayValue: formatCompactCurrency(purchaseMetric.credit || 0),
    },
  ];

  const pnlNetProfit = Number(pnlMetric.netProfit || 0);
  const pnlCogs = Number(pnlMetric.cogs || 0);
  const pnlWaste = Number(pnlMetric.wasteLoss || 0);
  const pnlMarginPct = Number(pnlMetric.profitMarginPct || 0);

  const pnlSegments = [
    {
      key: "net_profit",
      label: pnlNetProfit < 0 ? "Loss" : "Profit",
      color: pnlNetProfit < 0 ? "#dc2626" : "#10b981",
      value: Math.max(0, pnlNetProfit),
      displayValue: formatCompactCurrency(pnlNetProfit),
    },
    {
      key: "cogs",
      label: "Cost",
      color: "#f59e0b",
      value: pnlCogs,
      displayValue: formatCompactCurrency(pnlCogs),
    },
    {
      key: "waste",
      label: "Waste",
      color: "#ef4444",
      value: pnlWaste,
      displayValue: formatCompactCurrency(pnlWaste),
    },
  ];

  const wasteImpactPct = Number(wasteMetric.impactPct || 0);
  const wasteSegments = [
    {
      key: "expired",
      label: "Expired",
      color: "#ef4444",
      value: Number(wasteMetric.expired || 0),
      displayValue: formatCompactCurrency(wasteMetric.expired || 0),
    },
    {
      key: "spoilage",
      label: "Spoilage",
      color: "#f59e0b",
      value: Number(wasteMetric.spoilage || 0),
      displayValue: formatCompactCurrency(wasteMetric.spoilage || 0),
    },
    {
      key: "other",
      label: "Other",
      color: "#8b5cf6",
      value: Number(wasteMetric.other || 0),
      displayValue: formatCompactCurrency(wasteMetric.other || 0),
    },
  ];

  return (
    <div style={styles.page}>
      <div style={styles.pageHeader}>
        <div>
          <h2 style={styles.pageTitle}>Dashboard</h2>
          <p style={styles.pageSubtitle}>Terminal session and live sales overview</p>
        </div>
      </div>

      <div style={styles.terminalHost}>
        <PosTerminalBar
          shopId={shopId}
          storeName={storeName}
          isStaff={isStaff}
          staffId={staffId}
          staffName={staffName}
          floors={floors}
          terminals={terminals}
          terminalsLoaded={terminalsLoaded}
          activeTerminal={activeTerminal}
          activeSession={activeSession}
          onSelectTerminal={onSelectTerminal}
          onSessionOpened={onSessionOpened}
          onSessionClosed={onSessionClosed}
          onOpenTerminalManagement={onOpenTerminalManagement}
        />
      </div>

      <div style={styles.statsSection}>
        <div style={styles.cardsGrid}>
          <StatCard
            icon={salesIcon}
            title="Total Sales"
            hint="Total revenue from sales"
            value={statTotalSalesText}
            growth={statSalesGrowth}
          />
          <StatCard
            icon={ordersIcon}
            title="Orders"
            hint="Total number of orders"
            value={statOrdersText}
            growth={statOrdersGrowth}
          />
          <StatCard
            icon={customersIcon}
            title="Customers"
            hint="Total unique customers"
            value={statCustomersText}
            growth={statCustomersGrowth}
          />
          <StatCard
            icon={averageOrderIcon}
            title="Avg. Order Value"
            hint="Average sale value per order"
            value={statAvgOrderText}
            growth={statAvgGrowth}
          />
        </div>
      </div>

      <div style={styles.controlsRow}>
        <SalesControls
          showPnlButton={showPnlButton}
          statsTimeframe={statsTimeframe}
          onOpenPnl={onOpenPnl}
          onSelectTimeframe={onSelectTimeframe}
        />
      </div>

      {/* Analytics Percentage Cards */}
      <div style={styles.analyticsGrid}>
        <DonutPercentageCard
          title="Sales"
          centerLabel="Share"
          centerValue={formatPct(salesRatioPct)}
          accentColor="#0d9488"
          segments={salesSegments}
          onClick={onOpenSales}
        />

        {!isStaff && (
          <>
            <DonutPercentageCard
              title="Purchase"
              centerLabel="Share"
              centerValue={formatPct(purchaseRatioPct)}
              accentColor="#3b82f6"
              segments={purchaseSegments}
              onClick={onOpenPurchases}
            />

            <DonutPercentageCard
              title="Profit & Loss"
              centerLabel="Margin"
              centerValue={formatPct(pnlMarginPct)}
              centerColor={pnlMarginPct < 0 ? "#dc2626" : "#0f172a"}
              accentColor="#10b981"
              segments={pnlSegments}
              onClick={onOpenProfitLoss}
            />

            <DonutPercentageCard
              title="Waste Tracking"
              centerLabel="Rate"
              centerValue={formatPct(wasteImpactPct)}
              centerColor={wasteImpactPct > 5 ? "#dc2626" : "#0f172a"}
              accentColor="#ef4444"
              segments={wasteSegments}
              onClick={onOpenWaste}
            />
          </>
        )}
      </div>

      {/* Management Module Cards */}
      {!isStaff && (
        <div style={styles.managementGrid}>
          <SummaryModuleCard
            title="Finance & Accounting"
            accentColor="#0d9488"
            onClick={onOpenFinance}
            rows={[
              {
                label: "Revenue",
                value: formatCompactCurrency(financeMetric.incomeTotal || 0),
                iconBg: "#ecfdf5",
                icon: financeIncomeIcon,
              },
              {
                label: "Expenses",
                value: formatCompactCurrency(financeMetric.expenseTotal || 0),
                iconBg: "#fff1f2",
                icon: financeExpenseIcon,
              },
              {
                label: "Cash & Bank",
                value: formatCompactCurrency(financeMetric.bankBalanceTotal || 0),
                iconBg: "#eef2ff",
                icon: financeBalanceIcon,
              },
            ]}
          />

          <SummaryModuleCard
            title="Staff & Attendance"
            accentColor="#10b981"
            onClick={onOpenStaff}
            rows={[
              {
                label: "Present Today",
                value: `${staffMetric.presentCount || 0} / ${staffMetric.totalCount || 0}`,
                iconBg: "#ecfdf5",
                icon: staffPresentIcon,
              },
              {
                label: "Absent / Leave",
                value: `${staffMetric.absentOrLeaveCount || 0}`,
                iconBg: "#fffbeb",
                icon: staffAbsentIcon,
              },
              {
                label: "Total Staff",
                value: `${staffMetric.activeCount || 0}`,
                iconBg: "#eef2ff",
                icon: staffTotalIcon,
              },
            ]}
          />

          <SummaryModuleCard
            title="Multi-Store Branches"
            accentColor="#0284c7"
            onClick={onOpenBranches}
            rows={[
              {
                label: "Active Branch",
                value: branchMetric.activeBranchName || "Main Branch",
                iconBg: "#e0f2fe",
                icon: branchActiveIcon,
              },
              {
                label: "Total Branches",
                value: `${branchMetric.totalCount || 1}`,
                iconBg: "#ecfdf5",
                icon: branchCountIcon,
              },
              {
                label: "POS Terminals",
                value: `${branchMetric.terminalsCount || 0}`,
                iconBg: "#f5f3ff",
                icon: branchTerminalIcon,
              },
            ]}
          />
        </div>
      )}
    </div>
  );
}

const styles = {
  page: {
    width: "100%",
    maxWidth: "1400px",
    margin: "0 auto",
    padding: "18px 20px 28px",
    boxSizing: "border-box",
    display: "flex",
    flexDirection: "column",
    gap: "18px",
  },
  pageHeader: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: "12px",
    flexWrap: "wrap",
  },
  pageTitle: {
    margin: 0,
    fontSize: "clamp(20px, 2vw, 24px)",
    fontWeight: "800",
    color: "#0f172a",
    letterSpacing: "-0.4px",
  },
  pageSubtitle: {
    margin: "4px 0 0",
    fontSize: "12.5px",
    color: "#64748b",
    fontWeight: "500",
  },
  terminalHost: {
    width: "100%",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  statsSection: {
    width: "100%",
    boxSizing: "border-box",
  },
  controlsRow: {
    width: "100%",
    display: "flex",
    justifyContent: "flex-end",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
    boxSizing: "border-box",
  },
  cardsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
    gap: "12px",
    width: "100%",
    boxSizing: "border-box",
  },
  statCard: {
    backgroundColor: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: "12px",
    padding: "14px 16px",
    boxShadow: "0 1px 3px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)",
    display: "flex",
    flexDirection: "column",
    boxSizing: "border-box",
    minWidth: 0,
  },
  statCardHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "8px",
  },
  statCardIconCircle: {
    width: "28px",
    height: "28px",
    borderRadius: "50%",
    backgroundColor: "#0d9488",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statCardTitle: {
    fontSize: "11.5px",
    fontWeight: "600",
    color: "#64748b",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardThreeDots: {
    fontSize: "14px",
    color: "#94a3b8",
    cursor: "pointer",
    fontWeight: "800",
    lineHeight: 1,
    padding: "0 2px",
  },
  statCardValue: {
    fontSize: "20px",
    fontWeight: "800",
    color: "#0f172a",
    margin: "0 0 5px 0",
    letterSpacing: "-0.4px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardSubtext: {
    fontSize: "10px",
    fontWeight: "600",
    color: "#10b981",
    display: "flex",
    alignItems: "center",
    gap: "3px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  statCardArrowUp: {
    fontSize: "10.5px",
    fontWeight: "800",
  },
  analyticsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
    gap: "16px",
    width: "100%",
    boxSizing: "border-box",
  },
  managementGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
    gap: "16px",
    width: "100%",
    boxSizing: "border-box",
  },
  moduleCard: {
    backgroundColor: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: "14px",
    padding: "20px 22px",
    boxShadow: "0 1px 3px rgba(15, 23, 42, 0.04)",
    display: "flex",
    flexDirection: "column",
    gap: "18px",
    boxSizing: "border-box",
    minWidth: 0,
    transition: "transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease",
  },
  moduleCardHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
  },
  moduleCardTitle: {
    margin: 0,
    fontSize: "15.5px",
    fontWeight: "700",
    color: "#0f172a",
    letterSpacing: "-0.2px",
  },
  cardArrow: {
    fontSize: "16px",
    fontWeight: "700",
    lineHeight: 1,
    transition: "color 0.18s ease, transform 0.18s ease",
  },
  donutBody: {
    display: "flex",
    alignItems: "center",
    gap: "22px",
  },
  legendGrid: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: "11px",
  },
  legendItem: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    minWidth: 0,
  },
  legendLabelRow: {
    display: "flex",
    alignItems: "center",
    gap: "7px",
  },
  legendDot: {
    width: "7px",
    height: "7px",
    borderRadius: "50%",
    flexShrink: 0,
  },
  legendLabel: {
    fontSize: "12px",
    fontWeight: "500",
    color: "#64748b",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  legendValue: {
    fontSize: "14px",
    fontWeight: "800",
    color: "#0f172a",
    paddingLeft: "14px",
    letterSpacing: "-0.2px",
  },
  summaryRowsList: {
    display: "flex",
    flexDirection: "column",
    gap: "15px",
  },
  summaryRow: {
    display: "flex",
    alignItems: "center",
    gap: "13px",
    minWidth: 0,
  },
  summaryIconCircle: {
    width: "38px",
    height: "38px",
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  summaryRowText: {
    display: "flex",
    flexDirection: "column",
    gap: "1px",
    minWidth: 0,
    flex: 1,
  },
  summaryRowLabel: {
    fontSize: "12px",
    fontWeight: "500",
    color: "#64748b",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  summaryRowValue: {
    fontSize: "15px",
    fontWeight: "800",
    color: "#0f172a",
    letterSpacing: "-0.2px",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
};
