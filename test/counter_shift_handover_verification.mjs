import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CASH_MOVEMENT_TYPES,
  COUNTER_SHIFT_STATUSES,
  COUNTER_STATUSES,
  buildCounterLiveMetrics,
  calculateCounterCashSummary,
  calculateDenominationTotal,
  calculateHandoverReconciliation,
  generateUniqueCounterCode,
  getDefaultHandoverChecklist,
  isDuplicateCounterCode,
  normalizeCounterCode,
} from "../src/utils/counterShiftService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

let passed = 0;
let total = 0;

function assert(condition, label) {
  total += 1;
  if (condition) {
    console.log(`✅ [PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`❌ [FAIL] ${label}`);
    process.exitCode = 1;
  }
}

console.log("==================================================================");
console.log("🧪 COUNTER MANAGEMENT & SHIFT HANDOVER VERIFICATION SUITE");
console.log("==================================================================\n");

// 1. Counter Code Normalization & Uniqueness
assert(normalizeCounterCode(" cnt 01! ") === "CNT01", "Normalizes counter code cleanly");
const counters = [];
const c1 = generateUniqueCounterCode(counters);
assert(c1 === "CNT-01", "Generates CNT-01 for first counter");
counters.push({ id: "cnt_1", code: c1, name: "Main Cash Counter" });
const c2 = generateUniqueCounterCode(counters);
assert(c2 === "CNT-02", "Generates CNT-02 for second counter");
assert(
  isDuplicateCounterCode(counters, "cnt-01", null) === true,
  "Detects duplicate counter code case-insensitively"
);
assert(
  isDuplicateCounterCode(counters, "CNT-01", "cnt_1") === false,
  "Allows keeping same code when editing the same counter"
);

// 2. Denomination Calculator
const denomTotal = calculateDenominationTotal(
  { 500: 4, 200: 3, 100: 5, 50: 2, 20: 5, 10: 10 },
  35.5
);
// 2000 + 600 + 500 + 100 + 100 + 100 + 35.5 = 3435.5
assert(denomTotal === 3435.5, "Calculates denomination notes + loose coins accurately");

// 3. Cash Drawer Summary (Opening Float + Sales - Refunds + In - Safe Drop - Petty Cash)
const cashSummary = calculateCounterCashSummary({
  openingFloat: 1000,
  cashSales: 4500,
  cashRefunds: 200,
  movements: [
    { type: CASH_MOVEMENT_TYPES.CASH_IN, amount: 500 },
    { type: CASH_MOVEMENT_TYPES.CASH_DROP, amount: 2000 },
    { type: CASH_MOVEMENT_TYPES.PETTY_CASH, amount: 150 },
  ],
});
// 1000 + 4500 - 200 + 500 - 2000 - 150 = 3650
assert(cashSummary.totalCashIn === 500, "Sums cash float top-ups");
assert(cashSummary.totalCashDrops === 2000, "Sums safe cash drops");
assert(cashSummary.totalPettyCashOut === 150, "Sums petty cash payouts");
assert(
  cashSummary.expectedCashInDrawer === 3650,
  "Computes expected cash in drawer accurately"
);

// 4. Live Counter Metrics + Linked Terminal Session + Cash Limit Alert
const liveMetrics = buildCounterLiveMetrics({
  counter: {
    id: "cnt_1",
    name: "Main Billing Counter",
    code: "CNT-01",
    terminalId: "term_1",
    status: COUNTER_STATUSES.ACTIVE,
    shiftStatus: COUNTER_SHIFT_STATUSES.OPEN,
    currentShiftId: "sess_1",
    cashLimitAlert: 5000,
  },
  linkedTerminal: {
    id: "term_1",
    sessionStatus: "open",
    currentSessionId: "sess_1",
    activeStaffId: "EMP-1",
    activeStaffName: "Arun",
  },
  terminalSession: {
    id: "sess_1",
    status: "open",
    staffId: "EMP-1",
    staffName: "Arun",
    openedAtMs: 1700000000000,
    openingCash: 1000,
    totalCashSales: 6000,
    totalUpiSales: 2500,
    totalCardSales: 1000,
    totalCreditSales: 0,
    totalSales: 9500,
    totalRefunds: 100,
    totalCashRefunds: 100,
    transactionCount: 18,
  },
  counterMovements: [
    {
      id: "m1",
      counterId: "cnt_1",
      shiftId: "sess_1",
      type: CASH_MOVEMENT_TYPES.CASH_DROP,
      amount: 1500,
      createdAtMs: 1700001000000,
    },
  ],
});
// Expected cash = 1000 + 6000 - 100 - 1500 = 5400 (>= 5000 limit!)
assert(liveMetrics.isShiftOpen === true, "Detects open counter shift via linked terminal session");
assert(liveMetrics.expectedCashInDrawer === 5400, "Integrates terminal sales & counter drops");
assert(liveMetrics.isCashLimitExceeded === true, "Triggers cash drawer limit alert above threshold");

// 5. Shift Handover Reconciliation (Balanced / Excess / Shortage + Carry Forward)
const balancedRecon = calculateHandoverReconciliation({
  expectedCash: 5400,
  actualCashCounted: 5400,
  cashCarriedForward: 1000,
});
assert(balancedRecon.variance === 0, "Zero variance when counted matches expected");
assert(balancedRecon.varianceStatus === "balanced", "Marks exact match as balanced");
assert(balancedRecon.cashHandedOverToSafe === 4400, "Calculates cash handed over to safe");

const shortageRecon = calculateHandoverReconciliation({
  expectedCash: 5400,
  actualCashCounted: 5250,
  cashCarriedForward: 6000, // exceeds actual counted -> should clamp to 5250
});
assert(shortageRecon.variance === -150, "Detects cash shortage variance");
assert(shortageRecon.varianceStatus === "shortage", "Marks negative variance as shortage");
assert(shortageRecon.cashCarriedForward === 5250, "Clamps carry-forward float to actual cash");
assert(shortageRecon.cashHandedOverToSafe === 0, "Safe drop is 0 when full cash kept as float");

const excessRecon = calculateHandoverReconciliation({
  expectedCash: 3000,
  actualCashCounted: 3120,
  cashCarriedForward: 1000,
});
assert(excessRecon.variance === 120, "Detects positive excess variance");
assert(excessRecon.varianceStatus === "excess", "Marks positive variance as excess");
assert(excessRecon.cashHandedOverToSafe === 2120, "Subtracts retained float from counted cash");

// 6. Default Checklist
const checklist = getDefaultHandoverChecklist();
assert(Array.isArray(checklist) && checklist.length === 5, "Provides 5-item default handover checklist");

// 7. Firestore Security Rules Verification
const rulesText = fs.readFileSync(path.join(rootDir, "firestore.rules"), "utf8");
assert(rulesText.includes("match /counters/{counterId}"), "firestore.rules includes counters collection rules");
assert(rulesText.includes("match /movements/{movementId}"), "firestore.rules includes counter movements rules");
assert(rulesText.includes("match /shift_handovers/{handoverId}"), "firestore.rules includes shift_handovers rules");

// 8. Dashboard & App Wiring Verification
const dashboardText = fs.readFileSync(path.join(rootDir, "src/screens/Dashboard.jsx"), "utf8");
const appText = fs.readFileSync(path.join(rootDir, "src/App.jsx"), "utf8");
assert(dashboardText.includes("Counter Management"), "Dashboard sidebar includes Counter Management");
assert(dashboardText.includes("Shift Handover"), "Dashboard sidebar includes Shift Handover");
assert(dashboardText.includes('activeTab === "counters"'), "Dashboard renders CounterManagement tab");
assert(dashboardText.includes('activeTab === "shift_handover"'), "Dashboard renders ShiftHandover tab");
assert(appText.includes('path="/counters"'), "App.jsx defines /counters route");
assert(appText.includes('path="/shift-handover"'), "App.jsx defines /shift-handover route");

console.log("\n==================================================================");
console.log(`📊 SUMMARY: ${passed}/${total} checks passed`);
console.log("==================================================================");
if (passed !== total) {
  process.exit(1);
}
