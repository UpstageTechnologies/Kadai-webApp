import { useMemo, useState } from "react";
import { formatDateShort, formatINR } from "../../utils/financeService";
import { financeStyles } from "./financeStyles";
import { BarTrendChart, LineTrendChart } from "./FinanceCharts";

const PRESET_LABELS = {
  today: "Today",
  this_week: "This week",
  this_month: "This month",
  this_year: "This year",
};

function StatusBadge({ status }) {
  const normalized = String(status || "completed").toLowerCase();
  const isRefund = normalized === "refunded" || normalized === "refund";
  return (
    <span
      style={{
        display: "inline-flex",
        borderRadius: "999px",
        padding: "3px 8px",
        fontSize: "10.5px",
        fontWeight: 800,
        backgroundColor: isRefund ? "#fef2f2" : "#ecfdf5",
        color: isRefund ? "#b91c1c" : "#047857",
        border: `1px solid ${isRefund ? "#fecaca" : "#a7f3d0"}`,
      }}
    >
      {isRefund ? "Refunded" : "Completed"}
    </span>
  );
}

export default function SalesOverview({ analytics }) {
  const [search, setSearch] = useState("");
  const [terminalId, setTerminalId] = useState("all");

  const transactions = useMemo(() => {
    const query = search.trim().toLowerCase();
    return analytics.sales.transactions.filter((transaction) => {
      if (terminalId !== "all" && transaction.terminalId !== terminalId) return false;
      if (!query) return true;
      return [
        transaction.billNo,
        transaction.customerName,
        transaction.customerPhone,
        transaction.paymentMethod,
        transaction.terminalName,
      ]
        .map((value) => String(value || "").toLowerCase())
        .some((value) => value.includes(query));
    });
  }, [analytics.sales.transactions, search, terminalId]);

  const dailyChart = analytics.dailySeries.map((day) => ({
    ...day,
    label: day.date.slice(5),
  }));

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>Sales overview</h2>
          <p style={financeStyles.sectionSub}>
            Completed POS and online sales, exclusive of tax, with refunds deducted.
          </p>
        </div>
      </div>

      <div style={styles.presetGrid}>
        {analytics.presets.map((preset) => (
          <div key={preset.id} style={styles.presetCard}>
            <div style={styles.presetLabel}>{PRESET_LABELS[preset.id] || preset.id}</div>
            <div style={styles.presetValue}>{formatINR(preset.total)}</div>
            <div style={styles.presetSub}>{preset.orders} orders</div>
          </div>
        ))}
        <div style={{ ...styles.presetCard, borderColor: "#c7d2fe", backgroundColor: "#eef2ff" }}>
          <div style={styles.presetLabel}>Selected period average</div>
          <div style={styles.presetValue}>{formatINR(analytics.kpis.averageOrderValue)}</div>
          <div style={styles.presetSub}>{analytics.kpis.completedOrders} completed orders</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "14px" }}>
        <div style={financeStyles.card}>
          <div style={financeStyles.cardHeader}>
            <div>
              <h3 style={financeStyles.cardTitle}>Daily sales</h3>
              <span style={styles.cardCaption}>Selected date range and terminal</span>
            </div>
          </div>
          <LineTrendChart data={dailyChart} xKey="label" yKey="revenue" color="#4f46e5" />
        </div>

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
      </div>

      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <div>
            <h3 style={financeStyles.cardTitle}>Sales by terminal</h3>
            <span style={styles.cardCaption}>Revenue, gross profit, and expenses by terminal</span>
          </div>
        </div>
        {analytics.terminalBreakdown.length === 0 ? (
          <div style={styles.empty}>No terminal sales in this period</div>
        ) : (
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Terminal</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Orders</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Sales</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>COGS</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Gross Profit</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Expenses</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Profit</th>
                </tr>
              </thead>
              <tbody>
                {analytics.terminalBreakdown.map((terminal) => (
                  <tr key={terminal.terminalId}>
                    <td style={financeStyles.td}>
                      <strong>{terminal.terminalName}</strong>
                      <div style={styles.tableSub}>{terminal.terminalCode}</div>
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{terminal.orders}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                      {formatINR(terminal.revenue)}
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(terminal.cogs)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(terminal.grossProfit)}</td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>{formatINR(terminal.expenses)}</td>
                    <td
                      style={{
                        ...financeStyles.td,
                        textAlign: "right",
                        fontWeight: 800,
                        color: terminal.netProfit >= 0 ? "#047857" : "#b91c1c",
                      }}
                    >
                      {formatINR(terminal.netProfit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div style={financeStyles.card}>
        <div style={financeStyles.cardHeader}>
          <div>
            <h3 style={financeStyles.cardTitle}>Sales transaction history</h3>
            <span style={styles.cardCaption}>{transactions.length} transactions in selected period</span>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search bill, customer, payment"
              style={{ ...financeStyles.input, width: "230px" }}
            />
            <select
              value={terminalId}
              onChange={(event) => setTerminalId(event.target.value)}
              style={financeStyles.select}
            >
              <option value="all">All terminals</option>
              {analytics.terminalBreakdown.map((terminal) => (
                <option key={terminal.terminalId} value={terminal.terminalId}>
                  {terminal.terminalName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {transactions.length === 0 ? (
          <div style={styles.empty}>No transactions match the selected filters</div>
        ) : (
          <div style={financeStyles.tableWrap}>
            <table style={financeStyles.table}>
              <thead>
                <tr>
                  <th style={financeStyles.th}>Bill</th>
                  <th style={financeStyles.th}>Date</th>
                  <th style={financeStyles.th}>Customer</th>
                  <th style={financeStyles.th}>Terminal</th>
                  <th style={financeStyles.th}>Payment</th>
                  <th style={financeStyles.th}>Status</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Net Sales</th>
                  <th style={{ ...financeStyles.th, textAlign: "right" }}>Gross Profit</th>
                </tr>
              </thead>
              <tbody>
                {transactions.slice(0, 200).map((transaction) => (
                  <tr key={`${transaction.id}_${transaction.billNo}`}>
                    <td style={financeStyles.td}>
                      <strong>{transaction.billNo || "—"}</strong>
                    </td>
                    <td style={financeStyles.td}>{formatDateShort(transaction.createdAtMs)}</td>
                    <td style={financeStyles.td}>
                      {transaction.customerName || "Walk-in Customer"}
                      {transaction.customerPhone ? (
                        <div style={styles.tableSub}>{transaction.customerPhone}</div>
                      ) : null}
                    </td>
                    <td style={financeStyles.td}>{transaction.terminalName || "Main Counter"}</td>
                    <td style={financeStyles.td}>{transaction.paymentMethod || "Cash"}</td>
                    <td style={financeStyles.td}>
                      <StatusBadge status={transaction.status} />
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right", fontWeight: 700 }}>
                      {formatINR(transaction.netSales)}
                    </td>
                    <td style={{ ...financeStyles.td, textAlign: "right" }}>
                      {formatINR(transaction.grossProfit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {transactions.length > 200 && (
              <div style={styles.limitNote}>
                Showing the latest 200 transactions. Use the date and terminal filters to narrow the list.
              </div>
            )}
          </div>
        )}
      </div>

      <div style={styles.footNote}>
        Period: {formatDateShort(analytics.bounds.startMs)} to {formatDateShort(analytics.bounds.endMs)}. Tax
        collected ({formatINR(analytics.kpis.taxCollected)}) is excluded from net sales.
        {analytics.kpis.missingCostSales > 0
          ? ` ${analytics.kpis.missingCostSales} sale(s) have incomplete cost data.`
          : ""}
      </div>
    </div>
  );
}

const styles = {
  presetGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: "12px",
  },
  presetCard: {
    border: "1px solid #e2e8f0",
    borderRadius: "12px",
    backgroundColor: "#ffffff",
    padding: "14px 16px",
  },
  presetLabel: {
    color: "#64748b",
    fontSize: "11px",
    fontWeight: 800,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  presetValue: {
    marginTop: "8px",
    color: "#0f172a",
    fontSize: "21px",
    fontWeight: 800,
    letterSpacing: "-0.02em",
  },
  presetSub: {
    marginTop: "3px",
    color: "#94a3b8",
    fontSize: "11.5px",
    fontWeight: 600,
  },
  cardCaption: {
    display: "block",
    marginTop: "3px",
    fontSize: "11.5px",
    color: "#64748b",
  },
  tableSub: {
    marginTop: "2px",
    fontSize: "10.5px",
    color: "#94a3b8",
    fontWeight: 600,
  },
  empty: {
    padding: "32px 16px",
    textAlign: "center",
    color: "#94a3b8",
    fontSize: "12.5px",
    backgroundColor: "#f8fafc",
    border: "1px dashed #e2e8f0",
    borderRadius: "10px",
  },
  limitNote: {
    padding: "10px 4px 2px",
    color: "#94a3b8",
    fontSize: "11.5px",
  },
  footNote: {
    color: "#64748b",
    fontSize: "11.5px",
    lineHeight: 1.5,
  },
};
