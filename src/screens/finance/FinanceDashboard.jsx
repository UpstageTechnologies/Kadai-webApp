import { formatDateShort, formatINR } from "../../utils/financeService";
import { financeStyles } from "./financeStyles";
import {
  BarTrendChart,
  HorizontalBreakdownChart,
  LineTrendChart,
  PaymentDonutChart,
} from "./FinanceCharts";

const EXPENSE_COLORS = [
  "#4f46e5",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#64748b",
];

function ChangeBadge({ value }) {
  if (value === null || value === undefined) {
    return <span style={styles.neutralBadge}>No comparison</span>;
  }
  const positive = Number(value) >= 0;
  return (
    <span
      style={{
        ...styles.changeBadge,
        backgroundColor: positive ? "#ecfdf5" : "#fef2f2",
        color: positive ? "#047857" : "#b91c1c",
        borderColor: positive ? "#a7f3d0" : "#fecaca",
      }}
    >
      {positive ? "+" : ""}
      {Number(value).toFixed(1)}%
    </span>
  );
}

function KpiCard({ label, value, accent, footer, change, tone = "default" }) {
  return (
    <div style={{ ...financeStyles.kpiCard, borderTop: `3px solid ${accent}`, minHeight: "132px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
        <span style={financeStyles.kpiLabel}>{label}</span>
        {change !== undefined && <ChangeBadge value={change} />}
      </div>
      <div
        style={{
          ...financeStyles.kpiValue,
          color: tone === "loss" ? "#dc2626" : tone === "profit" ? "#047857" : "#0f172a",
        }}
      >
        {value}
      </div>
      <div style={{ ...financeStyles.kpiSub, lineHeight: 1.45 }}>{footer}</div>
    </div>
  );
}

function EmptyTable({ message }) {
  return (
    <div style={styles.emptyTable}>
      {message}
    </div>
  );
}

export default function FinanceDashboard({ analytics, loading = false, onNavigate }) {
  if (loading || !analytics) {
    return (
      <div style={financeStyles.pageWrap}>
        <div style={financeStyles.kpiGrid}>
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} style={{ ...financeStyles.kpiCard, height: "138px", backgroundColor: "#f8fafc" }} />
          ))}
        </div>
        <div style={{ ...financeStyles.card, height: "300px", backgroundColor: "#f8fafc" }} />
      </div>
    );
  }

  const k = analytics.kpis;
  const expenseItems = Object.entries(analytics.expenses.byCategory || {})
    .map(([label, value], index) => ({
      label,
      value,
      color: EXPENSE_COLORS[index % EXPENSE_COLORS.length],
    }))
    .sort((a, b) => b.value - a.value);

  const profitChart = analytics.dailySeries.map((day) => ({
    label: day.date.slice(5),
    revenue: day.revenue,
    expenses: day.expenses,
    profit: day.netProfit,
  }));

  return (
    <div style={financeStyles.pageWrap}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "14px", flexWrap: "wrap" }}>
        <div>
          <h2 style={financeStyles.sectionTitle}>Financial overview</h2>
          <p style={financeStyles.sectionSub}>
            Real-time sales, profit, salary, and business expenses for the selected period.
          </p>
        </div>
      </div>

      {k.missingCostSales > 0 && (
        <div style={styles.warningBanner}>
          <div style={{ fontWeight: 800 }}>Profit accuracy warning</div>
          <div style={{ marginTop: "3px", lineHeight: 1.5 }}>
            Cost price is missing for {k.missingCostSales} completed sale{k.missingCostSales === 1 ? "" : "s"}{" "}
            ({k.missingCostItems} line item{k.missingCostItems === 1 ? "" : "s"}). Gross profit may be overstated
            until product purchase or recipe cost is configured.
          </div>
        </div>
      )}

      <div style={financeStyles.kpiGrid}>
        <KpiCard
          label="Total Sales"
          value={formatINR(k.totalSales)}
          accent="#4f46e5"
          change={k.changes.sales}
          footer={`${k.completedOrders} completed orders • net of tax ${formatINR(k.taxCollected)}`}
        />
        <KpiCard
          label="Gross Profit"
          value={formatINR(k.grossProfit)}
          accent="#0ea5e9"
          change={k.changes.grossProfit}
          footer={`${Number(k.grossMargin || 0).toFixed(1)}% margin • COGS ${formatINR(k.cogs)}`}
        />
        <KpiCard
          label="Total Expenses"
          value={formatINR(k.totalExpenses)}
          accent="#f97316"
          change={k.changes.expenses}
          footer={`Operations ${formatINR(k.operationalExpenses)} • Salary ${formatINR(k.salaryExpenses)}`}
        />
        <KpiCard
          label="Staff Salary"
          value={formatINR(k.salaryExpenses)}
          accent="#8b5cf6"
          change={k.changes.salary}
          footer={`${k.employeeCount} employees • ${formatINR(k.salaryPending)} pending`}
        />
        <KpiCard
          label="Waste Loss"
          value={formatINR(k.wasteLoss || 0)}
          accent="#ef4444"
          tone={(k.wasteLoss || 0) > 0 ? "loss" : "default"}
          footer={`${k.wasteCount || 0} waste / spoilage entries`}
        />
        <KpiCard
          label={k.netProfit >= 0 ? "Net Profit" : "Net Loss"}
          value={formatINR(k.netProfit)}
          accent={k.netProfit >= 0 ? "#10b981" : "#dc2626"}
          change={k.changes.netProfit}
          tone={k.netProfit >= 0 ? "profit" : "loss"}
          footer={`${Number(k.netMargin || 0).toFixed(1)}% net margin (after expenses & waste)`}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "14px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Daily sales trend</h3>
              <span style={styles.cardCaption}>Net sales after tax and refunds</span>
            </div>
            <button type="button" onClick={() => onNavigate?.("sales")} style={styles.linkBtn}>
              Sales overview
            </button>
          </div>
          <LineTrendChart data={analytics.dailySeries} xKey="date" yKey="revenue" color="#4f46e5" />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Profit vs expenses</h3>
              <span style={styles.cardCaption}>Daily gross profit compared with recorded expenses</span>
            </div>
          </div>
          <BarTrendChart
            data={profitChart}
            labelKey="label"
            series={[
              { key: "profit", label: "Gross Profit", color: "#10b981" },
              { key: "expenses", label: "Expenses", color: "#f97316" },
            ]}
          />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "14px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Monthly sales</h3>
              <span style={styles.cardCaption}>Last 12 months</span>
            </div>
          </div>
          <BarTrendChart
            data={analytics.monthlySeries}
            labelKey="month"
            series={[{ key: "revenue", label: "Net Sales", color: "#0ea5e9" }]}
          />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Expense breakdown</h3>
              <span style={styles.cardCaption}>Operations and salary for selected period</span>
            </div>
            <button type="button" onClick={() => onNavigate?.("expenses")} style={styles.linkBtn}>
              Expenses
            </button>
          </div>
          <HorizontalBreakdownChart items={expenseItems} emptyMessage="No expenses recorded in this period" />
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Payment methods</h3>
              <span style={styles.cardCaption}>Collected from completed sales</span>
            </div>
          </div>
          <PaymentDonutChart paymentMethodTotals={analytics.sales.paymentTotals} />
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "14px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>Recent transactions</h3>
            <button type="button" onClick={() => onNavigate?.("sales")} style={styles.linkBtn}>
              View all
            </button>
          </div>
          {analytics.recentTransactions.length === 0 ? (
            <EmptyTable message="No completed transactions in this period" />
          ) : (
            <div style={financeStyles.tableWrap}>
              <table style={financeStyles.table}>
                <thead>
                  <tr>
                    <th style={financeStyles.th}>Bill</th>
                    <th style={financeStyles.th}>Customer</th>
                    <th style={financeStyles.th}>Terminal</th>
                    <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Sales</th>
                    <th style={financeStyles.th}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.recentTransactions.map((transaction) => (
                    <tr key={transaction.id}>
                      <td style={financeStyles.td}>
                        <strong>{transaction.billNo || "—"}</strong>
                      </td>
                      <td style={financeStyles.td}>{transaction.customerName || "Walk-in Customer"}</td>
                      <td style={financeStyles.td}>{transaction.terminalName || "Main Counter"}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                        {formatINR(transaction.netSales)}
                      </td>
                      <td style={financeStyles.td}>{formatDateShort(transaction.createdAtMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <h3 style={financeStyles.cardTitle}>Recent expenses</h3>
            <button type="button" onClick={() => onNavigate?.("expenses")} style={styles.linkBtn}>
              View all
            </button>
          </div>
          {analytics.recentExpenses.length === 0 ? (
            <EmptyTable message="No expenses recorded in this period" />
          ) : (
            <div style={financeStyles.tableWrap}>
              <table style={financeStyles.table}>
                <thead>
                  <tr>
                    <th style={financeStyles.th}>Expense</th>
                    <th style={financeStyles.th}>Category</th>
                    <th style={{ ...financeStyles.th, textAlign: "right" }}>Amount</th>
                    <th style={financeStyles.th}>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.recentExpenses.map((expense) => (
                    <tr key={expense.id}>
                      <td style={financeStyles.td}>
                        <strong>{expense.title}</strong>
                      </td>
                      <td style={financeStyles.td}>{expense.category}</td>
                      <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                        {formatINR(expense.amount)}
                      </td>
                      <td style={financeStyles.td}>{formatDateShort(expense.createdAtMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  cardCaption: {
    display: "block",
    marginTop: "3px",
    fontSize: "11.5px",
    color: "#64748b",
  },
  changeBadge: {
    display: "inline-flex",
    alignItems: "center",
    borderRadius: "999px",
    border: "1px solid",
    padding: "3px 7px",
    fontSize: "10.5px",
    fontWeight: 800,
    whiteSpace: "nowrap",
  },
  neutralBadge: {
    display: "inline-flex",
    alignItems: "center",
    borderRadius: "999px",
    border: "1px solid #e2e8f0",
    backgroundColor: "#f8fafc",
    color: "#94a3b8",
    padding: "3px 7px",
    fontSize: "10.5px",
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  warningBanner: {
    backgroundColor: "#fffbeb",
    border: "1px solid #fde68a",
    color: "#92400e",
    borderRadius: "12px",
    padding: "12px 14px",
    fontSize: "12.5px",
  },
  linkBtn: {
    border: "none",
    background: "transparent",
    color: "#4f46e5",
    fontSize: "12px",
    fontWeight: 800,
    cursor: "pointer",
    padding: "4px 0",
  },
  emptyTable: {
    padding: "30px 16px",
    textAlign: "center",
    color: "#94a3b8",
    fontSize: "12.5px",
    border: "1px dashed #e2e8f0",
    borderRadius: "10px",
    backgroundColor: "#f8fafc",
  },
};
