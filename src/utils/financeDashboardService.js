import { addDoc, collection, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import {
  EXPENSE_STATUS,
  addMoney,
  buildUnifiedSalesEntries,
  filterAuthorizedTerminals,
  generateReferenceCode,
  getTimeframeBounds,
  isTerminalAllowed,
  normalizePaymentBucket,
  round2,
  subMoney,
  toIsoDateString,
  toMillis,
} from "./financeService.js";

export const SIMPLE_EXPENSE_CATEGORIES = [
  "Rent",
  "Electricity Bill",
  "Water Bill",
  "Internet / Telephone",
  "Maintenance",
  "Transportation",
  "Marketing",
  "Equipment",
  "Other Expenses",
];

export const SALARY_STATUS = {
  PAID: "paid",
  PARTIALLY_PAID: "partially_paid",
  PENDING: "pending",
};

export const SIMPLE_PAYMENT_METHODS = ["Cash", "UPI", "Card", "Bank Transfer", "Cheque"];

export function getComparisonBounds(timeframe, startDate = "", endDate = "", now = new Date()) {
  if (timeframe === "all") return null;
  const current = getTimeframeBounds(timeframe, startDate, endDate, now);
  if (!Number.isFinite(current.startMs) || !Number.isFinite(current.endMs) || current.startMs <= 0) {
    return null;
  }
  const span = Math.max(1, current.endMs - current.startMs + 1);
  const previousEndMs = current.startMs - 1;
  return {
    startMs: previousEndMs - span + 1,
    endMs: previousEndMs,
  };
}

export function percentChange(current, previous) {
  const cur = Number(current || 0);
  const prev = Number(previous || 0);
  if (Math.abs(prev) < 0.01) return cur === 0 ? 0 : null;
  return round2(((cur - prev) / Math.abs(prev)) * 100);
}

export function getSalaryMonthKey(value = new Date()) {
  const ms = value instanceof Date ? value.getTime() : toMillis(value);
  const date = new Date(ms || Date.now());
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function formatSalaryMonth(monthKey) {
  const raw = String(monthKey || "");
  if (!/^\d{4}-\d{2}$/.test(raw)) return raw || "—";
  const [year, month] = raw.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
}

function buildProductCostMap(shopProducts = [], recipes = []) {
  const map = new Map();
  for (const product of shopProducts) {
    if (!product) continue;
    const cost = Number(
      product.makingCost ?? product.purchasePrice ?? product.costPrice ?? product.unitCost ?? 0
    );
    if (cost > 0) {
      if (product.id) map.set(String(product.id), cost);
      const name = String(product.itemName || product.name || "").trim().toLowerCase();
      if (name) map.set(name, cost);
    }
  }
  for (const recipe of recipes) {
    const cost = Number(recipe?.totalMakingCost || recipe?.makingCost || 0);
    if (cost > 0) {
      if (recipe.productId) map.set(String(recipe.productId), cost);
      if (recipe.productName) map.set(String(recipe.productName).trim().toLowerCase(), cost);
    }
  }
  return map;
}

function resolveItemCost(item, costMap) {
  if (!item) return 0;
  const direct = Number(
    item.purchasePrice ?? item.makingCost ?? item.costPrice ?? item.unitCost ?? item.cost ?? 0
  );
  if (direct > 0) return direct;
  const idKeys = [item.productId, item.id, item.itemId, item.rawMaterialId];
  for (const id of idKeys) {
    if (id && costMap.has(String(id))) return Number(costMap.get(String(id))) || 0;
  }
  const nameKeys = [item.itemName, item.name, item.productName];
  for (const name of nameKeys) {
    const key = String(name || "").trim().toLowerCase();
    if (key && costMap.has(key)) return Number(costMap.get(key)) || 0;
  }
  return 0;
}

function ensureDay(map, dateKey) {
  if (!map.has(dateKey)) {
    map.set(dateKey, {
      date: dateKey,
      revenue: 0,
      returns: 0,
      discounts: 0,
      tax: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
      orders: 0,
    });
  }
  return map.get(dateKey);
}

function ensureTerminal(map, entry) {
  const id = entry.terminalId || "legacy_counter";
  if (!map.has(id)) {
    map.set(id, {
      terminalId: id,
      terminalName: entry.terminalName || (id === "online_store" ? "Online Shopping" : "Main Counter"),
      terminalCode: entry.terminalCode || (id === "online_store" ? "WEB" : "MAIN"),
      revenue: 0,
      returns: 0,
      cogs: 0,
      grossProfit: 0,
      expenses: 0,
      netProfit: 0,
      orders: 0,
    });
  }
  return map.get(id);
}

function matchesTerminal(terminalId, terminalFilter, sessionContext) {
  const effectiveId = terminalId || "legacy_counter";
  if (!isTerminalAllowed(effectiveId, sessionContext)) return false;
  if (terminalFilter === "all") return true;
  return effectiveId === terminalFilter;
}

function calculateSalesPeriod({
  entries,
  bounds,
  terminalFilter,
  sessionContext,
  costMap,
}) {
  const result = {
    grossSales: 0,
    netSales: 0,
    returns: 0,
    discounts: 0,
    taxCollected: 0,
    cogs: 0,
    grossProfit: 0,
    completedOrders: 0,
    refundedOrders: 0,
    missingCostItems: 0,
    missingCostSales: 0,
    costedSales: 0,
    averageOrderValue: 0,
    paymentTotals: { cash: 0, upi: 0, card: 0, bank: 0, credit: 0 },
    dailyMap: new Map(),
    terminalMap: new Map(),
    transactions: [],
  };

  for (const entry of entries) {
    if (!entry) continue;
    if (!matchesTerminal(entry.terminalId, terminalFilter, sessionContext)) continue;
    if (!entry.createdAtMs || entry.createdAtMs < bounds.startMs || entry.createdAtMs > bounds.endMs) {
      continue;
    }

    const status = String(entry.status || "").toLowerCase();
    const type = String(entry.type || "").toLowerCase();
    if (status === "cancelled" || type === "cancellation") continue;

    const total = round2(entry.totalAmount);
    const tax = round2(entry.taxTotal);
    const discount = round2(entry.discountTotal);
    const isStandaloneRefund = type === "refund";
    const refundAmount = isStandaloneRefund
      ? round2(entry.refundAmount || total)
      : status === "refunded"
      ? round2(entry.refundAmount || total)
      : 0;

    if (isStandaloneRefund) {
      result.returns = addMoney(result.returns, refundAmount);
      const day = ensureDay(result.dailyMap, toIsoDateString(entry.createdAtMs));
      day.returns = addMoney(day.returns, refundAmount);
      day.revenue = subMoney(day.revenue, refundAmount);
      const terminal = ensureTerminal(result.terminalMap, entry);
      terminal.returns = addMoney(terminal.returns, refundAmount);
      result.transactions.push({ ...entry, netSales: subMoney(0, refundAmount), cogs: 0, grossProfit: subMoney(0, refundAmount) });
      continue;
    }

    const grossExTax = round2(Math.max(0, subMoney(total, tax)));
    const netContribution = round2(subMoney(grossExTax, refundAmount));
    result.grossSales = addMoney(result.grossSales, grossExTax);
    result.returns = addMoney(result.returns, refundAmount);
    result.discounts = addMoney(result.discounts, discount);
    result.taxCollected = addMoney(result.taxCollected, tax);
    result.completedOrders += 1;
    if (status === "refunded") result.refundedOrders += 1;

    let saleCogs = 0;
    let hasMissingCost = false;
    const items = Array.isArray(entry.items) ? entry.items : [];
    for (const item of items) {
      const qty = Math.max(1, Number(item.qty ?? item.quantity ?? 1) || 1);
      const unitCost = resolveItemCost(item, costMap);
      if (unitCost > 0) saleCogs = addMoney(saleCogs, round2(unitCost * qty));
      else hasMissingCost = true;
    }

    if (items.length === 0) hasMissingCost = true;
    if (hasMissingCost) result.missingCostItems += 1;
    else result.costedSales += 1;
    if (refundAmount > 0) {
      const ratio = Math.max(0, 1 - refundAmount / Math.max(total, 1));
      saleCogs = round2(saleCogs * ratio);
    }

    if (hasMissingCost) result.missingCostSales += 1;
    result.cogs = addMoney(result.cogs, saleCogs);

    const day = ensureDay(result.dailyMap, toIsoDateString(entry.createdAtMs));
    day.revenue = addMoney(day.revenue, netContribution);
    day.returns = addMoney(day.returns, refundAmount);
    day.discounts = addMoney(day.discounts, discount);
    day.tax = addMoney(day.tax, tax);
    day.cogs = addMoney(day.cogs, saleCogs);
    day.orders += 1;

    const terminal = ensureTerminal(result.terminalMap, entry);
    terminal.revenue = addMoney(terminal.revenue, netContribution);
    terminal.returns = addMoney(terminal.returns, refundAmount);
    terminal.cogs = addMoney(terminal.cogs, saleCogs);
    terminal.orders += 1;

    const paymentBucket = entry.paymentBucket || normalizePaymentBucket(entry.paymentMethod);
    result.paymentTotals[paymentBucket] = addMoney(result.paymentTotals[paymentBucket] || 0, total);
    result.transactions.push({
      ...entry,
      netSales: netContribution,
      cogs: saleCogs,
      grossProfit: subMoney(netContribution, saleCogs),
    });
  }

  result.netSales = round2(subMoney(result.grossSales, result.returns));
  result.grossProfit = round2(subMoney(result.netSales, result.cogs));
  result.averageOrderValue =
    result.completedOrders > 0 ? round2(result.netSales / result.completedOrders) : 0;

  for (const day of result.dailyMap.values()) {
    day.grossProfit = round2(subMoney(day.revenue, day.cogs));
    day.netProfit = day.grossProfit;
  }
  for (const terminal of result.terminalMap.values()) {
    terminal.grossProfit = round2(subMoney(terminal.revenue, terminal.cogs));
    terminal.netProfit = terminal.grossProfit;
  }

  result.transactions.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return result;
}

function calculateExpensePeriod({
  expensesList = [],
  salaryRecords = [],
  bounds,
  terminalFilter,
  sessionContext,
}) {
  const result = {
    operationalTotal: 0,
    salaryPaid: 0,
    totalExpenses: 0,
    pendingSalary: 0,
    pendingSalaryCount: 0,
    employeeCount: 0,
    byCategory: {},
    entries: [],
  };

  const employeeSet = new Set();
  const salaryEntries = new Map();

  for (const expense of expensesList) {
    if (!expense || expense.isDeleted) continue;
    if (expense.category === "Salary") continue;
    const status = String(expense.status || "").toLowerCase();
    if (status !== EXPENSE_STATUS.APPROVED && status !== EXPENSE_STATUS.PAID && status !== "recorded") {
      continue;
    }
    if (!matchesTerminal(expense.terminalId, terminalFilter, sessionContext)) continue;
    const ms = toMillis(expense.expenseDate || expense.createdAtMs || expense.createdAt);
    if (!ms || ms < bounds.startMs || ms > bounds.endMs) continue;

    const amount = round2(expense.amount || 0);
    if (amount <= 0) continue;
    const category = expense.category || "Other Expenses";
    result.operationalTotal = addMoney(result.operationalTotal, amount);
    result.byCategory[category] = addMoney(result.byCategory[category] || 0, amount);
    result.entries.push({
      id: `expense_${expense.id}`,
      source: "expense",
      sourceId: expense.id,
      title: expense.title || expense.description || category,
      description: expense.description || "",
      category,
      amount,
      paymentMethod: expense.paymentMethod || "Cash",
      terminalId: expense.terminalId || "legacy_counter",
      terminalName: expense.terminalName || "Main Counter",
      createdAtMs: ms,
      expenseDate: expense.expenseDate || toIsoDateString(ms),
      receiptUrl: expense.receiptUrl || "",
      receiptName: expense.receiptName || "",
      createdByName: expense.createdByName || expense.requestedByName || "Staff",
      status,
    });
  }

  for (const record of salaryRecords) {
    if (!record || record.isDeleted) continue;
    const staffId = record.staffId || record.employeeId || record.id;
    const monthMs = toMillis(`${record.salaryMonth || ""}-01`);
    const monthInPeriod = monthMs && monthMs >= bounds.startMs && monthMs <= bounds.endMs;
    if (monthInPeriod) {
      employeeSet.add(staffId);
      const monthlySalary = round2(record.monthlySalary || 0);
      const paid = round2(record.amountPaid || 0);
      const outstanding = round2(Math.max(0, subMoney(monthlySalary, paid)));
      if (outstanding > 0) {
        result.pendingSalary = addMoney(result.pendingSalary, outstanding);
        result.pendingSalaryCount += 1;
      }
    }

    for (const payment of record.payments || []) {
      const ms = toMillis(payment.paymentDate || payment.paidAtMs);
      if (!ms || ms < bounds.startMs || ms > bounds.endMs) continue;
      const terminalId = payment.terminalId || record.terminalId || "legacy_counter";
      if (!matchesTerminal(terminalId, terminalFilter, sessionContext)) continue;
      const amount = round2(payment.amount || 0);
      if (amount <= 0) continue;

      employeeSet.add(staffId);
      result.salaryPaid = addMoney(result.salaryPaid, amount);
      result.byCategory.Salary = addMoney(result.byCategory.Salary || 0, amount);
      const entry = {
        id: `salary_${record.id}_${payment.id}`,
        source: "salary",
        sourceId: record.id,
        title: `Salary - ${record.staffName || record.staffId || "Employee"}`,
        description: `${formatSalaryMonth(record.salaryMonth)} salary payment`,
        category: "Salary",
        amount,
        paymentMethod: payment.paymentMethod || "Bank Transfer",
        terminalId,
        terminalName: payment.terminalName || record.terminalName || "Main Counter",
        createdAtMs: ms,
        expenseDate: payment.paymentDate || toIsoDateString(ms),
        createdByName: payment.recordedByName || "Finance",
        status: "paid",
        salaryMonth: record.salaryMonth,
        staffId,
        staffName: record.staffName || record.staffId || "Employee",
      };
      salaryEntries.set(entry.id, entry);
    }
  }

  result.entries.push(...salaryEntries.values());
  result.entries.sort((a, b) => b.createdAtMs - a.createdAtMs);
  result.totalExpenses = round2(addMoney(result.operationalTotal, result.salaryPaid));
  result.employeeCount = employeeSet.size;
  return result;
}

function buildMonthlyTrend(entries, terminalFilter, sessionContext, now = new Date()) {
  const cutoff = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime();
  const map = new Map();
  for (const entry of entries) {
    if (!entry || !entry.createdAtMs || entry.createdAtMs < cutoff) continue;
    if (!matchesTerminal(entry.terminalId, terminalFilter, sessionContext)) continue;
    const status = String(entry.status || "").toLowerCase();
    const type = String(entry.type || "").toLowerCase();
    if (status === "cancelled" || type === "cancellation") continue;

    const monthKey = toIsoDateString(entry.createdAtMs).slice(0, 7);
    if (!map.has(monthKey)) {
      map.set(monthKey, { month: monthKey, revenue: 0, orders: 0 });
    }
    const bucket = map.get(monthKey);
    const total = round2(entry.totalAmount);
    const tax = round2(entry.taxTotal);
    if (type === "refund") {
      bucket.revenue = subMoney(bucket.revenue, round2(entry.refundAmount || total));
      continue;
    }
    const refund = status === "refunded" ? round2(entry.refundAmount || total) : 0;
    bucket.revenue = addMoney(bucket.revenue, round2(Math.max(0, subMoney(total, tax))) - refund);
    bucket.orders += 1;
  }
  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

function buildDailySeries(salesPeriod, expensePeriod) {
  const map = new Map(salesPeriod.dailyMap);
  for (const entry of expensePeriod.entries) {
    const key = toIsoDateString(entry.createdAtMs);
    const day = ensureDay(map, key);
    day.expenses = addMoney(day.expenses, entry.amount);
  }
  return Array.from(map.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => {
      const grossProfit = round2(subMoney(day.revenue, day.cogs));
      return {
        ...day,
        grossProfit,
        netProfit: round2(subMoney(grossProfit, day.expenses)),
      };
    });
}

function buildTerminalBreakdown(salesPeriod, expensePeriod) {
  const map = new Map();
  for (const terminal of salesPeriod.terminalMap.values()) {
    map.set(terminal.terminalId, { ...terminal });
  }
  for (const entry of expensePeriod.entries) {
    const terminal = ensureTerminal(map, entry);
    terminal.expenses = addMoney(terminal.expenses, entry.amount);
  }
  return Array.from(map.values())
    .map((terminal) => ({
      ...terminal,
      netProfit: round2(subMoney(terminal.grossProfit, terminal.expenses)),
    }))
    .sort((a, b) => b.revenue - a.revenue);
}

function calculateWastePeriod({
  wasteRecords = [],
  bounds,
  terminalFilter,
  sessionContext,
}) {
  let totalWasteLoss = 0;
  let count = 0;
  for (const w of wasteRecords) {
    if (!w) continue;
    if (!matchesTerminal(w.terminalId, terminalFilter, sessionContext)) continue;
    const ms = toMillis(w.createdAt || w.createdAtMs || w.expirationDate);
    if (!ms || ms < bounds.startMs || ms > bounds.endMs) continue;
    const loss = round2(w.totalLoss ?? w.totalLossValue ?? w.lossValue ?? 0);
    if (loss > 0) {
      totalWasteLoss = addMoney(totalWasteLoss, loss);
      count += 1;
    }
  }
  return { totalWasteLoss, count };
}

export function computeFinanceDashboard({
  salesList = [],
  terminalTransactions = [],
  onlineOrders = [],
  terminals = [],
  shopProducts = [],
  recipes = [],
  expensesList = [],
  salaryRecords = [],
  wasteRecords = [],
  timeframe = "this_month",
  startDate = "",
  endDate = "",
  terminalFilter = "all",
  sessionContext = null,
  now = new Date(),
} = {}) {
  const authorizedTerminals = filterAuthorizedTerminals(terminals, sessionContext);
  const entries = buildUnifiedSalesEntries({
    salesList,
    terminalTransactions,
    onlineOrders,
    terminals: authorizedTerminals,
  });
  const costMap = buildProductCostMap(shopProducts, recipes);
  const currentBounds = getTimeframeBounds(timeframe, startDate, endDate, now);
  const previousBounds = getComparisonBounds(timeframe, startDate, endDate, now);

  const currentSales = calculateSalesPeriod({
    entries,
    bounds: currentBounds,
    terminalFilter,
    sessionContext,
    costMap,
  });
  const currentExpenses = calculateExpensePeriod({
    expensesList,
    salaryRecords,
    bounds: currentBounds,
    terminalFilter,
    sessionContext,
  });
  const currentWaste = calculateWastePeriod({
    wasteRecords,
    bounds: currentBounds,
    terminalFilter,
    sessionContext,
  });
  const previousSales = previousBounds
    ? calculateSalesPeriod({
        entries,
        bounds: previousBounds,
        terminalFilter,
        sessionContext,
        costMap,
      })
    : null;
  const previousExpenses = previousBounds
    ? calculateExpensePeriod({
        expensesList,
        salaryRecords,
        bounds: previousBounds,
        terminalFilter,
        sessionContext,
      })
    : null;
  const previousWaste = previousBounds
    ? calculateWastePeriod({
        wasteRecords,
        bounds: previousBounds,
        terminalFilter,
        sessionContext,
      })
    : null;

  const totalExpenses = currentExpenses.totalExpenses;
  const wasteLoss = currentWaste.totalWasteLoss;
  const netProfit = round2(subMoney(currentSales.grossProfit, addMoney(totalExpenses, wasteLoss)));
  const previousNetProfit = previousSales
    ? round2(subMoney(previousSales.grossProfit, addMoney(previousExpenses?.totalExpenses || 0, previousWaste?.totalWasteLoss || 0)))
    : 0;
  const grossMargin =
    currentSales.netSales > 0 ? round2((currentSales.grossProfit / currentSales.netSales) * 100) : 0;
  const netMargin =
    currentSales.netSales > 0 ? round2((netProfit / currentSales.netSales) * 100) : 0;

  const dailySeries = buildDailySeries(currentSales, currentExpenses);
  const monthlySeries = buildMonthlyTrend(entries, terminalFilter, sessionContext, now);
  const terminalBreakdown = buildTerminalBreakdown(currentSales, currentExpenses);

  const presets = ["today", "this_week", "this_month", "this_year"].map((id) => {
    const presetBounds = getTimeframeBounds(id, "", "", now);
    const presetSales = calculateSalesPeriod({
      entries,
      bounds: presetBounds,
      terminalFilter,
      sessionContext,
      costMap,
    });
    return {
      id,
      total: presetSales.netSales,
      orders: presetSales.completedOrders,
    };
  });

  const recentTransactions = currentSales.transactions.slice(0, 6);
  const recentExpenses = currentExpenses.entries.slice(0, 6);

  return {
    bounds: currentBounds,
    previousBounds,
    presets,
    sales: currentSales,
    expenses: currentExpenses,
    previous: previousSales
      ? {
          sales: previousSales,
          expenses: previousExpenses,
          netProfit: previousNetProfit,
        }
      : null,
    dailySeries,
    monthlySeries,
    terminalBreakdown,
    recentTransactions,
    recentExpenses,
    kpis: {
      totalSales: currentSales.netSales,
      completedOrders: currentSales.completedOrders,
      averageOrderValue: currentSales.averageOrderValue,
      grossProfit: currentSales.grossProfit,
      grossMargin,
      cogs: currentSales.cogs,
      taxCollected: currentSales.taxCollected,
      operationalExpenses: currentExpenses.operationalTotal,
      salaryExpenses: currentExpenses.salaryPaid,
      wasteLoss,
      wasteCount: currentWaste.count,
      totalExpenses,
      salaryPending: currentExpenses.pendingSalary,
      pendingSalaryCount: currentExpenses.pendingSalaryCount,
      employeeCount: currentExpenses.employeeCount,
      netProfit,
      netMargin,
      missingCostItems: currentSales.missingCostItems,
      missingCostSales: currentSales.missingCostSales,
      costedSales: currentSales.costedSales,
      changes: {
        sales: previousSales ? percentChange(currentSales.netSales, previousSales.netSales) : null,
        grossProfit: previousSales
          ? percentChange(currentSales.grossProfit, previousSales.grossProfit)
          : null,
        expenses: previousExpenses
          ? percentChange(totalExpenses, previousExpenses.totalExpenses)
          : null,
        salary: previousExpenses
          ? percentChange(currentExpenses.salaryPaid, previousExpenses.salaryPaid)
          : null,
        netProfit: previousSales ? percentChange(netProfit, previousNetProfit) : null,
      },
      previous: previousSales
        ? {
            totalSales: previousSales.netSales,
            grossProfit: previousSales.grossProfit,
            totalExpenses: previousExpenses?.totalExpenses || 0,
            salaryExpenses: previousExpenses?.salaryPaid || 0,
            netProfit: previousNetProfit,
          }
        : null,
    },
  };
}

export async function saveOperationalExpense(
  db,
  shopId,
  payload,
  actorContext,
  editingId = null
) {
  const amount = round2(payload.amount);
  if (amount <= 0) throw new Error("Expense amount must be greater than zero.");
  const title = String(payload.title || "").trim();
  if (!title) throw new Error("Expense title is required.");

  const nowMs = Date.now();
  const data = {
    shopId,
    title,
    category: String(payload.category || "Other Expenses"),
    description: String(payload.description || "").trim(),
    amount,
    expenseDate: String(payload.expenseDate || toIsoDateString(nowMs)),
    paymentMethod: String(payload.paymentMethod || "Cash"),
    paymentBucket: normalizePaymentBucket(payload.paymentMethod),
    terminalId: payload.terminalId || "legacy_counter",
    terminalName: payload.terminalName || "Main Counter",
    receiptUrl: payload.receiptUrl || "",
    receiptName: payload.receiptName || "",
    referenceNumber: String(payload.referenceNumber || "").trim() || generateReferenceCode("EXP"),
    status: EXPENSE_STATUS.APPROVED,
    isDeleted: false,
    updatedById: actorContext?.actorId || "OWNER",
    updatedByName: actorContext?.actorName || "Store Owner",
    updatedAtMs: nowMs,
    updatedAt: serverTimestamp(),
  };

  if (editingId) {
    const ref = doc(db, "users", shopId, "finance_expenses", editingId);
    await updateDoc(ref, data);
    return editingId;
  }

  const ref = await addDoc(collection(db, "users", shopId, "finance_expenses"), {
    ...data,
    requestedById: actorContext?.actorId || "OWNER",
    requestedByName: actorContext?.actorName || "Store Owner",
    requestedByRole: actorContext?.role || "owner",
    createdById: actorContext?.actorId || "OWNER",
    createdByName: actorContext?.actorName || "Store Owner",
    approvedById: actorContext?.actorId || "OWNER",
    approvedByName: actorContext?.actorName || "Store Owner",
    approvedAtMs: nowMs,
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function softDeleteOperationalExpense(db, shopId, expenseId, actorContext) {
  await updateDoc(doc(db, "users", shopId, "finance_expenses", expenseId), {
    isDeleted: true,
    status: "deleted",
    deletedById: actorContext?.actorId || "OWNER",
    deletedByName: actorContext?.actorName || "Store Owner",
    deletedAtMs: Date.now(),
    updatedById: actorContext?.actorId || "OWNER",
    updatedAtMs: Date.now(),
    updatedAt: serverTimestamp(),
  });
}
