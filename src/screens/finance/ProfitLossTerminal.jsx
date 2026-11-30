import { formatINR } from "../../utils/financeService";
import { financeStyles } from "./financeStyles";
import { BarTrendChart } from "./FinanceCharts";

export default function ProfitLossTerminal({ snapshot }) {
  const k = snapshot?.kpis || {};
  const byTerminal = snapshot?.byTerminal || [];

  const pnlRows = [
    { label: "Total Sales Revenue (Gross, Excl. Cancelled)", amount: k.grossSalesRevenue, type: "credit", note: `${k.completedOrdersCount || 0} completed bill(s)` },
    { label: "Less: Sales Returns & Refunds", amount: -Math.abs(k.salesReturns || 0), type: "debit", note: "Refunded bills / returns" },
    { label: "Less: Discounts & Loyalty Redemptions", amount: -Math.abs(k.discountsTotal || 0), type: "debit", note: "Item & loyalty discounts" },
    { label: "Net Sales", amount: k.netSales, type: "subtotal", note: "Gross Sales - Returns - Discounts" },
    { label: "Less: Cost of Goods Sold (COGS)", amount: -Math.abs(k.cogsTotal || 0), type: "debit", note: "Purchase / recipe making cost of sold items" },
    { label: "Gross Profit", amount: k.grossProfit, type: "subtotal", note: "Net Sales - Cost of Goods Sold" },
    { label: "Add: Other Income", amount: k.otherIncomeTotal, type: "credit", note: "Non-POS recorded income" },
    { label: "Less: Approved Operating Expenses", amount: -Math.abs(k.approvedExpensesTotal || 0), type: "debit", note: "Only approved & paid expenses" },
    ...(k.wasteLossTotal > 0
      ? [{ label: "Less: Waste & Spoilage Loss", amount: -Math.abs(k.wasteLossTotal), type: "debit", note: "Operational shrinkage" }]
      : []),
    {
      label: "Net Profit / (Loss)",
      amount: k.netProfit,
      type: "total",
      note: `Gross Profit + Other Income - Operating Expenses (Margin: ${Number(k.profitMarginPercent || 0).toFixed(2)}%)`,
    },
  ];

  const terminalChartData = byTerminal.map((t) => ({
    label: t.terminalCode || t.terminalName,
    netSales: t.netSales,
    expenses: t.operatingExpenses,
    netProfit: Math.max(0, t.netProfit),
  }));

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>📊 Profit &amp; Loss &amp; Terminal Financial Performance</h2>
          <p style={financeStyles.sectionSub}>
            Accurate P&amp;L excluding cancelled orders &amp; unapproved expenses, with isolated terminal-wise performance
          </p>
        </div>
      </div>

      {/* P&L Statement Card */}
      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <h3 style={financeStyles.cardTitle}>📑 Income Statement (Profit &amp; Loss)</h3>
          <span style={{ fontSize: "12px", color: "#64748b" }}>
            Cancelled Orders Excluded: {formatINR(k.cancelledOrdersAmount || 0)} • Tax Collected: {formatINR(k.taxCollected || 0)}
          </span>
        </div>

        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                <th style={financeStyles.th}>Particulars</th>
                <th style={financeStyles.th}>Accounting Basis</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {pnlRows.map((row, idx) => {
                const isSubtotal = row.type === "subtotal";
                const isTotal = row.type === "total";
                const bg = isTotal
                  ? row.amount >= 0
                    ? "#f0fdf4"
                    : "#fef2f2"
                  : isSubtotal
                  ? "#f8fafc"
                  : "transparent";
                const amtColor = isTotal
                  ? row.amount >= 0
                    ? "#15803d"
                    : "#dc2626"
                  : row.amount < 0
                  ? "#dc2626"
                  : "#0f172a";

                return (
                  <tr key={idx} style={{ backgroundColor: bg }}>
                    <td
                      style={{
                        ...financeStyles.td,
                        fontWeight: isTotal || isSubtotal ? "800" : "600",
                        fontSize: isTotal ? "14.5px" : "13px",
                      }}
                    >
                      {row.label}
                    </td>
                    <td style={{ ...financeStyles.td, fontSize: "12px", color: "#64748b" }}>{row.note}</td>
                    <td
                      style={{
                        ...financeStyles.td,
                        textAlign: "right",
                        fontWeight: isTotal || isSubtotal ? "900" : "700",
                        fontSize: isTotal ? "15px" : "13px",
                        color: amtColor,
                      }}
                    >
                      {formatINR(row.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Terminal Comparison Chart */}
      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <h3 style={financeStyles.cardTitle}>🖥️ Terminal-Wise Revenue, Expenses &amp; Net Profit</h3>
          <span style={{ fontSize: "12px", color: "#64748b" }}>Isolated by terminalId</span>
        </div>
        <BarTrendChart
          data={terminalChartData}
          labelKey="label"
          series={[
            { key: "netSales", label: "Net Sales", color: "#4f46e5" },
            { key: "expenses", label: "Operating Expenses", color: "#ef4444" },
            { key: "netProfit", label: "Net Profit", color: "#16a34a" },
          ]}
          emptyMessage="No terminal financial records in selected period"
        />
      </div>

      {/* Terminal Financial Table */}
      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <h3 style={financeStyles.cardTitle}>🏢 Terminal-Wise Consolidated Breakdown</h3>
        </div>
        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                <th style={financeStyles.th}>Terminal</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Bills</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Sales</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>COGS</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Gross Profit</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Expenses</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Purchases</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Cash / UPI / Card</th>
                <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Profit</th>
              </tr>
            </thead>
            <tbody>
              {byTerminal.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ ...financeStyles.td, textAlign: "center", padding: "32px", color: "#94a3b8" }}>
                    No terminal records found.
                  </td>
                </tr>
              ) : (
                byTerminal.map((t) => (
                  <tr key={t.terminalId}>
                    <td style={financeStyles.td}>
                      <div style={{ fontWeight: "800", color: "#0f172a" }}>{t.terminalName}</div>
                      <div style={{ fontSize: "11px", color: "#64748b", fontFamily: "monospace" }}>{t.terminalCode}</div>
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{t.ordersCount}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "700" }}>{formatINR(t.netSales)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(t.cogs)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: "700" }}>{formatINR(t.grossProfit)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right", color: "#dc2626" }}>{formatINR(t.operatingExpenses)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(t.purchasesTotal)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontSize: "11.5px", color: "#475569" }}>
                      💵 {formatINR(t.cashCollected)} • 📱 {formatINR(t.upiCollected)} • 💳 {formatINR(t.cardCollected)}
                    </td>
                    <td
                      style={{
                        ...financeStyles.td,
                        textAlign: "right",
                        fontWeight: "900",
                        color: t.netProfit >= 0 ? "#15803d" : "#dc2626",
                      }}
                    >
                      {formatINR(t.netProfit)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
