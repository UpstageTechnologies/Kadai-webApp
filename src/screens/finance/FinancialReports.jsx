import { useMemo, useState } from "react";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_STATUS,
  INCOME_CATEGORIES,
  formatDateShort,
  formatINR,
  getTimeframeBounds,
  isWithinTimeframe,
  toIsoDateString,
  toMillis,
} from "../../utils/financeService";
import {
  exportReportToCSV,
  exportReportToExcel,
  printOrExportPdfReport,
} from "../../utils/financeExport";
import { financeStyles } from "./financeStyles";

const REPORT_TYPES = [
  { id: "daily_sales", label: "1. Daily Sales Report" },
  { id: "monthly_sales", label: "2. Monthly Sales Report" },
  { id: "annual_sales", label: "3. Annual Sales Report" },
  { id: "income", label: "4. Income Report" },
  { id: "expense", label: "5. Expense Report" },
  { id: "pnl", label: "6. Profit & Loss Report" },
  { id: "cash_flow", label: "7. Cash Flow Report" },
  { id: "purchase", label: "8. Purchase Report" },
  { id: "supplier_outstanding", label: "9. Supplier Outstanding Report" },
  { id: "customer_outstanding", label: "10. Customer Outstanding Report" },
  { id: "terminal_wise", label: "11. Terminal-wise Financial Report" },
  { id: "payment_method", label: "12. Payment Method Report" },
  { id: "cash_reconciliation", label: "13. Cash Reconciliation Report" },
  { id: "budget_actual", label: "14. Budget vs Actual Report" },
];

const PAGE_SIZE = 15;

export default function FinancialReports({
  storeName = "Kadai Pro Store",
  snapshot,
  incomesList = [],
  expensesList = [],
  reconciliations = [],
  budgetsEvaluated = [],
  terminals = [],
  timeframe = "this_month",
  startDate = "",
  endDate = "",
  terminalFilter = "all",
}) {
  const [selectedReport, setSelectedReport] = useState("daily_sales");
  const [localCategory, setLocalCategory] = useState("all");
  const [localTerminal, setLocalTerminal] = useState(terminalFilter || "all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const bounds = useMemo(() => getTimeframeBounds(timeframe, startDate, endDate), [timeframe, startDate, endDate]);
  const effectiveTerminal = localTerminal !== "all" ? localTerminal : terminalFilter;

  const reportData = useMemo(() => {
    const k = snapshot?.kpis || {};
    const unifiedSales = (snapshot?.unifiedSales || []).filter(
      (s) => effectiveTerminal === "all" || s.terminalId === effectiveTerminal
    );

    if (selectedReport === "daily_sales") {
      const map = new Map();
      for (const s of unifiedSales) {
        if (s.status === "cancelled" || s.type === "cancellation") continue;
        const dKey = toIsoDateString(s.createdAtMs);
        if (!map.has(dKey)) {
          map.set(dKey, { date: dKey, bills: 0, grossSales: 0, discounts: 0, returns: 0, netSales: 0, tax: 0 });
        }
        const rec = map.get(dKey);
        if (s.type === "refund" || s.status === "refunded") {
          rec.returns += Number(s.refundAmount || s.totalAmount || 0);
        } else {
          rec.bills += 1;
          rec.grossSales += Number(s.grossAmount || s.totalAmount || 0);
          rec.discounts += Number(s.discountTotal || 0);
          rec.tax += Number(s.taxTotal || 0);
        }
      }
      const rows = Array.from(map.values())
        .map((r) => ({ ...r, netSales: Math.max(0, r.grossSales - r.returns - r.discounts) }))
        .sort((a, b) => b.date.localeCompare(a.date));
      return {
        title: "Daily Sales Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "bills", label: "Bills", type: "number" },
          { key: "grossSales", label: "Gross Sales", type: "currency" },
          { key: "discounts", label: "Discounts", type: "currency" },
          { key: "returns", label: "Returns", type: "currency" },
          { key: "tax", label: "Tax / GST", type: "currency" },
          { key: "netSales", label: "Net Sales", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Total Bills", value: String(rows.reduce((s, r) => s + r.bills, 0)) },
          { label: "Net Sales", value: formatINR(rows.reduce((s, r) => s + r.netSales, 0)) },
        ],
      };
    }

    if (selectedReport === "monthly_sales" || selectedReport === "annual_sales") {
      const isAnnual = selectedReport === "annual_sales";
      const map = new Map();
      for (const s of unifiedSales) {
        if (s.status === "cancelled" || s.type === "cancellation") continue;
        const iso = toIsoDateString(s.createdAtMs);
        const period = isAnnual ? iso.slice(0, 4) : iso.slice(0, 7);
        if (!map.has(period)) {
          map.set(period, { period, bills: 0, grossSales: 0, discounts: 0, returns: 0, netSales: 0 });
        }
        const rec = map.get(period);
        if (s.type === "refund" || s.status === "refunded") {
          rec.returns += Number(s.refundAmount || s.totalAmount || 0);
        } else {
          rec.bills += 1;
          rec.grossSales += Number(s.grossAmount || s.totalAmount || 0);
          rec.discounts += Number(s.discountTotal || 0);
        }
      }
      const rows = Array.from(map.values())
        .map((r) => ({ ...r, netSales: Math.max(0, r.grossSales - r.returns - r.discounts) }))
        .sort((a, b) => b.period.localeCompare(a.period));
      return {
        title: isAnnual ? "Annual Sales Report" : "Monthly Sales Report",
        columns: [
          { key: "period", label: isAnnual ? "Year" : "Month", type: "string" },
          { key: "bills", label: "Bills", type: "number" },
          { key: "grossSales", label: "Gross Sales", type: "currency" },
          { key: "discounts", label: "Discounts", type: "currency" },
          { key: "returns", label: "Returns", type: "currency" },
          { key: "netSales", label: "Net Sales", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Total Net Sales", value: formatINR(rows.reduce((s, r) => s + r.netSales, 0)) },
        ],
      };
    }

    if (selectedReport === "income") {
      const manual = incomesList
        .filter((inc) => inc && !inc.isReversed && inc.sourceType !== "pos_sale" && inc.sourceType !== "online_order")
        .filter((inc) => effectiveTerminal === "all" || (inc.terminalId || "legacy_counter") === effectiveTerminal)
        .filter((inc) => isWithinTimeframe(toMillis(inc.incomeDate || inc.createdAtMs || inc.createdAt), bounds))
        .map((inc) => ({
          date: inc.incomeDate || toIsoDateString(inc.createdAtMs),
          ref: inc.referenceNumber || inc.id.slice(-6),
          category: inc.category || "Other Income",
          description: inc.description || "—",
          terminal: inc.terminalName || "Main Counter",
          method: inc.paymentMethod || "Cash",
          amount: Number(inc.amount || 0),
        }));
      const salesIncome = unifiedSales
        .filter((s) => s.status !== "cancelled" && s.status !== "refunded" && s.type !== "refund" && s.type !== "cancellation")
        .map((s) => ({
          date: toIsoDateString(s.createdAtMs),
          ref: s.billNo,
          category: s.source === "online" ? "Online Orders" : "POS Sales",
          description: s.customerName || "Walk-in",
          terminal: s.terminalName || "Main Counter",
          method: s.paymentMethod || "Cash",
          amount: Number(s.totalAmount || 0),
        }));
      const rows = [...manual, ...salesIncome].filter(
        (r) => localCategory === "all" || r.category === localCategory
      );
      return {
        title: "Income Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "ref", label: "Reference", type: "string" },
          { key: "category", label: "Category", type: "string" },
          { key: "description", label: "Description", type: "string" },
          { key: "terminal", label: "Terminal", type: "string" },
          { key: "method", label: "Method", type: "string" },
          { key: "amount", label: "Amount", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Total Income", value: formatINR(rows.reduce((s, r) => s + r.amount, 0)) },
        ],
      };
    }

    if (selectedReport === "expense") {
      const rows = expensesList
        .filter((e) => e && (e.status === EXPENSE_STATUS.APPROVED || e.status === EXPENSE_STATUS.PAID))
        .filter((e) => effectiveTerminal === "all" || (e.terminalId || "legacy_counter") === effectiveTerminal)
        .filter((e) => isWithinTimeframe(toMillis(e.expenseDate || e.createdAtMs || e.createdAt), bounds))
        .filter((e) => localCategory === "all" || e.category === localCategory)
        .map((e) => ({
          date: e.expenseDate || toIsoDateString(e.createdAtMs),
          ref: e.referenceNumber || e.id.slice(-6),
          category: e.category || "Other Expenses",
          vendor: e.vendorName || "—",
          description: e.description || "—",
          terminal: e.terminalName || "Main Counter",
          status: e.status,
          amount: Number(e.amount || 0),
        }));
      return {
        title: "Approved Expense Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "ref", label: "Ref #", type: "string" },
          { key: "category", label: "Category", type: "string" },
          { key: "vendor", label: "Vendor", type: "string" },
          { key: "description", label: "Description", type: "string" },
          { key: "terminal", label: "Terminal", type: "string" },
          { key: "status", label: "Status", type: "string" },
          { key: "amount", label: "Amount", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Total Approved Expenses", value: formatINR(rows.reduce((s, r) => s + r.amount, 0)) },
        ],
      };
    }

    if (selectedReport === "pnl") {
      const rows = [
        { item: "Gross Sales Revenue (Excl. Cancelled)", category: "Revenue", amount: k.grossSalesRevenue || 0 },
        { item: "Sales Returns & Refunds", category: "Deduction", amount: -(k.salesReturns || 0) },
        { item: "Discounts & Loyalty", category: "Deduction", amount: -(k.discountsTotal || 0) },
        { item: "Net Sales", category: "Subtotal", amount: k.netSales || 0 },
        { item: "Cost of Goods Sold (COGS)", category: "Cost", amount: -(k.cogsTotal || 0) },
        { item: "Gross Profit", category: "Subtotal", amount: k.grossProfit || 0 },
        { item: "Other Income", category: "Income", amount: k.otherIncomeTotal || 0 },
        { item: "Operating Expenses (Approved)", category: "Expense", amount: -(k.approvedExpensesTotal || 0) },
        { item: "Waste & Spoilage Loss", category: "Expense", amount: -(k.wasteLossTotal || 0) },
        { item: "Net Profit / (Loss)", category: "Bottom Line", amount: k.netProfit || 0 },
      ];
      return {
        title: "Profit & Loss Statement",
        columns: [
          { key: "item", label: "Line Item", type: "string" },
          { key: "category", label: "Classification", type: "string" },
          { key: "amount", label: "Amount", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Gross Profit", value: formatINR(k.grossProfit || 0) },
          { label: "Net Profit", value: formatINR(k.netProfit || 0) },
        ],
      };
    }

    if (selectedReport === "cash_flow") {
      const rows = (snapshot?.dailySeries || []).map((d) => ({
        date: d.date,
        cashIn: d.cashIn,
        cashOut: d.cashOut,
        netFlow: d.cashIn - d.cashOut,
      }));
      return {
        title: "Cash Flow Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "cashIn", label: "Cash Inflow", type: "currency" },
          { key: "cashOut", label: "Cash Outflow", type: "currency" },
          { key: "netFlow", label: "Net Cash Flow", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Total Cash In", value: formatINR(rows.reduce((s, r) => s + r.cashIn, 0)) },
          { label: "Total Cash Out", value: formatINR(rows.reduce((s, r) => s + r.cashOut, 0)) },
        ],
      };
    }

    if (selectedReport === "purchase") {
      const rows = (snapshot?.deduplicatedPurchases || [])
        .filter((p) => effectiveTerminal === "all" || p.terminalId === effectiveTerminal)
        .filter((p) => isWithinTimeframe(p.createdAtMs, bounds))
        .map((p) => ({
          date: p.purchaseDate,
          billNo: p.billNo,
          supplier: p.supplierName,
          item: p.itemName,
          qty: `${p.qty} ${p.unit}`,
          totalAmount: p.totalAmount,
          paidAmount: p.paidAmount,
          pendingAmount: p.pendingAmount,
          status: p.paymentStatus,
        }));
      return {
        title: "Purchase Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "billNo", label: "Bill #", type: "string" },
          { key: "supplier", label: "Supplier", type: "string" },
          { key: "item", label: "Item", type: "string" },
          { key: "qty", label: "Qty", type: "string" },
          { key: "totalAmount", label: "Total", type: "currency" },
          { key: "paidAmount", label: "Paid", type: "currency" },
          { key: "pendingAmount", label: "Pending", type: "currency" },
          { key: "status", label: "Status", type: "string" },
        ],
        rows,
        summaryCards: [
          { label: "Total Purchases", value: formatINR(rows.reduce((s, r) => s + r.totalAmount, 0)) },
          { label: "Pending Payable", value: formatINR(rows.reduce((s, r) => s + r.pendingAmount, 0)) },
        ],
      };
    }

    if (selectedReport === "supplier_outstanding") {
      const rows = (snapshot?.suppliers || []).map((s) => ({
        supplierName: s.supplierName,
        billCount: s.billCount,
        totalPurchased: s.totalPurchased,
        totalPaid: s.totalPaid,
        outstandingBalance: s.outstandingBalance,
        nearestDueDate: s.nearestDueDate || "—",
      }));
      return {
        title: "Supplier Outstanding Report",
        columns: [
          { key: "supplierName", label: "Supplier", type: "string" },
          { key: "billCount", label: "Bills", type: "number" },
          { key: "totalPurchased", label: "Total Purchased", type: "currency" },
          { key: "totalPaid", label: "Paid", type: "currency" },
          { key: "outstandingBalance", label: "Outstanding Balance", type: "currency" },
          { key: "nearestDueDate", label: "Due Date", type: "string" },
        ],
        rows,
        summaryCards: [
          { label: "Total Supplier Outstanding", value: formatINR(rows.reduce((s, r) => s + r.outstandingBalance, 0)) },
        ],
      };
    }

    if (selectedReport === "customer_outstanding") {
      const rows = (snapshot?.receivableCustomers || []).map((c) => ({
        name: c.name,
        phone: c.phone,
        creditLimit: c.creditLimit,
        outstandingAmount: c.outstandingAmount,
        status: c.status,
      }));
      return {
        title: "Customer Outstanding Report",
        columns: [
          { key: "name", label: "Customer", type: "string" },
          { key: "phone", label: "Phone", type: "string" },
          { key: "creditLimit", label: "Credit Limit", type: "currency" },
          { key: "outstandingAmount", label: "Outstanding Due", type: "currency" },
          { key: "status", label: "Status", type: "string" },
        ],
        rows,
        summaryCards: [
          { label: "Total Customer Receivable", value: formatINR(rows.reduce((s, r) => s + r.outstandingAmount, 0)) },
        ],
      };
    }

    if (selectedReport === "terminal_wise") {
      const rows = (snapshot?.byTerminal || []).map((t) => ({
        terminalName: t.terminalName,
        terminalCode: t.terminalCode,
        ordersCount: t.ordersCount,
        netSales: t.netSales,
        cogs: t.cogs,
        operatingExpenses: t.operatingExpenses,
        netProfit: t.netProfit,
        cashCollected: t.cashCollected,
      }));
      return {
        title: "Terminal-wise Financial Report",
        columns: [
          { key: "terminalName", label: "Terminal", type: "string" },
          { key: "terminalCode", label: "Code", type: "string" },
          { key: "ordersCount", label: "Bills", type: "number" },
          { key: "netSales", label: "Net Sales", type: "currency" },
          { key: "cogs", label: "COGS", type: "currency" },
          { key: "operatingExpenses", label: "Expenses", type: "currency" },
          { key: "cashCollected", label: "Cash Collected", type: "currency" },
          { key: "netProfit", label: "Net Profit", type: "currency" },
        ],
        rows,
        summaryCards: [
          { label: "Consolidated Net Sales", value: formatINR(rows.reduce((s, r) => s + r.netSales, 0)) },
          { label: "Consolidated Net Profit", value: formatINR(rows.reduce((s, r) => s + r.netProfit, 0)) },
        ],
      };
    }

    if (selectedReport === "payment_method") {
      const pm = snapshot?.paymentMethodTotals || {};
      const total = Object.values(pm).reduce((s, v) => s + Number(v || 0), 0);
      const rows = [
        { method: "Cash", amount: pm.cash || 0, share: total > 0 ? `${(((pm.cash || 0) / total) * 100).toFixed(1)}%` : "0%" },
        { method: "UPI / QR", amount: pm.upi || 0, share: total > 0 ? `${(((pm.upi || 0) / total) * 100).toFixed(1)}%` : "0%" },
        { method: "Card", amount: pm.card || 0, share: total > 0 ? `${(((pm.card || 0) / total) * 100).toFixed(1)}%` : "0%" },
        { method: "Bank / Online", amount: pm.bank || 0, share: total > 0 ? `${(((pm.bank || 0) / total) * 100).toFixed(1)}%` : "0%" },
        { method: "Credit / Khata", amount: pm.credit || 0, share: total > 0 ? `${(((pm.credit || 0) / total) * 100).toFixed(1)}%` : "0%" },
      ];
      return {
        title: "Payment Method Report",
        columns: [
          { key: "method", label: "Payment Method", type: "string" },
          { key: "amount", label: "Collected Amount", type: "currency" },
          { key: "share", label: "Share %", type: "string" },
        ],
        rows,
        summaryCards: [{ label: "Total Collections", value: formatINR(total) }],
      };
    }

    if (selectedReport === "cash_reconciliation") {
      const rows = reconciliations
        .filter((r) => effectiveTerminal === "all" || r.terminalId === effectiveTerminal)
        .map((r) => ({
          date: r.reconciledDate || formatDateShort(r.createdAtMs),
          ref: r.referenceNumber,
          terminal: r.terminalName,
          expectedCash: Number(r.expectedCash || 0),
          actualCash: Number(r.actualCash || 0),
          difference: Number(r.difference || 0),
          explanation: r.explanation || "—",
          by: r.reconciledByName || "—",
        }));
      return {
        title: "Cash Reconciliation Report",
        columns: [
          { key: "date", label: "Date", type: "string" },
          { key: "ref", label: "Ref #", type: "string" },
          { key: "terminal", label: "Scope / Terminal", type: "string" },
          { key: "expectedCash", label: "Expected Cash", type: "currency" },
          { key: "actualCash", label: "Actual Cash", type: "currency" },
          { key: "difference", label: "Difference", type: "currency" },
          { key: "explanation", label: "Explanation", type: "string" },
          { key: "by", label: "Reconciled By", type: "string" },
        ],
        rows,
        summaryCards: [{ label: "Reconciliation Audits", value: String(rows.length) }],
      };
    }

    // 14. budget_actual
    const rows = budgetsEvaluated
      .filter((b) => effectiveTerminal === "all" || b.terminalId === "all" || b.terminalId === effectiveTerminal)
      .map((b) => ({
        name: b.name,
        period: `${b.periodType} (${b.periodKey})`,
        terminal: b.terminalName,
        category: b.category,
        allocatedAmount: b.allocatedAmount,
        actualSpent: b.actualSpent,
        remaining: b.remaining,
        utilization: `${b.utilizationPct}%`,
      }));
    return {
      title: "Budget vs Actual Report",
      columns: [
        { key: "name", label: "Budget Plan", type: "string" },
        { key: "period", label: "Period", type: "string" },
        { key: "terminal", label: "Terminal", type: "string" },
        { key: "category", label: "Category", type: "string" },
        { key: "allocatedAmount", label: "Budget", type: "currency" },
        { key: "actualSpent", label: "Actual", type: "currency" },
        { key: "remaining", label: "Remaining", type: "currency" },
        { key: "utilization", label: "Utilization", type: "string" },
      ],
      rows,
      summaryCards: [
        { label: "Total Budget", value: formatINR(rows.reduce((s, r) => s + r.allocatedAmount, 0)) },
        { label: "Total Actual", value: formatINR(rows.reduce((s, r) => s + r.actualSpent, 0)) },
      ],
    };
  }, [selectedReport, snapshot, incomesList, expensesList, reconciliations, budgetsEvaluated, effectiveTerminal, localCategory, bounds]);

  const searchedRows = useMemo(() => {
    if (!search.trim()) return reportData.rows;
    const q = search.trim().toLowerCase();
    return reportData.rows.filter((r) =>
      Object.values(r).some((v) => String(v ?? "").toLowerCase().includes(q))
    );
  }, [reportData.rows, search]);

  const totalPages = Math.max(1, Math.ceil(searchedRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = searchedRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div style={financeStyles.pageWrap}>
      <div style={financeStyles.sectionHeader}>
        <div>
          <h2 style={financeStyles.sectionTitle}>📑 Financial Reports Center (14 Reports)</h2>
          <p style={financeStyles.sectionSub}>
            Real-time database reports with search, pagination, PDF/Print and Excel exports
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() =>
              printOrExportPdfReport({
                title: reportData.title,
                storeName,
                subtitle: `Period: ${timeframe} • Terminal: ${effectiveTerminal}`,
                columns: reportData.columns,
                rows: searchedRows,
                summaryCards: reportData.summaryCards,
              })
            }
            style={financeStyles.secondaryBtn}
          >
            📄 Export PDF / Print
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportToExcel({
                title: reportData.title,
                storeName,
                subtitle: `Period: ${timeframe}`,
                columns: reportData.columns,
                rows: searchedRows,
                filename: selectedReport,
              })
            }
            style={financeStyles.primaryBtn}
          >
            📊 Export Excel (.xls)
          </button>
          <button
            type="button"
            onClick={() =>
              exportReportToCSV({
                columns: reportData.columns,
                rows: searchedRows,
                filename: selectedReport,
              })
            }
            style={financeStyles.secondaryBtn}
          >
            ⬇️ CSV
          </button>
        </div>
      </div>

      {/* Report Selector & Filters */}
      <div style={financeStyles.toolbar}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            value={selectedReport}
            onChange={(e) => {
              setSelectedReport(e.target.value);
              setLocalCategory("all");
              setPage(1);
            }}
            style={{ ...financeStyles.select, minWidth: "240px", fontWeight: "800" }}
          >
            {REPORT_TYPES.map((r) => (
              <option key={r.id} value={r.id}>{r.label}</option>
            ))}
          </select>

          <select
            value={localTerminal}
            onChange={(e) => {
              setLocalTerminal(e.target.value);
              setPage(1);
            }}
            style={financeStyles.select}
          >
            <option value="all">All Terminals</option>
            <option value="legacy_counter">Main Counter</option>
            {terminals.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="online_store">Online Shopping</option>
          </select>

          {(selectedReport === "expense" || selectedReport === "income") && (
            <select
              value={localCategory}
              onChange={(e) => {
                setLocalCategory(e.target.value);
                setPage(1);
              }}
              style={financeStyles.select}
            >
              <option value="all">All Categories</option>
              {(selectedReport === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          )}
        </div>

        <input
          type="text"
          placeholder="Search inside report..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          style={{ ...financeStyles.input, width: "220px" }}
        />
      </div>

      {/* Summary Cards */}
      {reportData.summaryCards?.length > 0 && (
        <div style={financeStyles.kpiGrid}>
          {reportData.summaryCards.map((c) => (
            <div key={c.label} style={{ ...financeStyles.kpiCard, borderTop: "3px solid #4f46e5" }}>
              <span style={financeStyles.kpiLabel}>{c.label}</span>
              <span style={financeStyles.kpiValue}>{c.value}</span>
            </div>
          ))}
        </div>
      )}

      {/* Report Table */}
      <div style={financeStyles.card}>
        <div style={financeStyles.tableWrap}>
          <table style={financeStyles.table}>
            <thead>
              <tr>
                {reportData.columns.map((col) => (
                  <th
                    key={col.key}
                    style={{
                      ...financeStyles.th,
                      textAlign: col.type === "currency" || col.type === "number" ? "right" : "left",
                    }}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={reportData.columns.length} style={{ ...financeStyles.td, textAlign: "center", padding: "36px", color: "#94a3b8" }}>
                    No records found for {reportData.title}.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {reportData.columns.map((col) => {
                      const val = row[col.key];
                      const display =
                        col.type === "currency"
                          ? formatINR(val)
                          : col.type === "number"
                          ? Number(val || 0).toLocaleString("en-IN")
                          : val ?? "—";
                      return (
                        <td
                          key={col.key}
                          style={{
                            ...financeStyles.td,
                            textAlign: col.type === "currency" || col.type === "number" ? "right" : "left",
                            fontWeight: col.type === "currency" ? "700" : "500",
                            color: col.type === "currency" && Number(val) < 0 ? "#dc2626" : "#1e293b",
                          }}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "14px", fontSize: "12.5px", color: "#64748b" }}>
          <span>
            Showing {searchedRows.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, searchedRows.length)} of {searchedRows.length} rows
          </span>
          <div style={{ display: "flex", gap: "6px" }}>
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              style={financeStyles.secondaryBtn}
            >
              ← Prev
            </button>
            <span style={{ padding: "8px 10px", fontWeight: "700" }}>
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              style={financeStyles.secondaryBtn}
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
