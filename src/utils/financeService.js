import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  ROLE_IDS,
  canApproveExpenseRecord,
  hasFinancePermission,
} from "./authSession.js";

// ============================================================================
// CONSTANTS & CATEGORIES
// ============================================================================

export const EXPENSE_CATEGORIES = [
  "Salary",
  "Rent",
  "Electricity",
  "Internet",
  "Transportation",
  "Maintenance",
  "Purchase",
  "Marketing",
  "Office Expenses",
  "Other Expenses",
];

export const INCOME_CATEGORIES = [
  "POS Sales",
  "Online Orders",
  "Service / Consultation",
  "Commission / Rebate",
  "Asset / Scrap Sale",
  "Interest / Bank Credit",
  "Rental Income",
  "Other Income",
];

export const PAYMENT_METHODS = ["Cash", "UPI", "Card", "Bank Transfer", "Cheque", "Credit"];

export const EXPENSE_STATUS = {
  PENDING_APPROVAL: "pending_approval",
  APPROVED: "approved",
  REJECTED: "rejected",
  PAID: "paid",
  REVERSED: "reversed",
};

export const SUPPLIER_PAYMENT_STATUS = {
  PENDING_APPROVAL: "pending_approval",
  APPROVED: "approved",
  REJECTED: "rejected",
  PAID: "paid",
};

export const TIMEFRAME_OPTIONS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "this_week", label: "This Week" },
  { id: "this_month", label: "This Month" },
  { id: "last_month", label: "Last Month" },
  { id: "this_year", label: "This Year" },
  { id: "custom", label: "Custom Range" },
  { id: "all", label: "All Time" },
];

export const LARGE_EXPENSE_ALERT_THRESHOLD = 10000;

// ============================================================================
// DECIMAL-SAFE MONETARY & DATE UTILITIES
// ============================================================================

export function round2(val) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function toCents(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100);
}

export function fromCents(cents) {
  return Math.round(Number(cents || 0)) / 100;
}

export function addMoney(...vals) {
  let sumCents = 0;
  for (const v of vals) {
    sumCents += toCents(v);
  }
  return fromCents(sumCents);
}

export function subMoney(a, b) {
  return fromCents(toCents(a) - toCents(b));
}

export function formatINR(amount) {
  const num = round2(amount);
  const sign = num < 0 ? "-" : "";
  return `${sign}₹${Math.abs(num).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function toMillis(val) {
  if (!val) return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.toDate === "function") return val.toDate().getTime();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  if (typeof val === "string") {
    // Handle YYYY-MM-DD safely in local timezone
    if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
      const [y, m, d] = val.trim().split("-").map(Number);
      return new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
    }
    const parsed = new Date(val).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function formatDateShort(val) {
  const ms = toMillis(val);
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(val) {
  const ms = toMillis(val);
  if (!ms) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function toIsoDateString(val) {
  const ms = toMillis(val);
  if (!ms) return new Date().toISOString().slice(0, 10);
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function getTimeframeBounds(timeframe = "this_month", startDate = "", endDate = "", now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  switch (timeframe) {
    case "today": {
      const startMs = new Date(y, m, d, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, m, d, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "yesterday": {
      const startMs = new Date(y, m, d - 1, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, m, d - 1, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "this_week": {
      const dayOfWeek = now.getDay(); // 0=Sun
      const diffToMon = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
      const startMs = new Date(y, m, d - diffToMon, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, m, d, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "this_month": {
      const startMs = new Date(y, m, 1, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, m + 1, 0, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "last_month": {
      const startMs = new Date(y, m - 1, 1, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, m, 0, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "this_year": {
      const startMs = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
      const endMs = new Date(y, 11, 31, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }
    case "custom": {
      const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : 0;
      const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : Number.MAX_SAFE_INTEGER;
      return {
        startMs: Number.isFinite(startMs) ? startMs : 0,
        endMs: Number.isFinite(endMs) ? endMs : Number.MAX_SAFE_INTEGER,
      };
    }
    case "all":
    default:
      return { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  }
}

export function isWithinTimeframe(ms, bounds) {
  if (!bounds) return true;
  if (!ms) return bounds.startMs === 0;
  return ms >= bounds.startMs && ms <= bounds.endMs;
}

export function normalizePaymentBucket(method) {
  const raw = String(method || "").trim().toLowerCase();
  if (raw.includes("upi") || raw.includes("qr") || raw.includes("gpay") || raw.includes("phonepe")) return "upi";
  if (raw.includes("card") || raw.includes("debit") || raw.includes("credit card") || raw.includes("pos machine")) return "card";
  if (raw.includes("bank") || raw.includes("neft") || raw.includes("rtgs") || raw.includes("imps") || raw.includes("cheque") || raw.includes("online")) return "bank";
  if (raw === "credit" || raw.includes("khata") || raw.includes("due")) return "credit";
  return "cash";
}

export function generateReferenceCode(prefix = "FIN") {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}

// ============================================================================
// DEDUPLICATION & AUTHORIZED TERMINAL FILTERING
// ============================================================================

export function filterAuthorizedTerminals(terminals = [], sessionContext = null) {
  if (!sessionContext || !sessionContext.isStaff) return terminals;
  const authIds = sessionContext.authorizedTerminalIds;
  if (!Array.isArray(authIds) || authIds.length === 0 || authIds.includes("all")) {
    return terminals;
  }
  const allowedSet = new Set(authIds);
  return terminals.filter((t) => allowedSet.has(t.id));
}

export function isTerminalAllowed(terminalId, sessionContext = null) {
  if (!sessionContext || !sessionContext.isStaff) return true;
  const authIds = sessionContext.authorizedTerminalIds;
  if (!Array.isArray(authIds) || authIds.length === 0 || authIds.includes("all")) return true;
  if (!terminalId || terminalId === "all") return true;
  return authIds.includes(terminalId);
}

/**
 * Combines POS `sales`, `terminals/{id}/transactions`, and `local_orders`/`global_orders`
 * WITHOUT double-counting.
 * - `sales` is the primary ledger for completed POS & delivered Online sales.
 * - `terminals/{id}/transactions` supplements any refund/cancellation or terminal txn not mirrored in `sales`.
 * - `onlineOrders` supplements paid/delivered online orders that do NOT yet exist in `sales` (checked via `onlineOrderId` or `billNo`).
 */
export function buildUnifiedSalesEntries({
  salesList = [],
  terminalTransactions = [],
  onlineOrders = [],
  terminals = [],
} = {}) {
  const terminalMap = new Map(terminals.map((t) => [t.id, t]));
  const seenKeys = new Set();
  const entries = [];

  // 1. Primary `sales` collection
  for (const s of salesList) {
    if (!s) continue;
    const id = String(s.id || "");
    const billNo = String(s.billNo || s.invoiceId || "");
    const onlineOrderId = String(s.onlineOrderId || "");

    if (id) seenKeys.add(`id:${id}`);
    if (billNo) seenKeys.add(`bill:${billNo}`);
    if (onlineOrderId) seenKeys.add(`online:${onlineOrderId}`);

    const status = String(s.transactionStatus || s.status || "completed").toLowerCase();
    const txType = String(s.transactionType || s.type || "sale").toLowerCase();
    const tId = s.terminalId || (s.orderType === "ONLINE" || onlineOrderId ? "online_store" : "legacy_counter");
    const termObj = terminalMap.get(tId);

    entries.push({
      id: id || billNo,
      source: onlineOrderId || s.orderType === "ONLINE" ? "online" : "pos",
      type: txType,
      status,
      billNo: billNo || id.slice(-6).toUpperCase(),
      createdAtMs: toMillis(s.createdAtMs || s.createdAt || s.billDate),
      grossAmount: round2(s.grossTotal ?? s.subtotal ?? s.totalAmount ?? s.total ?? 0),
      totalAmount: round2(s.totalAmount ?? s.total ?? 0),
      discountTotal: round2(Number(s.discountTotal || 0) + Number(s.loyaltyDiscount || 0)),
      taxTotal: round2(s.taxTotal || 0),
      refundAmount: status === "refunded" || txType === "refund" ? round2(s.refundAmount ?? s.totalAmount ?? s.total ?? 0) : 0,
      items: Array.isArray(s.items) ? s.items : [],
      paymentMethod: s.paymentMethod || s.paymentMode || "Cash",
      paymentBucket: normalizePaymentBucket(s.paymentMethod || s.paymentMode),
      paymentStatus: s.paymentStatus || (normalizePaymentBucket(s.paymentMethod || s.paymentMode) === "credit" ? "CREDIT_DUE" : "SUCCESS"),
      terminalId: tId,
      terminalName: s.terminalName || termObj?.name || (tId === "online_store" ? "Online Shopping" : "Main Counter"),
      terminalCode: s.terminalCode || termObj?.code || (tId === "online_store" ? "WEB" : "MAIN"),
      customerName: s.customerName || "Walk-in Customer",
      customerPhone: s.customerPhone || "",
      staffId: s.staffId || "OWNER",
      staffName: s.staffName || s.billedBy || "Owner",
      raw: s,
    });
  }

  // 2. Terminal subcollection transactions (only if not already represented by `sales`)
  for (const txn of terminalTransactions) {
    if (!txn) continue;
    const saleDocId = String(txn.saleDocId || "");
    const billNo = String(txn.billNo || "");
    const txType = String(txn.type || "sale").toLowerCase();

    // Refunds / cancellations from terminal transactions are always needed if sale status isn't already counted as refunded
    const isDuplicateSale =
      txType === "sale" &&
      ((saleDocId && seenKeys.has(`id:${saleDocId}`)) || (billNo && seenKeys.has(`bill:${billNo}`)));
    if (isDuplicateSale) continue;

    if (txType === "refund" && saleDocId && seenKeys.has(`refund:${saleDocId}`)) continue;
    if (txType === "refund" && saleDocId) seenKeys.add(`refund:${saleDocId}`);

    const tId = txn.terminalId || "legacy_counter";
    const termObj = terminalMap.get(tId);
    const amt = round2(txn.amount || 0);

    entries.push({
      id: `txn_${txn.id}`,
      source: "pos_terminal",
      type: txType,
      status: String(txn.status || "completed").toLowerCase(),
      billNo: billNo || txn.id,
      createdAtMs: toMillis(txn.createdAtMs || txn.createdAt),
      grossAmount: amt,
      totalAmount: amt,
      discountTotal: round2(txn.discountTotal || 0),
      taxTotal: round2(txn.taxTotal || 0),
      refundAmount: txType === "refund" ? amt : 0,
      items: Array.isArray(txn.items) ? txn.items : [],
      paymentMethod: txn.paymentMethod || "Cash",
      paymentBucket: txn.paymentBucket || normalizePaymentBucket(txn.paymentMethod),
      paymentStatus: txn.paymentStatus || "SUCCESS",
      terminalId: tId,
      terminalName: txn.terminalName || termObj?.name || "POS Terminal",
      terminalCode: txn.terminalCode || termObj?.code || "TRM",
      customerName: txn.customerName || "Walk-in Customer",
      customerPhone: txn.customerPhone || "",
      staffId: txn.staffId || "OWNER",
      staffName: txn.staffName || "Staff",
      raw: txn,
    });
  }

  // 3. Online orders (only Delivered/Paid orders NOT already recorded in `sales`)
  for (const ord of onlineOrders) {
    if (!ord) continue;
    const ordId = String(ord.id || ord.orderDocId || "");
    const ordNo = String(ord.orderId || ord.billNo || "");
    if ((ordId && seenKeys.has(`online:${ordId}`)) || (ordNo && seenKeys.has(`bill:${ordNo}`))) {
      continue;
    }

    const status = String(ord.status || "").toLowerCase();
    const isRejectedOrCancelled = status === "rejected" || status === "cancelled";
    if (isRejectedOrCancelled) continue;

    const isPaidOnline =
      status === "delivered" ||
      String(ord.paymentStatus || "").toLowerCase() === "paid" ||
      String(ord.paymentStatus || "").toLowerCase() === "success";
    if (!isPaidOnline) continue;

    if (ordId) seenKeys.add(`online:${ordId}`);

    const totalAmt = round2(ord.totalAmount ?? ord.total ?? 0);
    const tId = ord.terminalId || "online_store";
    const termObj = terminalMap.get(tId);

    entries.push({
      id: `online_${ordId}`,
      source: "online",
      type: "sale",
      status: "completed",
      billNo: ordNo || `ONL-${ordId.slice(-6).toUpperCase()}`,
      createdAtMs: toMillis(ord.deliveredAt || ord.updatedAt || ord.createdAtMs || ord.createdAt),
      grossAmount: round2(ord.subtotal ?? totalAmt),
      totalAmount: totalAmt,
      discountTotal: round2(ord.discountTotal || 0),
      taxTotal: round2(ord.taxTotal || 0),
      refundAmount: 0,
      items: Array.isArray(ord.items) ? ord.items : [],
      paymentMethod: ord.paymentMode || ord.paymentMethod || "ONLINE",
      paymentBucket: normalizePaymentBucket(ord.paymentMode || ord.paymentMethod || "ONLINE"),
      paymentStatus: "SUCCESS",
      terminalId: tId,
      terminalName: termObj?.name || "Online Shopping",
      terminalCode: termObj?.code || "WEB",
      customerName: ord.customerName || "Online Customer",
      customerPhone: ord.customerPhone || "",
      staffId: "ONLINE",
      staffName: "Online Store",
      raw: ord,
    });
  }

  return entries;
}

/**
 * Deduplicates `purchases` against legacy `invoices`/`global_invoices` so purchases are NEVER counted twice.
 */
export function buildDeduplicatedPurchases(purchasesList = [], invoicesList = []) {
  const seenBills = new Set();
  const result = [];

  for (const p of purchasesList) {
    if (!p) continue;
    const bNo = String(p.billNo || p.invoiceId || p.id || "").trim();
    if (bNo) seenBills.add(bNo.toLowerCase());

    const totalAmount = round2(p.totalAmount ?? p.total ?? Number(p.qty || 0) * Number(p.rate || p.purchasePrice || 0));
    const isCredit = normalizePaymentBucket(p.paymentMode || p.paymentMethod) === "credit";
    const paidAmount =
      p.paidAmount !== undefined && p.paidAmount !== null
        ? round2(Math.min(totalAmount, Number(p.paidAmount)))
        : isCredit
        ? 0
        : totalAmount;
    const pendingAmount = round2(Math.max(0, subMoney(totalAmount, paidAmount)));

    result.push({
      id: p.id,
      billNo: bNo || `PUR-${String(p.id || "").slice(-6).toUpperCase()}`,
      supplierName: String(p.supplierName || "Market / Vendor").trim(),
      supplierId: p.supplierId || String(p.supplierName || "market_vendor").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      itemName: p.itemName || "Stock Purchase",
      category: p.category || "Purchase",
      qty: Number(p.qty || 1),
      unit: p.unit || "unit",
      rate: round2(p.rate || p.purchasePrice || 0),
      totalAmount,
      paidAmount,
      pendingAmount,
      paymentMode: p.paymentMode || "Cash",
      paymentBucket: normalizePaymentBucket(p.paymentMode),
      paymentStatus: pendingAmount <= 0.01 ? "paid" : paidAmount > 0 ? "partial" : "pending",
      approvalStatus: p.paymentApprovalStatus || "approved",
      dueDate: p.dueDate || "",
      purchaseDate: p.purchaseDate || p.date || toIsoDateString(p.createdAt),
      createdAtMs: toMillis(p.createdAtMs || p.createdAt || p.purchaseDate || p.date),
      terminalId: p.terminalId || "legacy_counter",
      terminalName: p.terminalName || "Main Store",
      branchId: p.branchId || "main_branch",
      notes: p.notes || "",
      raw: p,
    });
  }

  // Only include legacy invoices that do NOT match any billNo in `purchases`
  for (const inv of invoicesList) {
    if (!inv) continue;
    const bNo = String(inv.billNo || inv.invoiceId || inv.id || "").trim();
    if (bNo && seenBills.has(bNo.toLowerCase())) continue;
    if (bNo) seenBills.add(bNo.toLowerCase());

    const totalAmount = round2(inv.total ?? inv.totalAmount ?? 0);
    const isCredit = normalizePaymentBucket(inv.paymentMode || inv.paymentMethod) === "credit";
    const paidAmount =
      inv.paidAmount !== undefined && inv.paidAmount !== null
        ? round2(Math.min(totalAmount, Number(inv.paidAmount)))
        : isCredit
        ? 0
        : totalAmount;
    const pendingAmount = round2(Math.max(0, subMoney(totalAmount, paidAmount)));

    result.push({
      id: `inv_${inv.id}`,
      isLegacyInvoice: true,
      billNo: bNo || `INV-${String(inv.id || "").slice(-6).toUpperCase()}`,
      supplierName: String(inv.supplierName || inv.vendorName || "Market / Vendor").trim(),
      supplierId: String(inv.supplierName || inv.vendorName || "market_vendor").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      itemName: Array.isArray(inv.items) && inv.items[0] ? inv.items[0].itemName || "Stock" : "Invoice Purchase",
      category: "Purchase",
      qty: Array.isArray(inv.items) ? inv.items.reduce((s, it) => s + Number(it.qty || 1), 0) : 1,
      unit: "unit",
      rate: totalAmount,
      totalAmount,
      paidAmount,
      pendingAmount,
      paymentMode: inv.paymentMode || "Cash",
      paymentBucket: normalizePaymentBucket(inv.paymentMode),
      paymentStatus: pendingAmount <= 0.01 ? "paid" : paidAmount > 0 ? "partial" : "pending",
      approvalStatus: "approved",
      dueDate: inv.dueDate || "",
      purchaseDate: toIsoDateString(inv.createdAt),
      createdAtMs: toMillis(inv.createdAtMs || inv.createdAt),
      terminalId: inv.terminalId || "legacy_counter",
      terminalName: inv.terminalName || "Main Store",
      branchId: inv.branchId || "main_branch",
      notes: inv.notes || "",
      raw: inv,
    });
  }

  return result.sort((a, b) => b.createdAtMs - a.createdAtMs);
}

// ============================================================================
// CORE FINANCIAL COMPUTATION ENGINE (P&L, KPIs, TERMINAL, AR/AP, CASH & BANK)
// ============================================================================

/**
 * Computes complete, financially accurate analytics from real database records:
 * - Gross Sales, Sales Returns/Refunds, Discounts, Net Sales
 * - COGS from sold items & catalog fallback
 * - Gross Profit = Net Sales - COGS
 * - Other Income (approved/active non-reversed manual income entries, avoiding sales duplication)
 * - Operating Expenses (ONLY approved/paid expenses; unapproved/pending/rejected excluded!)
 * - Net Profit = Gross Profit + Other Income - Operating Expenses
 * - Cash in Hand, Bank Balance, Accounts Receivable, Accounts Payable
 * - Terminal-wise financial breakdown & Payment Method analysis
 */
export function computeFinancialSnapshot({
  salesList = [],
  terminalTransactions = [],
  onlineOrders = [],
  purchasesList = [],
  invoicesList = [],
  incomesList = [],
  expensesList = [],
  wasteRecords = [],
  customersList = [],
  bankAccounts = [],
  cashBankTxns = [],
  reconciliations = [],
  supplierPayments = [],
  terminalSessions = [],
  terminals = [],
  shopProducts = [],
  recipes = [],
  timeframe = "this_month",
  startDate = "",
  endDate = "",
  terminalFilter = "all",
  sessionContext = null,
  openingCashBalance = 0,
} = {}) {
  const bounds = getTimeframeBounds(timeframe, startDate, endDate);
  const authorizedTerminals = filterAuthorizedTerminals(terminals, sessionContext);

  const productCostMap = new Map();
  for (const p of shopProducts) {
    if (!p) continue;
    const cost = Number(p.makingCost ?? p.purchasePrice ?? p.costPrice ?? 0);
    if (cost > 0) {
      if (p.id) productCostMap.set(String(p.id), cost);
      const nameKey = String(p.itemName || p.name || "").trim().toLowerCase();
      if (nameKey) productCostMap.set(nameKey, cost);
    }
  }
  for (const r of recipes) {
    const cost = Number(r?.totalMakingCost || 0);
    if (cost > 0) {
      if (r.productId) productCostMap.set(String(r.productId), cost);
      if (r.productName) productCostMap.set(String(r.productName).trim().toLowerCase(), cost);
    }
  }

  const unifiedSales = buildUnifiedSalesEntries({
    salesList,
    terminalTransactions,
    onlineOrders,
    terminals: authorizedTerminals,
  });

  const deduplicatedPurchases = buildDeduplicatedPurchases(purchasesList, invoicesList);

  const matchesTerminalFilter = (tId) => {
    const effectiveId = tId || "legacy_counter";
    if (!isTerminalAllowed(effectiveId, sessionContext)) return false;
    if (terminalFilter === "all") return true;
    return effectiveId === terminalFilter;
  };

  // Terminal buckets
  const terminalBuckets = new Map();
  const ensureTerminalBucket = (tId, meta = {}) => {
    const key = tId || "legacy_counter";
    if (!terminalBuckets.has(key)) {
      const found = authorizedTerminals.find((t) => t.id === key);
      terminalBuckets.set(key, {
        terminalId: key,
        terminalName: found?.name || meta.terminalName || (key === "online_store" ? "Online Shopping" : "Main Counter"),
        terminalCode: found?.code || meta.terminalCode || (key === "online_store" ? "WEB" : "MAIN"),
        ordersCount: 0,
        grossSales: 0,
        salesReturns: 0,
        discounts: 0,
        taxTotal: 0,
        netSales: 0,
        cogs: 0,
        grossProfit: 0,
        otherIncome: 0,
        expenses: 0,
        wasteLoss: 0,
        netProfit: 0,
        cashCollected: 0,
        upiCollected: 0,
        cardCollected: 0,
        bankCollected: 0,
        creditSales: 0,
        purchasesTotal: 0,
      });
    }
    return terminalBuckets.get(key);
  };

  for (const t of authorizedTerminals) {
    if (terminalFilter === "all" || terminalFilter === t.id) {
      ensureTerminalBucket(t.id, { terminalName: t.name, terminalCode: t.code });
    }
  }

  // 1. Revenue, Returns, Discounts, COGS (Timeframe & Terminal filtered)
  let grossSalesRevenue = 0;
  let salesReturns = 0;
  let discountsTotal = 0;
  let taxCollected = 0;
  let cogsTotal = 0;
  let cancelledOrdersAmount = 0;
  let completedOrdersCount = 0;

  const paymentMethodTotals = { cash: 0, upi: 0, card: 0, bank: 0, credit: 0 };

  for (const entry of unifiedSales) {
    if (!matchesTerminalFilter(entry.terminalId)) continue;
    if (!isWithinTimeframe(entry.createdAtMs, bounds)) continue;

    if (entry.status === "cancelled" || entry.type === "cancellation") {
      cancelledOrdersAmount = addMoney(cancelledOrdersAmount, entry.totalAmount);
      continue;
    }

    const bucket = ensureTerminalBucket(entry.terminalId, entry);

    if (entry.type === "refund" || entry.status === "refunded") {
      const refAmt = round2(entry.refundAmount || entry.totalAmount);
      salesReturns = addMoney(salesReturns, refAmt);
      bucket.salesReturns = addMoney(bucket.salesReturns, refAmt);
      continue;
    }

    // Completed sale
    completedOrdersCount += 1;
    const totalAmt = round2(entry.totalAmount);
    const discAmt = round2(entry.discountTotal);
    const taxAmt = round2(entry.taxTotal);
    // Gross before discount if subtotal exists, else total + discount
    const grossLine = round2(
      entry.grossAmount >= totalAmt ? entry.grossAmount : addMoney(totalAmt, discAmt)
    );

    let saleCogs = 0;
    for (const it of entry.items) {
      const q = Math.max(1, Number(it.qty ?? it.quantity ?? 1) || 1);
      const unitCost =
        Number(it.purchasePrice || it.makingCost || 0) ||
        productCostMap.get(String(it.productId || it.id || "")) ||
        productCostMap.get(String(it.itemName || it.name || "").trim().toLowerCase()) ||
        0;
      if (unitCost > 0) {
        saleCogs = addMoney(saleCogs, round2(unitCost * q));
      }
    }

    grossSalesRevenue = addMoney(grossSalesRevenue, grossLine);
    discountsTotal = addMoney(discountsTotal, discAmt);
    taxCollected = addMoney(taxCollected, taxAmt);
    cogsTotal = addMoney(cogsTotal, saleCogs);

    bucket.ordersCount += 1;
    bucket.grossSales = addMoney(bucket.grossSales, grossLine);
    bucket.discounts = addMoney(bucket.discounts, discAmt);
    bucket.taxTotal = addMoney(bucket.taxTotal, taxAmt);
    bucket.cogs = addMoney(bucket.cogs, saleCogs);

    const pb = entry.paymentBucket || "cash";
    paymentMethodTotals[pb] = addMoney(paymentMethodTotals[pb] || 0, totalAmt);
    if (pb === "cash") bucket.cashCollected = addMoney(bucket.cashCollected, totalAmt);
    else if (pb === "upi") bucket.upiCollected = addMoney(bucket.upiCollected, totalAmt);
    else if (pb === "card") bucket.cardCollected = addMoney(bucket.cardCollected, totalAmt);
    else if (pb === "bank") bucket.bankCollected = addMoney(bucket.bankCollected, totalAmt);
    else if (pb === "credit") bucket.creditSales = addMoney(bucket.creditSales, totalAmt);
  }

  // Net Sales = Gross Sales Revenue - Sales Returns - Discounts
  const netSales = round2(Math.max(0, subMoney(subMoney(grossSalesRevenue, salesReturns), discountsTotal)));
  const grossProfit = round2(subMoney(netSales, cogsTotal));

  // 2. Manual Other Income (excluding auto-duplicate POS/Online sales if tagged as sourceType='pos_sale' or 'online_order' already in sales)
  let otherIncomeTotal = 0;
  const activeIncomes = [];
  for (const inc of incomesList) {
    if (!inc || inc.isReversed || inc.status === "reversed" || inc.status === "deleted") continue;
    // Prevent counting synced sales twice
    if (inc.sourceType === "pos_sale" || inc.sourceType === "online_order") continue;
    if (!matchesTerminalFilter(inc.terminalId)) continue;
    const ms = toMillis(inc.incomeDate || inc.createdAtMs || inc.createdAt);
    if (!isWithinTimeframe(ms, bounds)) continue;

    const amt = round2(inc.amount || 0);
    otherIncomeTotal = addMoney(otherIncomeTotal, amt);
    const bucket = ensureTerminalBucket(inc.terminalId, inc);
    bucket.otherIncome = addMoney(bucket.otherIncome, amt);
    activeIncomes.push({ ...inc, amount: amt, createdAtMs: ms });
  }

  // 3. Operating Expenses (STRICTLY APPROVED or PAID only; unapproved/pending/rejected excluded!)
  let approvedExpensesTotal = 0;
  let pendingExpensesTotal = 0;
  let pendingExpensesCount = 0;
  const expensesByCategory = {};
  const approvedExpenses = [];

  for (const exp of expensesList) {
    if (!exp || exp.status === EXPENSE_STATUS.REVERSED) continue;
    if (!matchesTerminalFilter(exp.terminalId)) continue;
    const ms = toMillis(exp.expenseDate || exp.createdAtMs || exp.createdAt);
    if (!isWithinTimeframe(ms, bounds)) continue;

    const amt = round2(exp.amount || 0);
    const st = String(exp.status || EXPENSE_STATUS.PENDING_APPROVAL).toLowerCase();

    if (st === EXPENSE_STATUS.PENDING_APPROVAL) {
      pendingExpensesTotal = addMoney(pendingExpensesTotal, amt);
      pendingExpensesCount += 1;
      continue;
    }
    if (st === EXPENSE_STATUS.REJECTED) {
      continue;
    }
    if (st === EXPENSE_STATUS.APPROVED || st === EXPENSE_STATUS.PAID) {
      approvedExpensesTotal = addMoney(approvedExpensesTotal, amt);
      const cat = exp.category || "Other Expenses";
      expensesByCategory[cat] = addMoney(expensesByCategory[cat] || 0, amt);
      const bucket = ensureTerminalBucket(exp.terminalId, exp);
      bucket.expenses = addMoney(bucket.expenses, amt);
      approvedExpenses.push({ ...exp, amount: amt, createdAtMs: ms });
    }
  }

  // Waste / Spoilage operational loss
  let wasteLossTotal = 0;
  for (const w of wasteRecords) {
    if (!w) continue;
    if (!matchesTerminalFilter(w.terminalId)) continue;
    const ms = toMillis(w.createdAtMs || w.createdAt || w.date);
    if (!isWithinTimeframe(ms, bounds)) continue;
    const loss = round2(w.totalLoss ?? w.lossAmount ?? w.cost ?? 0);
    if (loss <= 0) continue;
    wasteLossTotal = addMoney(wasteLossTotal, loss);
    const bucket = ensureTerminalBucket(w.terminalId, w);
    bucket.wasteLoss = addMoney(bucket.wasteLoss, loss);
  }

  // Total Operating Expenses = Approved Expenses + Waste/Shrinkage (if any)
  const totalOperatingExpenses = addMoney(approvedExpensesTotal, wasteLossTotal);

  // Net Profit = Gross Profit + Other Income - Operating Expenses
  const netProfit = round2(subMoney(addMoney(grossProfit, otherIncomeTotal), totalOperatingExpenses));
  const totalRevenue = round2(addMoney(netSales, otherIncomeTotal));
  const profitMarginPercent = totalRevenue > 0 ? round2((netProfit / totalRevenue) * 100) : 0;

  // 4. Purchases & Accounts Payable (All-time outstanding + Timeframe purchase totals)
  let timeframePurchasesTotal = 0;
  let timeframePurchasesPaid = 0;
  let totalAccountsPayable = 0;
  const supplierMap = new Map();

  for (const pur of deduplicatedPurchases) {
    if (!matchesTerminalFilter(pur.terminalId)) continue;

    // Supplier AP aggregation (outstanding is cumulative across unpaid bills)
    const supKey = pur.supplierId || pur.supplierName.toLowerCase();
    if (!supplierMap.has(supKey)) {
      supplierMap.set(supKey, {
        supplierId: supKey,
        supplierName: pur.supplierName,
        totalPurchased: 0,
        totalPaid: 0,
        outstandingBalance: 0,
        billCount: 0,
        overdueCount: 0,
        nearestDueDate: "",
      });
    }
    const sup = supplierMap.get(supKey);
    sup.totalPurchased = addMoney(sup.totalPurchased, pur.totalAmount);
    sup.totalPaid = addMoney(sup.totalPaid, pur.paidAmount);
    sup.outstandingBalance = addMoney(sup.outstandingBalance, pur.pendingAmount);
    sup.billCount += 1;
    if (pur.pendingAmount > 0 && pur.dueDate) {
      const dueMs = toMillis(pur.dueDate);
      if (dueMs && dueMs < Date.now()) sup.overdueCount += 1;
      if (!sup.nearestDueDate || dueMs < toMillis(sup.nearestDueDate)) {
        sup.nearestDueDate = pur.dueDate;
      }
    }
    totalAccountsPayable = addMoney(totalAccountsPayable, pur.pendingAmount);

    if (isWithinTimeframe(pur.createdAtMs, bounds)) {
      timeframePurchasesTotal = addMoney(timeframePurchasesTotal, pur.totalAmount);
      timeframePurchasesPaid = addMoney(timeframePurchasesPaid, pur.paidAmount);
      const bucket = ensureTerminalBucket(pur.terminalId, pur);
      bucket.purchasesTotal = addMoney(bucket.purchasesTotal, pur.totalAmount);
    }
  }

  // 5. Accounts Receivable (Customer Khata & Credit Sales)
  let totalAccountsReceivable = 0;
  const receivableCustomers = [];
  const seenCustPhones = new Set();

  for (const c of customersList) {
    if (!c) continue;
    const due = round2(c.creditBalance || 0);
    if (due > 0) {
      totalAccountsReceivable = addMoney(totalAccountsReceivable, due);
      const phone = String(c.phone || c.id || "");
      if (phone) seenCustPhones.add(phone);
      receivableCustomers.push({
        id: c.id || phone,
        name: c.name || "Customer",
        phone,
        outstandingAmount: due,
        creditLimit: round2(c.creditLimit || 0),
        totalSpent: round2(c.totalSpent || 0),
        dueDate: c.creditDueDate || "",
        lastOrderAtMs: toMillis(c.lastOrderAt || c.updatedAt),
        status:
          c.creditDueDate && toMillis(c.creditDueDate) < Date.now()
            ? "overdue"
            : due > 0
            ? "pending"
            : "paid",
      });
    }
  }

  // 6. Cash in Hand & Bank Balance (All-time ledger balances so Cash/Bank KPIs are real running balances)
  let cashInHand = round2(openingCashBalance);
  let bankOpeningTotal = 0;
  const bankBalancesMap = new Map();

  for (const acc of bankAccounts) {
    if (!acc || acc.isActive === false) continue;
    const ob = round2(acc.openingBalance || 0);
    bankOpeningTotal = addMoney(bankOpeningTotal, ob);
    bankBalancesMap.set(acc.id, {
      ...acc,
      openingBalance: ob,
      currentBalance: ob,
    });
  }

  const primaryBankId = bankAccounts.find((b) => b.isPrimary && b.isActive !== false)?.id || bankAccounts[0]?.id || null;

  // Cash/UPI/Card inflows from ALL completed sales
  for (const entry of unifiedSales) {
    if (!isTerminalAllowed(entry.terminalId, sessionContext)) continue;
    if (entry.status === "cancelled" || entry.type === "cancellation") continue;
    const amt = round2(entry.totalAmount);
    if (entry.type === "refund" || entry.status === "refunded") {
      if (entry.paymentBucket === "cash") cashInHand = subMoney(cashInHand, amt);
      else if (primaryBankId && bankBalancesMap.has(primaryBankId)) {
        const b = bankBalancesMap.get(primaryBankId);
        b.currentBalance = subMoney(b.currentBalance, amt);
      }
      continue;
    }
    if (entry.paymentBucket === "cash") {
      cashInHand = addMoney(cashInHand, amt);
    } else if (entry.paymentBucket === "upi" || entry.paymentBucket === "card" || entry.paymentBucket === "bank") {
      if (primaryBankId && bankBalancesMap.has(primaryBankId)) {
        const b = bankBalancesMap.get(primaryBankId);
        b.currentBalance = addMoney(b.currentBalance, amt);
      }
    }
  }

  // Manual Other Income inflows
  for (const inc of incomesList) {
    if (!inc || inc.isReversed || inc.status === "reversed" || inc.status === "deleted") continue;
    if (inc.sourceType === "pos_sale" || inc.sourceType === "online_order") continue;
    const amt = round2(inc.amount || 0);
    const pb = normalizePaymentBucket(inc.paymentMethod);
    if (pb === "cash") {
      cashInHand = addMoney(cashInHand, amt);
    } else {
      const targetBankId = inc.bankAccountId || primaryBankId;
      if (targetBankId && bankBalancesMap.has(targetBankId)) {
        const b = bankBalancesMap.get(targetBankId);
        b.currentBalance = addMoney(b.currentBalance, amt);
      }
    }
  }

  // Paid Expenses outflows
  for (const exp of expensesList) {
    if (!exp || exp.status !== EXPENSE_STATUS.PAID) continue;
    const amt = round2(exp.amount || 0);
    const pb = normalizePaymentBucket(exp.paymentMethod);
    if (pb === "cash") {
      cashInHand = subMoney(cashInHand, amt);
    } else {
      const targetBankId = exp.bankAccountId || primaryBankId;
      if (targetBankId && bankBalancesMap.has(targetBankId)) {
        const b = bankBalancesMap.get(targetBankId);
        b.currentBalance = subMoney(b.currentBalance, amt);
      }
    }
  }

  // Purchases paid at purchase time (non-credit) + Paid Supplier Payments
  for (const pur of deduplicatedPurchases) {
    // Only deduct immediate non-credit purchase payouts (subsequent partial payments are in supplierPayments or tracked via cashBankTxns)
    if (pur.paymentBucket !== "credit" && pur.paidAmount > 0 && !pur.raw?.paidViaSupplierPaymentDoc) {
      if (pur.paymentBucket === "cash") {
        cashInHand = subMoney(cashInHand, pur.paidAmount);
      } else if (primaryBankId && bankBalancesMap.has(primaryBankId)) {
        const b = bankBalancesMap.get(primaryBankId);
        b.currentBalance = subMoney(b.currentBalance, pur.paidAmount);
      }
    }
  }

  for (const sp of supplierPayments) {
    if (!sp || sp.status !== SUPPLIER_PAYMENT_STATUS.PAID) continue;
    const amt = round2(sp.amount || 0);
    const pb = normalizePaymentBucket(sp.paymentMethod);
    if (pb === "cash") {
      cashInHand = subMoney(cashInHand, amt);
    } else {
      const targetBankId = sp.bankAccountId || primaryBankId;
      if (targetBankId && bankBalancesMap.has(targetBankId)) {
        const b = bankBalancesMap.get(targetBankId);
        b.currentBalance = subMoney(b.currentBalance, amt);
      }
    }
  }

  // Cash & Bank explicit transactions (cash_in, cash_out, bank_deposit, bank_withdrawal, bank_transfer, adjustment)
  for (const cbt of cashBankTxns) {
    if (!cbt || cbt.isReversed) continue;
    const amt = round2(cbt.amount || 0);
    if (amt <= 0) continue;
    switch (cbt.type) {
      case "cash_in":
        cashInHand = addMoney(cashInHand, amt);
        break;
      case "cash_out":
        cashInHand = subMoney(cashInHand, amt);
        break;
      case "bank_deposit": {
        cashInHand = subMoney(cashInHand, amt);
        const targetId = cbt.bankAccountId || primaryBankId;
        if (targetId && bankBalancesMap.has(targetId)) {
          const b = bankBalancesMap.get(targetId);
          b.currentBalance = addMoney(b.currentBalance, amt);
        }
        break;
      }
      case "bank_withdrawal": {
        cashInHand = addMoney(cashInHand, amt);
        const targetId = cbt.bankAccountId || primaryBankId;
        if (targetId && bankBalancesMap.has(targetId)) {
          const b = bankBalancesMap.get(targetId);
          b.currentBalance = subMoney(b.currentBalance, amt);
        }
        break;
      }
      case "bank_transfer": {
        if (cbt.fromBankAccountId && bankBalancesMap.has(cbt.fromBankAccountId)) {
          const fromB = bankBalancesMap.get(cbt.fromBankAccountId);
          fromB.currentBalance = subMoney(fromB.currentBalance, amt);
        }
        if (cbt.toBankAccountId && bankBalancesMap.has(cbt.toBankAccountId)) {
          const toB = bankBalancesMap.get(cbt.toBankAccountId);
          toB.currentBalance = addMoney(toB.currentBalance, amt);
        }
        break;
      }
      case "cash_adjustment": {
        // Explicit reconciliation adjustment (positive or negative signedAmount)
        const signed = round2(cbt.signedAmount ?? amt);
        cashInHand = addMoney(cashInHand, signed);
        break;
      }
      default:
        break;
    }
  }

  const bankAccountsWithBalance = Array.from(bankBalancesMap.values()).map((b) => ({
    ...b,
    currentBalance: round2(b.currentBalance),
  }));
  const totalBankBalance = round2(
    bankAccountsWithBalance.reduce((sum, b) => addMoney(sum, b.currentBalance), 0)
  );

  // Finalize terminal rows
  const byTerminal = Array.from(terminalBuckets.values()).map((b) => {
    const tNetSales = round2(Math.max(0, subMoney(subMoney(b.grossSales, b.salesReturns), b.discounts)));
    const tGrossProfit = round2(subMoney(tNetSales, b.cogs));
    const tOpExp = addMoney(b.expenses, b.wasteLoss);
    const tNetProfit = round2(subMoney(addMoney(tGrossProfit, b.otherIncome), tOpExp));
    return {
      ...b,
      netSales: tNetSales,
      grossProfit: tGrossProfit,
      operatingExpenses: tOpExp,
      netProfit: tNetProfit,
      marginPercent: tNetSales > 0 ? round2((tNetProfit / tNetSales) * 100) : 0,
    };
  });

  // Cash flow & Daily/Monthly time series for Charts
  const dailyMap = new Map();
  const monthlyMap = new Map();

  const ensureDay = (dateKey) => {
    if (!dailyMap.has(dateKey)) {
      dailyMap.set(dateKey, { date: dateKey, revenue: 0, expenses: 0, netProfit: 0, cashIn: 0, cashOut: 0 });
    }
    return dailyMap.get(dateKey);
  };
  const ensureMonth = (monthKey) => {
    if (!monthlyMap.has(monthKey)) {
      monthlyMap.set(monthKey, { month: monthKey, revenue: 0, expenses: 0, netProfit: 0, cashIn: 0, cashOut: 0 });
    }
    return monthlyMap.get(monthKey);
  };

  for (const entry of unifiedSales) {
    if (!matchesTerminalFilter(entry.terminalId)) continue;
    if (!isWithinTimeframe(entry.createdAtMs, bounds)) continue;
    if (entry.status === "cancelled" || entry.type === "cancellation") continue;
    const dayKey = toIsoDateString(entry.createdAtMs);
    const monthKey = dayKey.slice(0, 7);
    const dRec = ensureDay(dayKey);
    const mRec = ensureMonth(monthKey);
    if (entry.type === "refund" || entry.status === "refunded") {
      const ref = round2(entry.refundAmount || entry.totalAmount);
      dRec.revenue = subMoney(dRec.revenue, ref);
      mRec.revenue = subMoney(mRec.revenue, ref);
      dRec.cashOut = addMoney(dRec.cashOut, ref);
      mRec.cashOut = addMoney(mRec.cashOut, ref);
    } else {
      const amt = round2(entry.totalAmount);
      dRec.revenue = addMoney(dRec.revenue, amt);
      mRec.revenue = addMoney(mRec.revenue, amt);
      if (entry.paymentBucket !== "credit") {
        dRec.cashIn = addMoney(dRec.cashIn, amt);
        mRec.cashIn = addMoney(mRec.cashIn, amt);
      }
    }
  }

  for (const inc of activeIncomes) {
    const dayKey = toIsoDateString(inc.createdAtMs);
    const monthKey = dayKey.slice(0, 7);
    const dRec = ensureDay(dayKey);
    const mRec = ensureMonth(monthKey);
    dRec.revenue = addMoney(dRec.revenue, inc.amount);
    mRec.revenue = addMoney(mRec.revenue, inc.amount);
    dRec.cashIn = addMoney(dRec.cashIn, inc.amount);
    mRec.cashIn = addMoney(mRec.cashIn, inc.amount);
  }

  for (const exp of approvedExpenses) {
    const dayKey = toIsoDateString(exp.createdAtMs);
    const monthKey = dayKey.slice(0, 7);
    const dRec = ensureDay(dayKey);
    const mRec = ensureMonth(monthKey);
    dRec.expenses = addMoney(dRec.expenses, exp.amount);
    mRec.expenses = addMoney(mRec.expenses, exp.amount);
    if (exp.status === EXPENSE_STATUS.PAID) {
      dRec.cashOut = addMoney(dRec.cashOut, exp.amount);
      mRec.cashOut = addMoney(mRec.cashOut, exp.amount);
    }
  }

  const dailySeries = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ ...d, netProfit: subMoney(d.revenue, d.expenses) }));

  const monthlySeries = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ ...m, netProfit: subMoney(m.revenue, m.expenses) }));

  // Latest cash reconciliation mismatches
  const openDiscrepanciesCount = reconciliations.filter(
    (r) => Math.abs(Number(r.difference || 0)) >= 0.01 && r.resolutionStatus !== "resolved"
  ).length;

  const pendingSupplierApprovals = supplierPayments.filter(
    (sp) => sp.status === SUPPLIER_PAYMENT_STATUS.PENDING_APPROVAL
  ).length;

  return {
    kpis: {
      totalRevenue,
      grossSalesRevenue,
      salesReturns,
      discountsTotal,
      taxCollected,
      netSales,
      cogsTotal,
      grossProfit,
      otherIncomeTotal,
      approvedExpensesTotal,
      wasteLossTotal,
      totalOperatingExpenses,
      netProfit,
      profitMarginPercent,
      cashInHand: round2(cashInHand),
      bankBalance: totalBankBalance,
      accountsReceivable: round2(totalAccountsReceivable),
      accountsPayable: round2(totalAccountsPayable),
      pendingExpensesCount,
      pendingExpensesTotal,
      pendingSupplierApprovals,
      openDiscrepanciesCount,
      completedOrdersCount,
      cancelledOrdersAmount,
      timeframePurchasesTotal,
      timeframePurchasesPaid,
    },
    expensesByCategory,
    paymentMethodTotals,
    byTerminal,
    dailySeries,
    monthlySeries,
    unifiedSales: unifiedSales.filter(
      (e) => matchesTerminalFilter(e.terminalId) && isWithinTimeframe(e.createdAtMs, bounds)
    ),
    deduplicatedPurchases,
    suppliers: Array.from(supplierMap.values()).sort((a, b) => b.outstandingBalance - a.outstandingBalance),
    receivableCustomers: receivableCustomers.sort((a, b) => b.outstandingAmount - a.outstandingAmount),
    bankAccountsWithBalance,
    terminalSessions,
  };
}

/**
 * Evaluates Budget vs Actual utilization for a list of budgets against real expenses.
 */
export function evaluateBudgetsVsActual(budgets = [], expensesList = [], sessionContext = null) {
  return budgets
    .filter((b) => b && isTerminalAllowed(b.terminalId || "all", sessionContext))
    .map((budget) => {
      const periodType = budget.periodType || "monthly"; // "monthly" | "annual"
      const periodKey = String(budget.periodKey || ""); // e.g. "2026-11" or "2026"
      const targetTerminal = budget.terminalId || "all";
      const targetCategory = budget.category || "All";

      let actualSpent = 0;
      for (const exp of expensesList) {
        if (!exp || exp.status === EXPENSE_STATUS.REVERSED) continue;
        const st = String(exp.status || "").toLowerCase();
        if (st !== EXPENSE_STATUS.APPROVED && st !== EXPENSE_STATUS.PAID) continue;

        if (targetTerminal !== "all" && (exp.terminalId || "legacy_counter") !== targetTerminal) continue;
        if (targetCategory !== "All" && (exp.category || "Other Expenses") !== targetCategory) continue;

        const iso = toIsoDateString(exp.expenseDate || exp.createdAtMs || exp.createdAt);
        if (periodType === "monthly" && periodKey && !iso.startsWith(periodKey)) continue;
        if (periodType === "annual" && periodKey && !iso.startsWith(periodKey.slice(0, 4))) continue;

        actualSpent = addMoney(actualSpent, exp.amount || 0);
      }

      const allocated = round2(budget.allocatedAmount || 0);
      const remaining = round2(subMoney(allocated, actualSpent));
      const utilizationPct = allocated > 0 ? round2((actualSpent / allocated) * 100) : 0;
      const isExceeded = actualSpent > allocated && allocated > 0;
      const isWarning = !isExceeded && utilizationPct >= (Number(budget.alertThresholdPercent) || 85);

      return {
        ...budget,
        allocatedAmount: allocated,
        actualSpent,
        remaining,
        utilizationPct,
        isExceeded,
        isWarning,
        healthStatus: isExceeded ? "exceeded" : isWarning ? "warning" : "healthy",
      };
    });
}

// ============================================================================
// FIRESTORE REAL-TIME SUBSCRIPTIONS
// ============================================================================

export function subscribeFinanceCollection(db, shopId, subCollection, onData, onError) {
  if (!db || !shopId || !subCollection) {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, "users", shopId, subCollection),
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => toMillis(b.createdAtMs || b.createdAt) - toMillis(a.createdAtMs || a.createdAt));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
      else console.warn(`Subscription warning (${subCollection}):`, err?.message);
    }
  );
}

// ============================================================================
// AUDIT LOGGING & TARGETED NOTIFICATIONS
// ============================================================================

export async function appendFinanceAuditLog(
  db,
  shopId,
  {
    action,
    entityType,
    entityId,
    reference = "",
    summary = "",
    previousValues = null,
    newValues = null,
    actorContext,
  }
) {
  if (!db || !shopId) return null;
  const payload = {
    shopId,
    action: String(action || "update"),
    entityType: String(entityType || "transaction"),
    entityId: String(entityId || ""),
    reference: String(reference || ""),
    summary: String(summary || ""),
    previousValues: previousValues ? JSON.parse(JSON.stringify(previousValues)) : null,
    newValues: newValues ? JSON.parse(JSON.stringify(newValues)) : null,
    actorId: actorContext?.actorId || "OWNER",
    actorName: actorContext?.actorName || "Store Owner",
    actorRole: actorContext?.role || ROLE_IDS.OWNER,
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(db, "users", shopId, "finance_audit_logs"), payload);
  return ref.id;
}

export async function dispatchFinanceNotification(
  db,
  shopId,
  {
    type,
    title,
    body,
    targetRoles = ["finance_manager", "owner"],
    targetTab = "overview",
    entityType = "",
    entityId = "",
    severity = "info",
    data = {},
  }
) {
  if (!db || !shopId) return null;
  const nowMs = Date.now();
  const payload = {
    shopId,
    type: String(type || "finance_alert"),
    title: String(title || "Finance Alert"),
    body: String(body || ""),
    targetRoles,
    targetRoute: "/finance",
    targetTab,
    entityType,
    entityId,
    severity, // "info" | "warning" | "critical" | "success"
    data: {
      ...data,
      targetTab,
      entityType,
      entityId,
    },
    read: false,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(db, "users", shopId, "owner_notifications"), payload);
  return ref.id;
}

// ============================================================================
// INCOME MANAGEMENT CRUD (WITH DUPLICATE PREVENTION & REVERSAL)
// ============================================================================

export async function saveIncomeEntry(db, shopId, payload, actorContext, editingId = null) {
  if (!hasFinancePermission(actorContext, "manage_income")) {
    throw new Error("Permission denied: You cannot create or edit income entries.");
  }
  const amount = round2(payload.amount);
  if (amount <= 0) throw new Error("Income amount must be greater than zero.");
  const refNum = String(payload.referenceNumber || "").trim();
  const finalRef = refNum || generateReferenceCode("INC");

  // Duplicate reference check
  const existingSnap = await getDocs(
    query(collection(db, "users", shopId, "finance_incomes"), where("referenceNumber", "==", finalRef))
  );
  const dup = existingSnap.docs.find((d) => d.id !== editingId && !d.data().isReversed);
  if (dup) {
    throw new Error(`Duplicate income reference "${finalRef}" already exists.`);
  }

  const recordData = {
    shopId,
    category: String(payload.category || "Other Income").trim(),
    description: String(payload.description || "").trim(),
    amount,
    incomeDate: String(payload.incomeDate || toIsoDateString(Date.now())),
    paymentMethod: String(payload.paymentMethod || "Cash"),
    paymentBucket: normalizePaymentBucket(payload.paymentMethod),
    bankAccountId: payload.bankAccountId || null,
    referenceNumber: finalRef,
    terminalId: payload.terminalId || "legacy_counter",
    terminalName: payload.terminalName || "Main Counter",
    receiptUrl: payload.receiptUrl || "",
    receiptName: payload.receiptName || "",
    sourceType: "manual",
    status: "recorded",
    isReversed: false,
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (editingId) {
    const docRef = doc(db, "users", shopId, "finance_incomes", editingId);
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : null;
    await updateDoc(docRef, recordData);
    await appendFinanceAuditLog(db, shopId, {
      action: "edit",
      entityType: "income",
      entityId: editingId,
      reference: finalRef,
      summary: `Edited income (${recordData.category}) ₹${amount}`,
      previousValues: prev ? { amount: prev.amount, category: prev.category, referenceNumber: prev.referenceNumber } : null,
      newValues: { amount, category: recordData.category, referenceNumber: finalRef },
      actorContext,
    });
    return editingId;
  }

  const newDoc = {
    ...recordData,
    createdById: actorContext?.actorId || "OWNER",
    createdByName: actorContext?.actorName || "Store Owner",
    createdByRole: actorContext?.role || ROLE_IDS.OWNER,
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  };
  const added = await addDoc(collection(db, "users", shopId, "finance_incomes"), newDoc);
  await appendFinanceAuditLog(db, shopId, {
    action: "create",
    entityType: "income",
    entityId: added.id,
    reference: finalRef,
    summary: `Recorded income (${recordData.category}) ₹${amount}`,
    newValues: { amount, category: recordData.category, paymentMethod: recordData.paymentMethod, terminalId: recordData.terminalId },
    actorContext,
  });
  return added.id;
}

export async function reverseIncomeEntry(db, shopId, incomeId, reason, actorContext) {
  if (!hasFinancePermission(actorContext, "delete_income")) {
    throw new Error("Permission denied: Only Finance Manager or Admin can reverse/delete income entries.");
  }
  const docRef = doc(db, "users", shopId, "finance_incomes", incomeId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Income record not found.");
  const prev = snap.data();
  await updateDoc(docRef, {
    isReversed: true,
    status: "reversed",
    reversalReason: String(reason || "Authorized reversal"),
    reversedById: actorContext?.actorId || "OWNER",
    reversedByName: actorContext?.actorName || "Owner",
    reversedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  await appendFinanceAuditLog(db, shopId, {
    action: "reversal",
    entityType: "income",
    entityId: incomeId,
    reference: prev.referenceNumber || incomeId,
    summary: `Reversed income ₹${prev.amount}: ${reason || "Authorized reversal"}`,
    previousValues: { status: prev.status, amount: prev.amount },
    newValues: { status: "reversed", isReversed: true },
    actorContext,
  });
}

// ============================================================================
// EXPENSE MANAGEMENT & APPROVAL WORKFLOW
// ============================================================================

export async function submitExpenseRequest(db, shopId, payload, actorContext) {
  if (!hasFinancePermission(actorContext, "submit_expense")) {
    throw new Error("Permission denied: You cannot submit expense requests.");
  }
  const amount = round2(payload.amount);
  if (amount <= 0) throw new Error("Expense amount must be greater than zero.");

  const refNum = String(payload.referenceNumber || "").trim() || generateReferenceCode("EXP");
  const isOwnerDirect = !actorContext?.isStaff && payload.autoApprove === true;
  const status = isOwnerDirect ? EXPENSE_STATUS.APPROVED : EXPENSE_STATUS.PENDING_APPROVAL;

  const docData = {
    shopId,
    referenceNumber: refNum,
    category: String(payload.category || "Other Expenses"),
    description: String(payload.description || "").trim(),
    amount,
    expenseDate: String(payload.expenseDate || toIsoDateString(Date.now())),
    paymentMethod: String(payload.paymentMethod || "Cash"),
    paymentBucket: normalizePaymentBucket(payload.paymentMethod),
    bankAccountId: payload.bankAccountId || null,
    vendorName: String(payload.vendorName || "").trim(),
    terminalId: payload.terminalId || "legacy_counter",
    terminalName: payload.terminalName || "Main Counter",
    receiptUrl: payload.receiptUrl || "",
    receiptName: payload.receiptName || "",
    status,
    requestedById: actorContext?.actorId || "OWNER",
    requestedByName: actorContext?.actorName || "Staff",
    requestedByRole: actorContext?.role || ROLE_IDS.OWNER,
    approvedById: isOwnerDirect ? actorContext?.actorId || "OWNER" : null,
    approvedByName: isOwnerDirect ? actorContext?.actorName || "Owner" : null,
    approvedAtMs: isOwnerDirect ? Date.now() : null,
    approvalHistory: [
      {
        action: "submitted",
        actorId: actorContext?.actorId || "OWNER",
        actorName: actorContext?.actorName || "Staff",
        actorRole: actorContext?.role || ROLE_IDS.OWNER,
        timestampMs: Date.now(),
        note: payload.notes || "Expense request submitted",
      },
      ...(isOwnerDirect
        ? [
            {
              action: "approved",
              actorId: actorContext?.actorId || "OWNER",
              actorName: actorContext?.actorName || "Owner",
              actorRole: ROLE_IDS.OWNER,
              timestampMs: Date.now(),
              note: "Approved directly by Store Owner",
            },
          ]
        : []),
    ],
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const added = await addDoc(collection(db, "users", shopId, "finance_expenses"), docData);
  await appendFinanceAuditLog(db, shopId, {
    action: "create",
    entityType: "expense",
    entityId: added.id,
    reference: refNum,
    summary: `Expense request (${docData.category}) ₹${amount} submitted by ${docData.requestedByName}`,
    newValues: { amount, category: docData.category, status },
    actorContext,
  });

  if (status === EXPENSE_STATUS.PENDING_APPROVAL) {
    const isLarge = amount >= LARGE_EXPENSE_ALERT_THRESHOLD;
    await dispatchFinanceNotification(db, shopId, {
      type: isLarge ? "large_expense_request" : "expense_approval_request",
      title: isLarge
        ? `🚨 Large Expense Request: ₹${amount.toLocaleString("en-IN")}`
        : `🧾 New Expense Approval Request: ₹${amount.toLocaleString("en-IN")}`,
      body: `${docData.category} • "${docData.description || docData.vendorName || "Expense"}" requested by ${docData.requestedByName}`,
      targetRoles: isLarge ? ["finance_manager", "owner"] : ["finance_manager", "owner"],
      targetTab: "expenses",
      entityType: "expense",
      entityId: added.id,
      severity: isLarge ? "warning" : "info",
    });
  }

  return added.id;
}

export async function reviewExpenseRequest(db, shopId, expenseId, decision, note, actorContext) {
  const docRef = doc(db, "users", shopId, "finance_expenses", expenseId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Expense record not found.");
  const exp = { id: snap.id, ...snap.data() };

  if (exp.status !== EXPENSE_STATUS.PENDING_APPROVAL) {
    throw new Error(`Expense is already "${exp.status}" and cannot be reviewed again.`);
  }

  const check = canApproveExpenseRecord(actorContext, exp);
  if (!check.allowed) {
    throw new Error(check.reason);
  }

  const isApprove = decision === "approve";
  const nextStatus = isApprove ? EXPENSE_STATUS.APPROVED : EXPENSE_STATUS.REJECTED;
  const nowMs = Date.now();
  const history = Array.isArray(exp.approvalHistory) ? [...exp.approvalHistory] : [];
  history.push({
    action: isApprove ? "approved" : "rejected",
    actorId: actorContext?.actorId || "OWNER",
    actorName: actorContext?.actorName || "Finance Manager",
    actorRole: actorContext?.role || ROLE_IDS.FINANCE_MANAGER,
    timestampMs: nowMs,
    note: String(note || (isApprove ? "Approved for payment" : "Rejected")),
  });

  await updateDoc(docRef, {
    status: nextStatus,
    approvedById: actorContext?.actorId || "OWNER",
    approvedByName: actorContext?.actorName || "Finance Manager",
    approvedByRole: actorContext?.role || ROLE_IDS.FINANCE_MANAGER,
    approvedAtMs: nowMs,
    reviewNote: String(note || ""),
    approvalHistory: history,
    updatedAt: serverTimestamp(),
  });

  await appendFinanceAuditLog(db, shopId, {
    action: isApprove ? "approve" : "reject",
    entityType: "expense",
    entityId: expenseId,
    reference: exp.referenceNumber || expenseId,
    summary: `${isApprove ? "Approved" : "Rejected"} expense ₹${exp.amount} (${exp.category})`,
    previousValues: { status: exp.status },
    newValues: { status: nextStatus, approvedByName: actorContext?.actorName },
    actorContext,
  });

  await dispatchFinanceNotification(db, shopId, {
    type: isApprove ? "expense_approved" : "expense_rejected",
    title: isApprove
      ? `✅ Expense Approved: ₹${Number(exp.amount || 0).toLocaleString("en-IN")}`
      : `❌ Expense Rejected: ₹${Number(exp.amount || 0).toLocaleString("en-IN")}`,
    body: `${exp.category} (${exp.referenceNumber}) ${isApprove ? "approved — ready for payment recording" : `rejected: ${note || ""}`}`,
    targetRoles: ["finance_manager", "owner"],
    targetTab: "expenses",
    entityType: "expense",
    entityId: expenseId,
    severity: isApprove ? "success" : "warning",
  });
}

export async function recordExpensePayment(db, shopId, expenseId, paymentDetails, actorContext) {
  if (!hasFinancePermission(actorContext, "record_expense_payment")) {
    throw new Error("Permission denied: You cannot record expense payments.");
  }
  const docRef = doc(db, "users", shopId, "finance_expenses", expenseId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) throw new Error("Expense record not found.");
  const exp = snap.data();

  if (exp.status !== EXPENSE_STATUS.APPROVED) {
    throw new Error("Only approved expenses can be marked as paid.");
  }

  const nowMs = Date.now();
  const payMethod = paymentDetails.paymentMethod || exp.paymentMethod || "Cash";
  const history = Array.isArray(exp.approvalHistory) ? [...exp.approvalHistory] : [];
  history.push({
    action: "paid",
    actorId: actorContext?.actorId || "OWNER",
    actorName: actorContext?.actorName || "Finance Manager",
    actorRole: actorContext?.role || ROLE_IDS.FINANCE_MANAGER,
    timestampMs: nowMs,
    note: `Paid via ${payMethod}${paymentDetails.paymentReference ? ` (Ref: ${paymentDetails.paymentReference})` : ""}`,
  });

  await updateDoc(docRef, {
    status: EXPENSE_STATUS.PAID,
    paymentMethod: payMethod,
    paymentBucket: normalizePaymentBucket(payMethod),
    bankAccountId: paymentDetails.bankAccountId || exp.bankAccountId || null,
    paymentReference: String(paymentDetails.paymentReference || generateReferenceCode("PAY")),
    paidById: actorContext?.actorId || "OWNER",
    paidByName: actorContext?.actorName || "Accountant",
    paidAtMs: nowMs,
    approvalHistory: history,
    updatedAt: serverTimestamp(),
  });

  await appendFinanceAuditLog(db, shopId, {
    action: "pay",
    entityType: "expense",
    entityId: expenseId,
    reference: exp.referenceNumber || expenseId,
    summary: `Recorded payment of ₹${exp.amount} for ${exp.category} via ${payMethod}`,
    previousValues: { status: exp.status },
    newValues: { status: EXPENSE_STATUS.PAID, paymentMethod: payMethod },
    actorContext,
  });
}

// ============================================================================
// PURCHASE & SUPPLIER PAYMENT WORKFLOW (ATOMIC & NON-DUPLICATING)
// ============================================================================

export async function requestOrPaySupplierBill(
  db,
  shopId,
  { purchaseId, supplierName, billNo, amount, paymentMethod, bankAccountId, referenceNumber, notes, directPay = false },
  actorContext
) {
  if (!hasFinancePermission(actorContext, "manage_purchases_suppliers")) {
    throw new Error("Permission denied: You cannot manage supplier payments.");
  }
  const payAmt = round2(amount);
  if (payAmt <= 0) throw new Error("Payment amount must be greater than zero.");

  const canDirectlyPay = directPay && hasFinancePermission(actorContext, "approve_supplier_payment");
  const status = canDirectlyPay ? SUPPLIER_PAYMENT_STATUS.PAID : SUPPLIER_PAYMENT_STATUS.PENDING_APPROVAL;
  const refCode = String(referenceNumber || "").trim() || generateReferenceCode("SUPPAY");
  const nowMs = Date.now();

  const paymentRef = doc(collection(db, "users", shopId, "finance_supplier_payments"));

  if (canDirectlyPay && purchaseId && !String(purchaseId).startsWith("inv_")) {
    const purchaseRef = doc(db, "users", shopId, "purchases", purchaseId);
    await runTransaction(db, async (tx) => {
      const pSnap = await tx.get(purchaseRef);
      if (!pSnap.exists()) throw new Error("Purchase invoice not found.");
      const pData = pSnap.data();
      const total = round2(pData.totalAmount ?? pData.total ?? 0);
      const alreadyPaid = round2(pData.paidAmount ?? (normalizePaymentBucket(pData.paymentMode) === "credit" ? 0 : total));
      const remaining = round2(subMoney(total, alreadyPaid));
      if (payAmt > remaining + 0.01) {
        throw new Error(`Payment ₹${payAmt} exceeds pending balance ₹${remaining}.`);
      }
      const nextPaid = round2(addMoney(alreadyPaid, payAmt));
      const nextStatus = subMoney(total, nextPaid) <= 0.01 ? "paid" : "partial";

      tx.update(purchaseRef, {
        paidAmount: nextPaid,
        paymentStatus: nextStatus,
        paidViaSupplierPaymentDoc: true,
        lastPaymentAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });

      tx.set(paymentRef, {
        shopId,
        purchaseId,
        billNo: billNo || pData.billNo || "",
        supplierName: supplierName || pData.supplierName || "Supplier",
        amount: payAmt,
        paymentMethod: paymentMethod || "Bank Transfer",
        paymentBucket: normalizePaymentBucket(paymentMethod || "Bank Transfer"),
        bankAccountId: bankAccountId || null,
        referenceNumber: refCode,
        notes: String(notes || ""),
        status: SUPPLIER_PAYMENT_STATUS.PAID,
        requestedById: actorContext?.actorId || "OWNER",
        requestedByName: actorContext?.actorName || "Owner",
        approvedById: actorContext?.actorId || "OWNER",
        approvedByName: actorContext?.actorName || "Owner",
        paidAtMs: nowMs,
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      });
    });
  } else {
    await setDoc(paymentRef, {
      shopId,
      purchaseId: purchaseId || null,
      billNo: billNo || "",
      supplierName: supplierName || "Supplier",
      amount: payAmt,
      paymentMethod: paymentMethod || "Bank Transfer",
      paymentBucket: normalizePaymentBucket(paymentMethod || "Bank Transfer"),
      bankAccountId: bankAccountId || null,
      referenceNumber: refCode,
      notes: String(notes || ""),
      status,
      requestedById: actorContext?.actorId || "OWNER",
      requestedByName: actorContext?.actorName || "Staff",
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
  }

  await appendFinanceAuditLog(db, shopId, {
    action: canDirectlyPay ? "pay" : "create",
    entityType: "supplier_payment",
    entityId: paymentRef.id,
    reference: refCode,
    summary: `${canDirectlyPay ? "Paid" : "Requested"} supplier payment ₹${payAmt} to ${supplierName} (Bill ${billNo || "N/A"})`,
    newValues: { amount: payAmt, supplierName, status, paymentMethod },
    actorContext,
  });

  if (!canDirectlyPay) {
    await dispatchFinanceNotification(db, shopId, {
      type: "supplier_payment_pending",
      title: `💳 Supplier Payment Approval Needed: ₹${payAmt.toLocaleString("en-IN")}`,
      body: `${supplierName} • Bill ${billNo || "N/A"} requested by ${actorContext?.actorName || "Accountant"}`,
      targetRoles: ["finance_manager", "owner"],
      targetTab: "purchases",
      entityType: "supplier_payment",
      entityId: paymentRef.id,
      severity: "warning",
    });
  }

  return paymentRef.id;
}

export async function approveAndExecuteSupplierPayment(db, shopId, paymentId, decision, actorContext) {
  if (!hasFinancePermission(actorContext, "approve_supplier_payment")) {
    throw new Error("Permission denied: You cannot approve supplier payments.");
  }
  const paymentRef = doc(db, "users", shopId, "finance_supplier_payments", paymentId);
  const nowMs = Date.now();

  await runTransaction(db, async (tx) => {
    const paySnap = await tx.get(paymentRef);
    if (!paySnap.exists()) throw new Error("Supplier payment request not found.");
    const sp = paySnap.data();
    if (sp.status !== SUPPLIER_PAYMENT_STATUS.PENDING_APPROVAL) {
      throw new Error(`Supplier payment is already ${sp.status}.`);
    }

    if (decision === "reject") {
      tx.update(paymentRef, {
        status: SUPPLIER_PAYMENT_STATUS.REJECTED,
        approvedById: actorContext?.actorId || "OWNER",
        approvedByName: actorContext?.actorName || "Finance Manager",
        approvedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    let pSnap = null;
    let purchaseRef = null;
    if (sp.purchaseId && !String(sp.purchaseId).startsWith("inv_")) {
      purchaseRef = doc(db, "users", shopId, "purchases", sp.purchaseId);
      pSnap = await tx.get(purchaseRef);
    }

    if (pSnap && pSnap.exists()) {
      const pData = pSnap.data();
      const total = round2(pData.totalAmount ?? pData.total ?? 0);
      const alreadyPaid = round2(pData.paidAmount ?? (normalizePaymentBucket(pData.paymentMode) === "credit" ? 0 : total));
      const remaining = round2(subMoney(total, alreadyPaid));
      if (Number(sp.amount) > remaining + 0.01) {
        throw new Error(`Payment ₹${sp.amount} exceeds pending purchase balance ₹${remaining}.`);
      }
      const nextPaid = round2(addMoney(alreadyPaid, sp.amount));
      tx.update(purchaseRef, {
        paidAmount: nextPaid,
        paymentStatus: subMoney(total, nextPaid) <= 0.01 ? "paid" : "partial",
        paidViaSupplierPaymentDoc: true,
        lastPaymentAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });
    }

    tx.update(paymentRef, {
      status: SUPPLIER_PAYMENT_STATUS.PAID,
      approvedById: actorContext?.actorId || "OWNER",
      approvedByName: actorContext?.actorName || "Finance Manager",
      approvedAtMs: nowMs,
      paidAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  });

  await appendFinanceAuditLog(db, shopId, {
    action: decision === "reject" ? "reject" : "approve",
    entityType: "supplier_payment",
    entityId: paymentId,
    summary: `${decision === "reject" ? "Rejected" : "Approved & Paid"} supplier payment`,
    actorContext,
  });

  await dispatchFinanceNotification(db, shopId, {
    type: "supplier_payment_decision",
    title: decision === "reject" ? "❌ Supplier Payment Rejected" : "✅ Supplier Payment Approved & Recorded",
    body: `Payment ${paymentId.slice(-6).toUpperCase()} was ${decision === "reject" ? "rejected" : "approved"} by ${actorContext?.actorName}`,
    targetRoles: ["finance_manager", "owner"],
    targetTab: "purchases",
    entityType: "supplier_payment",
    entityId: paymentId,
    severity: decision === "reject" ? "warning" : "success",
  });
}

// ============================================================================
// CASH & BANK MANAGEMENT + CASH RECONCILIATION
// ============================================================================

export async function saveBankAccount(db, shopId, payload, actorContext, editingId = null) {
  if (!hasFinancePermission(actorContext, "manage_cash_bank")) {
    throw new Error("Permission denied: You cannot manage bank accounts.");
  }
  const data = {
    shopId,
    bankName: String(payload.bankName || "").trim(),
    accountName: String(payload.accountName || "").trim(),
    accountNumberLast4: String(payload.accountNumberLast4 || "").trim().slice(-4),
    ifsc: String(payload.ifsc || "").trim().toUpperCase(),
    upiId: String(payload.upiId || "").trim(),
    openingBalance: round2(payload.openingBalance || 0),
    isPrimary: Boolean(payload.isPrimary),
    isActive: payload.isActive !== false,
    updatedById: actorContext?.actorId || "OWNER",
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };
  if (!data.bankName) throw new Error("Bank name is required.");

  if (editingId) {
    await updateDoc(doc(db, "users", shopId, "finance_bank_accounts", editingId), data);
    await appendFinanceAuditLog(db, shopId, {
      action: "edit",
      entityType: "bank_account",
      entityId: editingId,
      summary: `Updated bank account ${data.bankName} (••${data.accountNumberLast4})`,
      actorContext,
    });
    return editingId;
  }

  const ref = await addDoc(collection(db, "users", shopId, "finance_bank_accounts"), {
    ...data,
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  });
  await appendFinanceAuditLog(db, shopId, {
    action: "create",
    entityType: "bank_account",
    entityId: ref.id,
    summary: `Added bank account ${data.bankName} with opening balance ₹${data.openingBalance}`,
    actorContext,
  });
  return ref.id;
}

export async function recordCashBankTransaction(db, shopId, payload, actorContext) {
  if (!hasFinancePermission(actorContext, "manage_cash_bank")) {
    throw new Error("Permission denied: You cannot record cash or bank transactions.");
  }
  const amount = round2(payload.amount);
  if (amount <= 0) throw new Error("Transaction amount must be greater than zero.");
  const refCode = String(payload.referenceNumber || "").trim() || generateReferenceCode("CBK");

  const docData = {
    shopId,
    type: payload.type, // "cash_in" | "cash_out" | "bank_deposit" | "bank_withdrawal" | "bank_transfer"
    amount,
    bankAccountId: payload.bankAccountId || null,
    fromBankAccountId: payload.fromBankAccountId || null,
    toBankAccountId: payload.toBankAccountId || null,
    terminalId: payload.terminalId || "legacy_counter",
    referenceNumber: refCode,
    description: String(payload.description || "").trim(),
    txnDate: String(payload.txnDate || toIsoDateString(Date.now())),
    isReversed: false,
    createdById: actorContext?.actorId || "OWNER",
    createdByName: actorContext?.actorName || "Owner",
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  };

  const ref = await addDoc(collection(db, "users", shopId, "finance_cash_bank_txns"), docData);
  await appendFinanceAuditLog(db, shopId, {
    action: "create",
    entityType: "cash_bank_txn",
    entityId: ref.id,
    reference: refCode,
    summary: `Recorded ${docData.type.replace(/_/g, " ")} ₹${amount}`,
    newValues: { type: docData.type, amount, referenceNumber: refCode },
    actorContext,
  });
  return ref.id;
}

export async function recordCashReconciliation(
  db,
  shopId,
  { terminalId = "all", terminalName = "Consolidated Cash", expectedCash, actualCash, explanation = "", applyAdjustmentEntry = false },
  actorContext
) {
  if (!hasFinancePermission(actorContext, "reconcile_cash")) {
    throw new Error("Permission denied: You cannot perform cash reconciliation.");
  }
  const expNum = round2(expectedCash);
  const actNum = round2(actualCash);
  const difference = round2(subMoney(actNum, expNum));
  const hasMismatch = Math.abs(difference) >= 0.01;

  if (hasMismatch && !String(explanation || "").trim()) {
    throw new Error("Please provide an explanation for the cash reconciliation difference.");
  }

  const refCode = generateReferenceCode("REC");
  const nowMs = Date.now();
  const recData = {
    shopId,
    referenceNumber: refCode,
    terminalId,
    terminalName,
    expectedCash: expNum,
    actualCash: actNum,
    difference,
    explanation: String(explanation || (hasMismatch ? "" : "Exact match")).trim(),
    resolutionStatus: hasMismatch ? (applyAdjustmentEntry ? "adjusted" : "open_mismatch") : "matched",
    reconciledById: actorContext?.actorId || "OWNER",
    reconciledByName: actorContext?.actorName || "Owner",
    reconciledByRole: actorContext?.role || ROLE_IDS.OWNER,
    reconciledDate: toIsoDateString(nowMs),
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  const recRef = doc(collection(db, "users", shopId, "finance_cash_reconciliations"));
  batch.set(recRef, recData);

  // Never silently mutate balances — only post an explicit audit-trailed adjustment entry if authorized user requested it
  if (hasMismatch && applyAdjustmentEntry) {
    const adjRef = doc(collection(db, "users", shopId, "finance_cash_bank_txns"));
    batch.set(adjRef, {
      shopId,
      type: "cash_adjustment",
      amount: Math.abs(difference),
      signedAmount: difference,
      terminalId,
      referenceNumber: `${refCode}-ADJ`,
      description: `Cash Reconciliation Adjustment (${terminalName}): ${recData.explanation}`,
      txnDate: toIsoDateString(nowMs),
      reconciliationId: recRef.id,
      isReversed: false,
      createdById: actorContext?.actorId || "OWNER",
      createdByName: actorContext?.actorName || "Owner",
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
  }

  await batch.commit();

  await appendFinanceAuditLog(db, shopId, {
    action: "reconcile",
    entityType: "cash_reconciliation",
    entityId: recRef.id,
    reference: refCode,
    summary: `Cash reconciliation (${terminalName}): Expected ₹${expNum}, Actual ₹${actNum}, Diff ₹${difference}`,
    newValues: { expectedCash: expNum, actualCash: actNum, difference, explanation: recData.explanation },
    actorContext,
  });

  if (hasMismatch) {
    await dispatchFinanceNotification(db, shopId, {
      type: "cash_reconciliation_mismatch",
      title: `⚠️ Cash Reconciliation Mismatch: ${formatINR(difference)}`,
      body: `${terminalName} • Expected ${formatINR(expNum)} vs Actual ${formatINR(actNum)} — "${recData.explanation}"`,
      targetRoles: ["finance_manager", "owner"],
      targetTab: "cash_bank",
      entityType: "cash_reconciliation",
      entityId: recRef.id,
      severity: "critical",
    });
  }

  return recRef.id;
}

// ============================================================================
// BUDGET MANAGEMENT
// ============================================================================

export async function saveBudgetPlan(db, shopId, payload, actorContext, editingId = null) {
  if (!hasFinancePermission(actorContext, "manage_budgets")) {
    throw new Error("Permission denied: You cannot create or edit budgets.");
  }
  const allocated = round2(payload.allocatedAmount);
  if (allocated <= 0) throw new Error("Budget amount must be greater than zero.");

  const isOwner = !actorContext?.isStaff;
  const docData = {
    shopId,
    name: String(payload.name || `${payload.category || "All"} Budget`).trim(),
    periodType: payload.periodType || "monthly", // "monthly" | "annual"
    periodKey: String(payload.periodKey || toIsoDateString(Date.now()).slice(0, 7)),
    terminalId: payload.terminalId || "all",
    terminalName: payload.terminalName || "All Terminals",
    category: payload.category || "All",
    allocatedAmount: allocated,
    alertThresholdPercent: Number(payload.alertThresholdPercent || 85),
    approvalStatus: isOwner ? "approved" : payload.approvalStatus || "pending_approval",
    createdById: actorContext?.actorId || "OWNER",
    createdByName: actorContext?.actorName || "Owner",
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (editingId) {
    await updateDoc(doc(db, "users", shopId, "finance_budgets", editingId), docData);
    await appendFinanceAuditLog(db, shopId, {
      action: "edit",
      entityType: "budget",
      entityId: editingId,
      summary: `Updated budget "${docData.name}" to ₹${allocated}`,
      actorContext,
    });
    return editingId;
  }

  const ref = await addDoc(collection(db, "users", shopId, "finance_budgets"), {
    ...docData,
    createdAtMs: Date.now(),
    createdAt: serverTimestamp(),
  });
  await appendFinanceAuditLog(db, shopId, {
    action: "create",
    entityType: "budget",
    entityId: ref.id,
    summary: `Created ${docData.periodType} budget "${docData.name}" for ₹${allocated}`,
    actorContext,
  });
  return ref.id;
}

export async function approveBudgetPlan(db, shopId, budgetId, decision, actorContext) {
  if (!hasFinancePermission(actorContext, "approve_budgets")) {
    throw new Error("Permission denied: Only Admin / Owner can approve budgets.");
  }
  const nextStatus = decision === "reject" ? "rejected" : "approved";
  await updateDoc(doc(db, "users", shopId, "finance_budgets", budgetId), {
    approvalStatus: nextStatus,
    approvedById: actorContext?.actorId || "OWNER",
    approvedByName: actorContext?.actorName || "Owner",
    approvedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
  await appendFinanceAuditLog(db, shopId, {
    action: decision === "reject" ? "reject" : "approve",
    entityType: "budget",
    entityId: budgetId,
    summary: `Budget ${nextStatus} by ${actorContext?.actorName}`,
    actorContext,
  });
}
