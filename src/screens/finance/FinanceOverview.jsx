import { formatINR } from "../../utils/financeService";
import { financeStyles } from "./financeStyles";
import { BarTrendChart, HorizontalBreakdownChart, PaymentDonutChart } from "./FinanceCharts";

const EXPENSE_CAT_COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#6366f1",
  "#64748b",
];

export default function FinanceOverview({
  snapshot,
  budgetsEvaluated = [],
  onNavigateTab,
  loading = false,
}) {
  const k = snapshot?.kpis || {};
  const exceededBudgets = budgetsEvaluated.filter((b) => b.isExceeded || b.isWarning);

  const kpiCards = [
    {
      label: "Total Revenue",
      value: formatINR(k.totalRevenue),
      sub: `Net Sales ${formatINR(k.netSales)} + Other ${formatINR(k.otherIncomeTotal)}`,
      accent: "#4f46e5",
      icon: "📈",
      onClick: () => onNavigateTab("income"),
    },
    {
      label: "Total Expenses",
      value: formatINR(k.totalOperatingExpenses),
      sub: `${k.pendingExpensesCount || 0} pending approval (${formatINR(k.pendingExpensesTotal)})`,
      accent: "#dc2626",
      icon: "💸",
      onClick: () => onNavigateTab("expenses"),
    },
    {
      label: "Gross Profit",
      value: formatINR(k.grossProfit),
      sub: `COGS ${formatINR(k.cogsTotal)} • ${k.completedOrdersCount || 0} bills`,
      accent: "#0284c7",
      icon: "📊",
      onClick: () => onNavigateTab("pnl"),
    },
    {
      label: "Net Profit",
      value: formatINR(k.netProfit),
      sub: `Margin: ${Number(k.profitMarginPercent || 0).toFixed(1)}%`,
      accent: k.netProfit >= 0 ? "#16a34a" : "#dc2626",
      icon: k.netProfit >= 0 ? "🏆" : "⚠️",
      onClick: () => onNavigateTab("pnl"),
    },
    {
      label: "Cash in Hand",
      value: formatINR(k.cashInHand),
      sub: `${k.openDiscrepanciesCount || 0} cash mismatch alert(s)`,
      accent: "#15803d",
      icon: "💵",
      onClick: () => onNavigateTab("cash_bank"),
    },
    {
      label: "Bank Balance",
      value: formatINR(k.bankBalance),
      sub: `${snapshot?.bankAccountsWithBalance?.length || 0} active bank account(s)`,
      accent: "#0d9488",
      icon: "🏦",
      onClick: () => onNavigateTab("cash_bank"),
    },
    {
      label: "Accounts Receivable",
      value: formatINR(k.accountsReceivable),
      sub: `${snapshot?.receivableCustomers?.length || 0} customer(s) due`,
      accent: "#d97706",
      icon: "📥",
      onClick: () => onNavigateTab("ar_ap"),
    },
    {
      label: "Accounts Payable",
      value: formatINR(k.accountsPayable),
      sub: `${k.pendingSupplierApprovals || 0} supplier payment(s) pending`,
      accent: "#be123c",
      icon: "📤",
      onClick: () => onNavigateTab("purchases"),
    },
  ];

  const expenseBreakdownItems = Object.entries(snapshot?.expensesByCategory || {})
    .map(([label, value], idx) => ({
      label,
      value,
      color: EXPENSE_CAT_COLORS[idx % EXPENSE_CAT_COLORS.length],
    }))
    .sort((a, b) => b.value - a.value);

  const terminalChartData = (snapshot?.byTerminal || []).map((t) => ({
    label: t.terminalCode || t.terminalName,
    revenue: t.netSales,
    expenses: t.operatingExpenses,
    netProfit: Math.max(0, t.netProfit),
  }));

  if (loading) {
    return (
      <div style={financeStyles.pageWrap}>
        <div style={financeStyles.kpiGrid}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              style={{
                ...financeStyles.kpiCard,
                height: "96px",
                background: "linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)",
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div style={financeStyles.pageWrap}>
      {/* Action Queue Alerts */}
      {(k.pendingExpensesCount > 0 ||
        k.pendingSupplierApprovals > 0 ||
        k.openDiscrepanciesCount > 0 ||
        exceededBudgets.length > 0) && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "10px",
          }}
        >
          {k.pendingExpensesCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab("expenses")}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1.5px solid #fde68a",
                backgroundColor: "#fffbeb",
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: "800", color: "#b45309" }}>
                ⏳ {k.pendingExpensesCount} Expense Request(s) Pending
              </div>
              <div style={{ fontSize: "11.5px", color: "#92400e", marginTop: "2px" }}>
                Total {formatINR(k.pendingExpensesTotal)} awaiting review →
              </div>
            </button>
          )}

          {k.pendingSupplierApprovals > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab("purchases")}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1.5px solid #fed7aa",
                backgroundColor: "#fff7ed",
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: "800", color: "#c2410c" }}>
                💳 {k.pendingSupplierApprovals} Supplier Payment(s) Awaiting Approval
              </div>
              <div style={{ fontSize: "11.5px", color: "#9a3412", marginTop: "2px" }}>
                Review &amp; approve supplier payouts →
              </div>
            </button>
          )}

          {k.openDiscrepanciesCount > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab("cash_bank")}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1.5px solid #fecaca",
                backgroundColor: "#fef2f2",
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: "800", color: "#b91c1c" }}>
                ⚠️ {k.openDiscrepanciesCount} Cash Reconciliation Mismatch(es)
              </div>
              <div style={{ fontSize: "11.5px", color: "#991b1b", marginTop: "2px" }}>
                Inspect expected vs actual cash drawer →
              </div>
            </button>
          )}

          {exceededBudgets.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigateTab("budgets")}
              style={{
                textAlign: "left",
                padding: "12px 14px",
                borderRadius: "12px",
                border: "1.5px solid #ddd6fe",
                backgroundColor: "#f5f3ff",
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: "12px", fontWeight: "800", color: "#6d28d9" }}>
                📉 {exceededBudgets.length} Budget Threshold Alert(s)
              </div>
              <div style={{ fontSize: "11.5px", color: "#5b21b6", marginTop: "2px" }}>
                Review overspending alerts →
              </div>
            </button>
          )}
        </div>
      )}

      {/* 8 KPI Cards */}
      <div style={financeStyles.kpiGrid}>
        {kpiCards.map((card) => (
          <div
            key={card.label}
            onClick={card.onClick}
            style={{
              ...financeStyles.kpiCard,
              borderTop: `3px solid ${card.accent}`,
              cursor: "pointer",
            }}
          >
            <div style={financeStyles.kpiLabel}>
              <span>{card.label}</span>
              <span style={{ fontSize: "16px" }}>{card.icon}</span>
            </div>
            <div style={{ ...financeStyles.kpiValue, color: card.label === "Net Profit" && k.netProfit < 0 ? "#dc2626" : "#0f172a" }}>
              {card.value}
            </div>
            <div style={financeStyles.kpiSub}>{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Analytics Row 1: Daily Revenue & Monthly Revenue */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>📅 Daily Revenue Trend</h3>
            <span style={{ fontSize: "11.5px", color: "#64748b" }}>Last 14 active days</span>
          </div>
          <BarTrendChart
            data={(snapshot?.dailySeries || []).map((d) => ({ ...d, label: d.date.slice(5) }))}
            labelKey="label"
            series={[{ key: "revenue", label: "Daily Revenue", color: "#4f46e5" }]}
          />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>🗓️ Monthly Revenue Trend</h3>
            <span style={{ fontSize: "11.5px", color: "#64748b" }}>Month-by-month</span>
          </div>
          <BarTrendChart
            data={(snapshot?.monthlySeries || []).map((m) => ({ ...m, label: m.month }))}
            labelKey="label"
            series={[{ key: "revenue", label: "Monthly Revenue", color: "#0284c7" }]}
          />
        </div>
      </div>

      {/* Analytics Row 2: Profit & Loss Chart & Cash Flow Chart */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>⚖️ Profit &amp; Loss Comparison</h3>
            <span style={{ fontSize: "11.5px", color: "#64748b" }}>Revenue vs Approved Expenses</span>
          </div>
          <BarTrendChart
            data={(snapshot?.dailySeries || []).map((d) => ({ ...d, label: d.date.slice(5) }))}
            labelKey="label"
            series={[
              { key: "revenue", label: "Revenue", color: "#16a34a" },
              { key: "expenses", label: "Expenses", color: "#ef4444" },
            ]}
          />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>💧 Cash Flow Analysis</h3>
            <span style={{ fontSize: "11.5px", color: "#64748b" }}>Cash In vs Cash Out</span>
          </div>
          <BarTrendChart
            data={(snapshot?.dailySeries || []).map((d) => ({ ...d, label: d.date.slice(5) }))}
            labelKey="label"
            series={[
              { key: "cashIn", label: "Cash Inflow", color: "#0d9488" },
              { key: "cashOut", label: "Cash Outflow", color: "#f97316" },
            ]}
          />
        </div>
      </div>

      {/* Analytics Row 3: Expense Analysis, Payment Methods, Terminal Performance */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "16px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>🧾 Expense Analysis (Approved)</h3>
            <button type="button" onClick={() => onNavigateTab("expenses")} style={{ ...financeStyles.secondaryBtn, padding: "4px 10px", fontSize: "11.5px" }}>
              Manage →
            </button>
          </div>
          <HorizontalBreakdownChart
            items={expenseBreakdownItems}
            emptyMessage="No approved expenses in this period"
          />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>💳 Payment Method Analysis</h3>
            <span style={{ fontSize: "11.5px", color: "#64748b" }}>POS &amp; Shopping</span>
          </div>
          <PaymentDonutChart paymentMethodTotals={snapshot?.paymentMethodTotals} />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>🖥️ Terminal-Wise Performance</h3>
            <button type="button" onClick={() => onNavigateTab("pnl")} style={{ ...financeStyles.secondaryBtn, padding: "4px 10px", fontSize: "11.5px" }}>
              Compare →
            </button>
          </div>
          <BarTrendChart
            data={terminalChartData}
            labelKey="label"
            series={[
              { key: "revenue", label: "Net Sales", color: "#4f46e5" },
              { key: "netProfit", label: "Net Profit", color: "#16a34a" },
            ]}
            emptyMessage="No terminal transactions yet"
          />
        </div>
      </div>
    </div>
  );
}
