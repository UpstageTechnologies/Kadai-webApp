import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ROLE_IDS,
  buildActorContextFromStorage,
  canApproveExpenseRecord,
  getHomeRouteForRole,
  hasFinancePermission,
  isStaffAccountActiveAndApproved,
  normalizeRole,
} from "../src/utils/authSession.js";
import {
  calculateLateMinutes,
  calculateSalaryWithDeductions,
  formatMinutesTo12Hour,
  parseTimeToMinutes,
  summarizeStaffMonthlyAttendance,
} from "../src/utils/attendanceUtils.js";
import { computeFinanceDashboard } from "../src/utils/financeDashboardService.js";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_STATUS,
  addMoney,
  buildDeduplicatedPurchases,
  buildUnifiedSalesEntries,
  computeFinancialSnapshot,
  evaluateBudgetsVsActual,
  round2,
  subMoney,
} from "../src/utils/financeService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

let passed = 0;
let total = 0;

function assert(cond, label) {
  total += 1;
  if (cond) {
    passed += 1;
    console.log(`✅ [PASS] ${label}`);
  } else {
    console.error(`❌ [FAIL] ${label}`);
    process.exitCode = 1;
  }
}

console.log("==================================================================");
console.log("🧪 KADAI PRO FINANCE MANAGER & ACCOUNTING VERIFICATION SUITE");
console.log("==================================================================\n");

// 1. Role Normalization, Home Routing & Active+Approved Guards
assert(normalizeRole("finance_manager") === ROLE_IDS.FINANCE_MANAGER, "Normalizes finance_manager role ID");
assert(normalizeRole("Cashier / Shopkeeper") === ROLE_IDS.CASHIER, "Normalizes Cashier / Shopkeeper to cashier");
assert(normalizeRole("shopkeeper") === ROLE_IDS.CASHIER, "Normalizes shopkeeper to cashier");
assert(getHomeRouteForRole("finance_manager", true) === "/finance", "Finance Manager redirects to /finance");
assert(getHomeRouteForRole("cashier", true) === "/billing", "Cashier / Shopkeeper redirects to /billing");
assert(getHomeRouteForRole("waiter", true) === "/waiter", "Waiter redirects to /waiter");
assert(getHomeRouteForRole("kitchen", true) === "/kitchen", "Kitchen redirects to /kitchen");
assert(getHomeRouteForRole("owner", false) === "/dashboard", "Owner redirects to /dashboard (Admin)");

const activeApprovedFM = {
  staffId: "FIN-101",
  name: "Priya Finance",
  role: "finance_manager",
  status: "active",
  isActive: true,
  approvalStatus: "approved",
  approvalLimit: 25000,
  authorizedTerminalIds: ["term_hotel", "term_cafe"],
};
const pendingFM = { ...activeApprovedFM, approvalStatus: "pending" };
const rejectedFM = { ...activeApprovedFM, approvalStatus: "rejected" };
const inactiveFM = { ...activeApprovedFM, status: "inactive", isActive: false };

assert(isStaffAccountActiveAndApproved(activeApprovedFM) === true, "Active + approved Finance Manager is allowed");
assert(isStaffAccountActiveAndApproved(pendingFM) === false, "Pending Finance Manager is blocked");
assert(isStaffAccountActiveAndApproved(rejectedFM) === false, "Rejected Finance Manager is blocked");
assert(isStaffAccountActiveAndApproved(inactiveFM) === false, "Inactive Finance Manager is blocked");

// 2. Permission & Approval Limit & Self-Approval Guards
const fmContext = {
  shopId: "shop_1",
  isStaff: true,
  role: ROLE_IDS.FINANCE_MANAGER,
  actorId: "FIN-101",
  actorName: "Priya Finance",
  isActiveAndApproved: true,
  approvalStatus: "approved",
  approvalLimit: 25000,
  authorizedTerminalIds: ["term_hotel", "term_cafe"],
  permissions: {
    view_dashboard: true,
    approve_expense: true,
    manage_income: true,
    manage_reports: true,
  },
};
const cashierContext = {
  shopId: "shop_1",
  isStaff: true,
  role: ROLE_IDS.CASHIER,
  actorId: "CSH-101",
  actorName: "Arun Cashier",
  isActiveAndApproved: true,
  approvalStatus: "approved",
  approvalLimit: 0,
  authorizedTerminalIds: ["all"],
  permissions: {
    view_dashboard: false,
    submit_expense: true,
    approve_expense: false,
    record_expense_payment: false,
  },
};

assert(hasFinancePermission(fmContext, "view_dashboard") === true, "Finance Manager has view_dashboard permission");
assert(hasFinancePermission(cashierContext, "view_dashboard") === false, "Cashier / Shopkeeper lacks finance view_dashboard permission");
assert(hasFinancePermission(cashierContext, "approve_expense") === false, "Cashier / Shopkeeper lacks approve_expense permission");

const smallStaffExpense = { id: "e1", amount: 5000, requestedById: "CSH-101" };
const hugeStaffExpense = { id: "e2", amount: 60000, requestedById: "CSH-101" };
const fmSelfExpense = { id: "e3", amount: 1500, requestedById: "FIN-101" };

assert(canApproveExpenseRecord(fmContext, smallStaffExpense).allowed === true, "Finance Manager approves ₹5,000 request within ₹25,000 limit");
assert(canApproveExpenseRecord(fmContext, hugeStaffExpense).allowed === false, "Finance Manager blocked from approving ₹60,000 above ₹25,000 limit");
assert(canApproveExpenseRecord(fmContext, fmSelfExpense).allowed === false, "Finance Manager cannot self-approve own expense request");
assert(canApproveExpenseRecord(cashierContext, smallStaffExpense).allowed === false, "Cashier cannot approve expense requests");

// 3. Decimal-safe money math
assert(addMoney(0.1, 0.2) === 0.3, "Decimal-safe addMoney(0.1, 0.2) === 0.30");
assert(subMoney(1000.55, 250.3) === 750.25, "Decimal-safe subMoney(1000.55, 250.30) === 750.25");
assert(EXPENSE_CATEGORIES.length === 10, "All 10 required expense categories are defined");

// 4. Deduplication of POS Sales + Shopping Orders + Purchases
const nowMs = Date.now();
const terminals = [
  { id: "term_hotel", name: "Terminal 1: Hotel", code: "HTL-01" },
  { id: "term_cafe", name: "Terminal 2: Cafe", code: "CAF-01" },
  { id: "term_market", name: "Terminal 3: Supermarket", code: "MKT-01" },
];

const salesList = [
  {
    id: "sale_1",
    billNo: "HTL-001",
    terminalId: "term_hotel",
    terminalName: "Terminal 1: Hotel",
    grossTotal: 1000,
    discountTotal: 100,
    totalAmount: 900,
    paymentMethod: "Cash",
    transactionStatus: "completed",
    items: [{ productId: "p1", name: "Meals", qty: 2, purchasePrice: 150 }], // COGS = 300
    createdAtMs: nowMs,
  },
  {
    id: "sale_2",
    billNo: "CAF-001",
    terminalId: "term_cafe",
    terminalName: "Terminal 2: Cafe",
    grossTotal: 500,
    discountTotal: 0,
    totalAmount: 500,
    paymentMethod: "UPI",
    transactionStatus: "completed",
    items: [{ productId: "p2", name: "Coffee", qty: 5, purchasePrice: 20 }], // COGS = 100
    createdAtMs: nowMs,
  },
  {
    id: "sale_3_cancelled",
    billNo: "CAF-002",
    terminalId: "term_cafe",
    grossTotal: 400,
    totalAmount: 400,
    paymentMethod: "Cash",
    transactionStatus: "cancelled",
    items: [],
    createdAtMs: nowMs,
  },
  {
    id: "sale_4_refunded",
    billNo: "HTL-002",
    terminalId: "term_hotel",
    grossTotal: 200,
    totalAmount: 200,
    paymentMethod: "Cash",
    transactionStatus: "refunded",
    items: [],
    createdAtMs: nowMs,
  },
  {
    id: "sale_5_online_mirrored",
    billNo: "ONL-901",
    onlineOrderId: "ord_901",
    orderType: "ONLINE",
    terminalId: "online_store",
    grossTotal: 600,
    discountTotal: 0,
    totalAmount: 600,
    paymentMethod: "ONLINE",
    transactionStatus: "completed",
    items: [{ productId: "p3", name: "Grocery Pack", qty: 1, purchasePrice: 400 }], // COGS = 400
    createdAtMs: nowMs,
  },
];

const onlineOrders = [
  // Already mirrored in salesList via onlineOrderId: "ord_901" -> must NOT be counted twice!
  { id: "ord_901", orderId: "ONL-901", status: "Delivered", totalAmount: 600, paymentMode: "ONLINE", createdAtMs: nowMs },
  // Delivered online order not yet in salesList -> should be included once!
  { id: "ord_902", orderId: "ONL-902", status: "Delivered", totalAmount: 300, paymentMode: "UPI", items: [{ productId: "p3", qty: 1, purchasePrice: 100 }], createdAtMs: nowMs },
  // Rejected online order -> excluded
  { id: "ord_903", orderId: "ONL-903", status: "Rejected", totalAmount: 999, paymentMode: "ONLINE", createdAtMs: nowMs },
];

const unified = buildUnifiedSalesEntries({ salesList, onlineOrders, terminals });
const completedSales = unified.filter((u) => u.status === "completed");
assert(completedSales.length === 4, "Deduplicated online order already in sales and excluded rejected/cancelled/refunded from completed sales");

// Purchases deduplication: PUR-100 appears in both `purchases` and `invoices` -> must count once!
const purchasesList = [
  { id: "pur_1", billNo: "PUR-100", supplierName: "Fresh Farms", totalAmount: 1000, paidAmount: 400, paymentMode: "Credit", terminalId: "term_hotel", createdAtMs: nowMs },
];
const invoicesList = [
  { id: "inv_dup", billNo: "PUR-100", supplierName: "Fresh Farms", total: 1000, paymentMode: "Credit", createdAtMs: nowMs },
];
const dedupPurchases = buildDeduplicatedPurchases(purchasesList, invoicesList);
assert(dedupPurchases.length === 1 && dedupPurchases[0].pendingAmount === 600, "Purchases deduplicated against invoices; pending payable = ₹600");

// 5. Financial Snapshot, P&L Formulas & Unapproved Expense Exclusion
const incomesList = [
  { id: "inc_1", category: "Service / Consultation", amount: 250, paymentMethod: "Cash", terminalId: "term_hotel", incomeDate: new Date(nowMs).toISOString().slice(0, 10), createdAtMs: nowMs },
  // Tagged pos_sale -> must NOT duplicate POS sales!
  { id: "inc_dup", sourceType: "pos_sale", category: "POS Sales", amount: 900, paymentMethod: "Cash", createdAtMs: nowMs },
];

const expensesList = [
  { id: "exp_1", category: "Electricity", amount: 150, status: EXPENSE_STATUS.PAID, paymentMethod: "Cash", terminalId: "term_hotel", expenseDate: new Date(nowMs).toISOString().slice(0, 10), createdAtMs: nowMs },
  { id: "exp_2", category: "Rent", amount: 200, status: EXPENSE_STATUS.APPROVED, paymentMethod: "Bank Transfer", terminalId: "term_cafe", expenseDate: new Date(nowMs).toISOString().slice(0, 10), createdAtMs: nowMs },
  // Pending & Rejected MUST NOT be in P&L!
  { id: "exp_3_pending", category: "Marketing", amount: 5000, status: EXPENSE_STATUS.PENDING_APPROVAL, paymentMethod: "Cash", terminalId: "term_hotel", expenseDate: new Date(nowMs).toISOString().slice(0, 10), createdAtMs: nowMs },
  { id: "exp_4_rejected", category: "Maintenance", amount: 3000, status: EXPENSE_STATUS.REJECTED, paymentMethod: "Cash", terminalId: "term_cafe", expenseDate: new Date(nowMs).toISOString().slice(0, 10), createdAtMs: nowMs },
];

const bankAccounts = [{ id: "bank_1", bankName: "HDFC", openingBalance: 10000, isPrimary: true, isActive: true }];
const customersList = [{ id: "9876543210", phone: "9876543210", name: "Ravi", creditBalance: 450, creditLimit: 2000 }];

const snapshot = computeFinancialSnapshot({
  salesList,
  onlineOrders,
  purchasesList,
  invoicesList,
  incomesList,
  expensesList,
  bankAccounts,
  customersList,
  terminals,
  timeframe: "all",
});

// Gross Sales: 1000 (HTL-001) + 500 (CAF-001) + 600 (ONL-901) + 300 (ONL-902) = 2400
// Returns: 200 (HTL-002); Discounts: 100 (HTL-001) -> Net Sales = 2400 - 200 - 100 = 2100
// Wait: HTL-001 totalAmount=900, gross=1000, disc=100. Net Sales = 2100.
// COGS: 300 + 100 + 400 + 100 = 900.
// Gross Profit = 2100 - 900 = 1200.
// Other Income = 250.
// Approved Operating Expenses = 150 + 200 = 350 (pending 5000 & rejected 3000 excluded!).
// Net Profit = 1200 + 250 - 350 = 1100.
assert(snapshot.kpis.grossSalesRevenue === 2400, `Gross Sales = ₹2400 (got ${snapshot.kpis.grossSalesRevenue})`);
assert(snapshot.kpis.salesReturns === 200, `Sales Returns = ₹200 (got ${snapshot.kpis.salesReturns})`);
assert(snapshot.kpis.discountsTotal === 100, `Discounts = ₹100 (got ${snapshot.kpis.discountsTotal})`);
assert(snapshot.kpis.netSales === 2100, `Net Sales = ₹2100 (got ${snapshot.kpis.netSales})`);
assert(snapshot.kpis.cogsTotal === 900, `COGS = ₹900 (got ${snapshot.kpis.cogsTotal})`);
assert(snapshot.kpis.grossProfit === 1200, `Gross Profit = Net Sales - COGS = ₹1200 (got ${snapshot.kpis.grossProfit})`);
assert(snapshot.kpis.otherIncomeTotal === 250, `Other Income = ₹250 (got ${snapshot.kpis.otherIncomeTotal})`);
assert(snapshot.kpis.approvedExpensesTotal === 350, `Approved Expenses = ₹350, unapproved excluded (got ${snapshot.kpis.approvedExpensesTotal})`);
assert(snapshot.kpis.netProfit === 1100, `Net Profit = Gross Profit + Other Income - Expenses = ₹1100 (got ${snapshot.kpis.netProfit})`);
assert(snapshot.kpis.accountsReceivable === 450, `Accounts Receivable = ₹450 (got ${snapshot.kpis.accountsReceivable})`);
assert(snapshot.kpis.accountsPayable === 600, `Accounts Payable = ₹600 (got ${snapshot.kpis.accountsPayable})`);

// Cash in Hand: +900 (HTL-001 Cash) - 200 (HTL-002 Cash Refund) + 250 (Manual Cash Income) - 150 (Paid Cash Expense) = 800
// Bank Balance: 10000 (Opening) + 500 (UPI CAF-001) + 600 (ONLINE ONL-901) + 300 (UPI ONL-902) = 11400 (exp_2 is APPROVED not PAID yet)
assert(snapshot.kpis.cashInHand === 800, `Cash in Hand = ₹800 (got ${snapshot.kpis.cashInHand})`);
assert(snapshot.kpis.bankBalance === 11400, `Bank Balance = ₹11400 (got ${snapshot.kpis.bankBalance})`);

// 6. Terminal-wise Isolation (FM authorized ONLY for term_hotel and term_cafe, NOT term_market)
const fmSnapshot = computeFinancialSnapshot({
  salesList: [...salesList, { id: "sale_mkt", billNo: "MKT-1", terminalId: "term_market", totalAmount: 9999, paymentMethod: "Cash", transactionStatus: "completed", items: [], createdAtMs: nowMs }],
  terminals,
  timeframe: "all",
  sessionContext: fmContext,
});
assert(!fmSnapshot.byTerminal.some((t) => t.terminalId === "term_market"), "Unauthorized terminal data is strictly excluded for scoped Finance Manager");

// 7. Budget vs Actual Evaluation
const curMonthKey = new Date(nowMs).toISOString().slice(0, 7);
const budgetsEval = evaluateBudgetsVsActual(
  [{ id: "b1", name: "Hotel Electricity", periodType: "monthly", periodKey: curMonthKey, terminalId: "term_hotel", category: "Electricity", allocatedAmount: 100, alertThresholdPercent: 85 }],
  expensesList
);
assert(budgetsEval[0].actualSpent === 150 && budgetsEval[0].isExceeded === true && budgetsEval[0].remaining === -50, "Budget vs Actual detects overspending accurately");

// 8. Firestore Rules & App Security Checks
const rulesPath = path.join(rootDir, "firestore.rules");
const rules = fs.readFileSync(rulesPath, "utf8");
assert(rules.includes("isApprovedFinanceStaff"), "firestore.rules defines isApprovedFinanceStaff helper");
assert(rules.includes("isFinanceManagerStaff"), "firestore.rules defines isFinanceManagerStaff helper");
assert(rules.includes("match /finance_expenses/{expenseId}"), "firestore.rules secures finance_expenses");
assert(rules.includes("request.resource.data.approvedById != resource.data.requestedById"), "firestore.rules blocks staff self-approval of expenses");
assert(rules.includes("match /finance_audit_logs/{logId}"), "firestore.rules protects finance_audit_logs as immutable");
assert(rules.includes("match /staff_attendance/{dateId}"), "firestore.rules secures staff_attendance for owner and finance manager");

// 9. Attendance Time Parsing, Late Detection & Salary Deduction Calculation
assert(parseTimeToMinutes("09:00 AM") === 540, "Parses 09:00 AM to 540 minutes");
assert(parseTimeToMinutes("18:30") === 1110 && formatMinutesTo12Hour(1110) === "06:30 PM", "Parses 24h time and formats to 12h AM/PM");
assert(calculateLateMinutes("09:15 AM", "09:00 AM", 15) === 0, "09:15 AM within 15m grace is not late");
assert(calculateLateMinutes("09:25 AM", "09:00 AM", 15) === 25, "09:25 AM beyond 15m grace is 25m late");

const sampleAttendance = [
  { id: "2026-12-01", date: "2026-12-01", records: { "WTR-1": { status: "present", inTime: "09:05 AM" } } },
  { id: "2026-12-02", date: "2026-12-02", records: { "WTR-1": { status: "present", inTime: "09:30 AM" } } }, // late 30m
  { id: "2026-12-03", date: "2026-12-03", records: { "WTR-1": { status: "half_day", inTime: "01:00 PM" } } }, // half day + late
  { id: "2026-12-04", date: "2026-12-04", records: { "WTR-1": { status: "leave" } } }, // 1 paid leave (free)
  { id: "2026-12-05", date: "2026-12-05", records: { "WTR-1": { status: "leave" } } }, // 2nd leave -> 1 unpaid
  { id: "2026-12-06", date: "2026-12-06", records: { "WTR-1": { status: "absent" } } }, // 1 absent
];
const attSum = summarizeStaffMonthlyAttendance(sampleAttendance, "WTR-1", undefined, "2026-12");
assert(
  attSum.present === 2 && attSum.halfDay === 1 && attSum.leave === 2 && attSum.absent === 1 && attSum.lateCount === 2,
  `Attendance summary counts P:2 H:1 L:2 A:1 Late:2 (got P:${attSum.present} H:${attSum.halfDay} L:${attSum.leave} A:${attSum.absent} Late:${attSum.lateCount})`
);
const salCalc = calculateSalaryWithDeductions({
  baseSalary: 15000, // ₹500/day for 30 days
  attendanceSummary: attSum,
});
// Absent: 1 * 500 = 500; Half: 0.5 * 500 = 250; Unpaid leave: (2 - 1) * 500 = 500; Late: 2 * 100 = 200 -> Total deduction = 1450, Net = 13550
assert(
  salCalc.totalDeduction === 1450 && salCalc.netSalary === 13550,
  `Salary deduction = ₹1450, Net Salary = ₹13550 (got ded=${salCalc.totalDeduction}, net=${salCalc.netSalary})`
);

// 10. Finance Dashboard includes Waste Loss in Net Profit
const dashAnalytics = computeFinanceDashboard({
  salesList,
  onlineOrders,
  terminals,
  expensesList,
  wasteRecords: [{ id: "w1", terminalId: "term_hotel", totalLoss: 150, createdAtMs: nowMs }],
  timeframe: "all",
});
assert(
  dashAnalytics.kpis.wasteLoss === 150 && dashAnalytics.kpis.netProfit === 900,
  `Finance Dashboard deducts wasteLoss ₹150 from netProfit (got waste=${dashAnalytics.kpis.wasteLoss}, net=${dashAnalytics.kpis.netProfit})`
);

console.log("\n==================================================================");
console.log(`🎯 SUMMARY: ${passed}/${total} Finance Module Checks Passed`);
console.log("==================================================================");
