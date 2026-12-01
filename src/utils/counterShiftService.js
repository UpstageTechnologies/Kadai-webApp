import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  SESSION_STATUSES,
  closeTerminalSession,
  openTerminalSession,
  toMillis,
} from "./terminalService.js";

export const COUNTER_TYPES = [
  { id: "billing", label: "Billing & Cash Counter", icon: "🧾" },
  { id: "parcel", label: "Takeaway / Parcel Counter", icon: "🥡" },
  { id: "pickup", label: "Pickup / Dispatch Desk", icon: "📦" },
  { id: "express", label: "Express Checkout", icon: "⚡" },
  { id: "beverage", label: "Cafe / Beverage Bar", icon: "☕" },
  { id: "service", label: "Service / Token Desk", icon: "🛎️" },
];

export const COUNTER_STATUSES = {
  ACTIVE: "active",
  INACTIVE: "inactive",
  MAINTENANCE: "maintenance",
};

export const COUNTER_SHIFT_STATUSES = {
  OPEN: "open",
  CLOSED: "closed",
};

export const CASH_MOVEMENT_TYPES = {
  OPENING_FLOAT: "opening_float",
  CASH_IN: "cash_in",
  CASH_DROP: "cash_drop",
  PETTY_CASH: "petty_cash",
  CLOSING_COUNT: "closing_count",
};

export const HANDOVER_STATUSES = {
  PENDING_ACCEPTANCE: "pending_acceptance",
  COMPLETED: "completed",
  DISPUTED: "disputed",
};

export const SHIFT_SLOTS = [
  "Morning Shift",
  "Afternoon Shift",
  "Evening Shift",
  "Night Shift",
  "Full Day Shift",
  "Custom Shift",
];

export const CASH_DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export function getDefaultHandoverChecklist() {
  return [
    { id: "cash_counted", label: "Physical cash drawer counted & denominations verified", checked: false },
    { id: "pending_orders", label: "Pending / held bills & open tables reviewed", checked: false },
    { id: "devices_checked", label: "POS printer, UPI QR & card machine verified working", checked: false },
    { id: "stock_communicated", label: "Low-stock items & prep shortages communicated", checked: false },
    { id: "counter_clean", label: "Counter area cleaned & keys / access cards handed over", checked: false },
  ];
}

export function round2(num) {
  const n = Number(num || 0);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

export function normalizeCounterCode(code) {
  return String(code || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "");
}

export function generateUniqueCounterCode(existingCounters = []) {
  const used = new Set(
    existingCounters.map((c) => normalizeCounterCode(c.code)).filter(Boolean)
  );
  let num = existingCounters.length + 1;
  while (num < 9999) {
    const candidate = `CNT-${String(num).padStart(2, "0")}`;
    if (!used.has(candidate)) return candidate;
    num += 1;
  }
  return `CNT-${Date.now().toString().slice(-4)}`;
}

export function isDuplicateCounterCode(counters = [], code, excludeCounterId = null) {
  const normalized = normalizeCounterCode(code);
  if (!normalized) return false;
  return counters.some(
    (c) => c.id !== excludeCounterId && normalizeCounterCode(c.code) === normalized
  );
}

export function getCounterTypeMeta(typeId) {
  return COUNTER_TYPES.find((t) => t.id === typeId) || COUNTER_TYPES[0];
}

export function calculateDenominationTotal(denominations = {}, coinsMisc = 0) {
  const notesSum = CASH_DENOMINATIONS.reduce((sum, denom) => {
    const count = Math.max(0, Math.floor(Number(denominations?.[denom] || 0)));
    return sum + denom * count;
  }, 0);
  const extra = Math.max(0, Number(coinsMisc || 0) || 0);
  return round2(notesSum + extra);
}

/**
 * Computes cash drawer totals from opening float, cash sales, refunds & drawer movements.
 */
export function calculateCounterCashSummary({
  openingFloat = 0,
  cashSales = 0,
  cashRefunds = 0,
  movements = [],
} = {}) {
  const openAmt = round2(openingFloat);
  const salesAmt = round2(cashSales);
  const refundsAmt = round2(cashRefunds);

  let totalCashIn = 0;
  let totalCashDrops = 0;
  let totalPettyCashOut = 0;

  for (const m of movements) {
    const amt = Math.max(0, Number(m?.amount || 0));
    if (!amt) continue;
    if (m.type === CASH_MOVEMENT_TYPES.CASH_IN) {
      totalCashIn += amt;
    } else if (m.type === CASH_MOVEMENT_TYPES.CASH_DROP) {
      totalCashDrops += amt;
    } else if (m.type === CASH_MOVEMENT_TYPES.PETTY_CASH) {
      totalPettyCashOut += amt;
    }
  }

  const expectedCashInDrawer = round2(
    openAmt + salesAmt - refundsAmt + totalCashIn - totalCashDrops - totalPettyCashOut
  );

  return {
    openingFloat: openAmt,
    cashSales: salesAmt,
    cashRefunds: refundsAmt,
    totalCashIn: round2(totalCashIn),
    totalCashDrops: round2(totalCashDrops),
    totalPettyCashOut: round2(totalPettyCashOut),
    expectedCashInDrawer,
  };
}

/**
 * Reconciles physical counted cash vs expected drawer cash and computes carry-forward vs safe drop.
 */
export function calculateHandoverReconciliation({
  expectedCash = 0,
  actualCashCounted = 0,
  cashCarriedForward = 0,
} = {}) {
  const expected = round2(expectedCash);
  const actual = Math.max(0, round2(actualCashCounted));
  const variance = round2(actual - expected);

  let varianceStatus = "balanced";
  if (Math.abs(variance) >= 0.01) {
    varianceStatus = variance > 0 ? "excess" : "shortage";
  }

  const safeCarryForward = Math.min(actual, Math.max(0, round2(cashCarriedForward)));
  const cashHandedOverToSafe = round2(actual - safeCarryForward);

  return {
    expectedCash: expected,
    actualCashCounted: actual,
    variance,
    varianceStatus,
    cashCarriedForward: safeCarryForward,
    cashHandedOverToSafe,
  };
}

/**
 * Combines counter record, linked terminal + active session, and current shift movements into live metrics.
 */
export function buildCounterLiveMetrics({
  counter,
  linkedTerminal = null,
  terminalSession = null,
  counterMovements = [],
} = {}) {
  if (!counter) return null;

  const hasOpenTerminalSession =
    Boolean(linkedTerminal) &&
    linkedTerminal.sessionStatus === SESSION_STATUSES.OPEN &&
    Boolean(linkedTerminal.currentSessionId) &&
    Boolean(terminalSession) &&
    terminalSession.id === linkedTerminal.currentSessionId;

  const isCounterOpen = counter.shiftStatus === COUNTER_SHIFT_STATUSES.OPEN;
  const isShiftOpen = hasOpenTerminalSession || isCounterOpen;

  const activeShiftId = hasOpenTerminalSession
    ? terminalSession.id
    : counter.currentShiftId || null;

  const shiftMovements = counterMovements.filter((m) => {
    if (!isShiftOpen) return false;
    if (activeShiftId && m.shiftId) return m.shiftId === activeShiftId;
    const openedMs = hasOpenTerminalSession
      ? toMillis(terminalSession.openedAt || terminalSession.openedAtMs)
      : toMillis(counter.openedAtMs);
    return toMillis(m.createdAt || m.createdAtMs) >= openedMs;
  });

  const openingFloat = hasOpenTerminalSession
    ? round2(terminalSession.openingCash ?? counter.openingFloat ?? 0)
    : isCounterOpen
    ? round2(counter.openingFloat ?? counter.defaultOpeningFloat ?? 0)
    : 0;

  const cashSales = hasOpenTerminalSession ? round2(terminalSession.totalCashSales) : 0;
  const upiSales = hasOpenTerminalSession ? round2(terminalSession.totalUpiSales) : 0;
  const cardSales = hasOpenTerminalSession ? round2(terminalSession.totalCardSales) : 0;
  const creditSales = hasOpenTerminalSession ? round2(terminalSession.totalCreditSales) : 0;
  const totalSales = hasOpenTerminalSession ? round2(terminalSession.totalSales) : 0;
  const totalRefunds = hasOpenTerminalSession ? round2(terminalSession.totalRefunds) : 0;
  const cashRefunds = hasOpenTerminalSession ? round2(terminalSession.totalCashRefunds) : 0;
  const billsCount = hasOpenTerminalSession ? Number(terminalSession.transactionCount || 0) : 0;

  const cashSummary = calculateCounterCashSummary({
    openingFloat,
    cashSales,
    cashRefunds,
    movements: shiftMovements,
  });

  const cashLimitAlert = round2(counter.cashLimitAlert || 0);
  const isCashLimitExceeded =
    isShiftOpen && cashLimitAlert > 0 && cashSummary.expectedCashInDrawer >= cashLimitAlert;

  return {
    isShiftOpen,
    sourceMode: hasOpenTerminalSession
      ? "terminal_session"
      : isCounterOpen
      ? "counter_shift"
      : "closed",
    activeShiftId,
    activeStaffId: hasOpenTerminalSession
      ? terminalSession.staffId || linkedTerminal.activeStaffId || counter.activeStaffId
      : isCounterOpen
      ? counter.activeStaffId
      : null,
    activeStaffName: hasOpenTerminalSession
      ? terminalSession.staffName || linkedTerminal.activeStaffName || counter.activeStaffName
      : isCounterOpen
      ? counter.activeStaffName
      : null,
    openedAtMs: hasOpenTerminalSession
      ? toMillis(terminalSession.openedAt || terminalSession.openedAtMs)
      : isCounterOpen
      ? toMillis(counter.openedAtMs)
      : 0,
    totalSales,
    upiSales,
    cardSales,
    creditSales,
    totalRefunds,
    billsCount,
    shiftMovements,
    ...cashSummary,
    isCashLimitExceeded,
  };
}

export function subscribeCounters(db, shopId, onData, onError) {
  if (!shopId) return () => {};
  return onSnapshot(
    collection(db, "users", shopId, "counters"),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => String(a.code || "").localeCompare(String(b.code || "")));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeCounterMovements(db, shopId, counterId, onData, onError) {
  if (!shopId || !counterId) return () => {};
  return onSnapshot(
    collection(db, "users", shopId, "counters", counterId, "movements"),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => toMillis(b.createdAt || b.createdAtMs) - toMillis(a.createdAt || a.createdAtMs));
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function fetchAllCounterMovements(db, shopId, counters = []) {
  if (!shopId || !Array.isArray(counters) || counters.length === 0) return [];
  const snaps = await Promise.all(
    counters.map((c) => getDocs(collection(db, "users", shopId, "counters", c.id, "movements")))
  );
  const all = [];
  snaps.forEach((snap, idx) => {
    const c = counters[idx];
    snap.docs.forEach((d) => {
      all.push({
        id: d.id,
        counterId: c.id,
        counterName: c.name,
        ...d.data(),
      });
    });
  });
  return all.sort(
    (a, b) => toMillis(b.createdAt || b.createdAtMs) - toMillis(a.createdAt || a.createdAtMs)
  );
}

export async function saveCounter(
  db,
  shopId,
  counterData,
  existingCounters = [],
  editingCounterId = null
) {
  if (!shopId) throw new Error("Shop authentication missing.");
  const cleanName = String(counterData.name || "").trim();
  if (!cleanName) throw new Error("Counter name is required.");

  const rawCode = counterData.code
    ? normalizeCounterCode(counterData.code)
    : generateUniqueCounterCode(existingCounters);
  if (!rawCode) throw new Error("Counter code is required.");

  if (isDuplicateCounterCode(existingCounters, rawCode, editingCounterId)) {
    throw new Error(`Counter code "${rawCode}" already exists.`);
  }

  const dupSnap = await getDocs(
    query(collection(db, "users", shopId, "counters"), where("code", "==", rawCode))
  );
  const conflictDoc = dupSnap.docs.find((d) => d.id !== editingCounterId);
  if (conflictDoc) {
    throw new Error(`Counter code "${rawCode}" is already used by another counter.`);
  }

  const assignedStaffList = Array.isArray(counterData.assignedStaff)
    ? counterData.assignedStaff.map((s) => ({
        staffId: String(s.staffId || s.id),
        name: String(s.name || "Staff"),
        role: String(s.role || "cashier"),
      }))
    : [];
  const assignedStaffIds = Array.from(new Set(assignedStaffList.map((s) => s.staffId)));

  const statusVal =
    counterData.status === COUNTER_STATUSES.INACTIVE
      ? COUNTER_STATUSES.INACTIVE
      : counterData.status === COUNTER_STATUSES.MAINTENANCE
      ? COUNTER_STATUSES.MAINTENANCE
      : COUNTER_STATUSES.ACTIVE;

  const payload = {
    shopId,
    name: cleanName,
    code: rawCode,
    counterType: counterData.counterType || "billing",
    floorId: counterData.floorId || "",
    floorName: counterData.floorName || "Main Floor",
    terminalId: counterData.terminalId || "",
    terminalName: counterData.terminalName || "",
    terminalCode: counterData.terminalCode || "",
    defaultOpeningFloat: Math.max(0, round2(counterData.defaultOpeningFloat || 0)),
    cashLimitAlert: Math.max(0, round2(counterData.cashLimitAlert || 0)),
    printerLabel: String(counterData.printerLabel || "").trim(),
    notes: String(counterData.notes || "").trim(),
    assignedStaff: assignedStaffList,
    assignedStaffIds,
    status: statusVal,
    isActive: statusVal === COUNTER_STATUSES.ACTIVE,
    updatedAt: serverTimestamp(),
  };

  if (editingCounterId) {
    await setDoc(doc(db, "users", shopId, "counters", editingCounterId), payload, {
      merge: true,
    });
    return { id: editingCounterId, ...payload };
  }

  const counterRef = doc(collection(db, "users", shopId, "counters"));
  const createPayload = {
    ...payload,
    id: counterRef.id,
    shiftStatus: COUNTER_SHIFT_STATUSES.CLOSED,
    currentShiftId: null,
    currentHandoverId: null,
    activeStaffId: null,
    activeStaffName: null,
    openingFloat: 0,
    currentCashInDrawer: 0,
    openedAtMs: null,
    lastHandoverAtMs: null,
    createdAt: serverTimestamp(),
  };
  await setDoc(counterRef, createPayload);
  return createPayload;
}

export async function toggleCounterStatus(db, shopId, counter, nextStatus) {
  if (!shopId || !counter?.id) throw new Error("Invalid counter.");
  const targetStatus =
    nextStatus ||
    (counter.status === COUNTER_STATUSES.ACTIVE
      ? COUNTER_STATUSES.INACTIVE
      : COUNTER_STATUSES.ACTIVE);

  if (
    targetStatus !== COUNTER_STATUSES.ACTIVE &&
    counter.shiftStatus === COUNTER_SHIFT_STATUSES.OPEN
  ) {
    throw new Error("Cannot deactivate or put counter in maintenance while a shift is open.");
  }

  await updateDoc(doc(db, "users", shopId, "counters", counter.id), {
    status: targetStatus,
    isActive: targetStatus === COUNTER_STATUSES.ACTIVE,
    updatedAt: serverTimestamp(),
  });
  return targetStatus;
}

export async function deleteCounter(db, shopId, counter) {
  if (!shopId || !counter?.id) throw new Error("Invalid counter.");
  if (counter.shiftStatus === COUNTER_SHIFT_STATUSES.OPEN) {
    throw new Error("Cannot delete a counter while its shift is currently open.");
  }
  const ref = doc(db, "users", shopId, "counters", counter.id);
  const snap = await getDoc(ref);
  if (snap.exists() && snap.data().shiftStatus === COUNTER_SHIFT_STATUSES.OPEN) {
    throw new Error("Cannot delete counter: shift is currently open.");
  }
  await deleteDoc(ref);
}

export async function seedCountersFromTerminals(
  db,
  shopId,
  terminals = [],
  existingCounters = []
) {
  if (!shopId) throw new Error("Shop ID missing.");
  if (!Array.isArray(terminals) || terminals.length === 0) {
    throw new Error("No POS terminals found to import.");
  }

  const linkedTerminalIds = new Set(
    existingCounters.map((c) => c.terminalId).filter(Boolean)
  );
  const workingCounters = [...existingCounters];
  const toCreate = [];

  for (const term of terminals) {
    if (linkedTerminalIds.has(term.id)) continue;
    const code = generateUniqueCounterCode(workingCounters);
    const ref = doc(collection(db, "users", shopId, "counters"));
    const item = {
      id: ref.id,
      shopId,
      name: term.name || `Counter (${term.code || "POS"})`,
      code,
      counterType: "billing",
      floorId: term.floorId || "",
      floorName: term.floorName || "Main Floor",
      terminalId: term.id,
      terminalName: term.name || "",
      terminalCode: term.code || "",
      defaultOpeningFloat: 1000,
      cashLimitAlert: 15000,
      printerLabel: "",
      notes: "Imported from POS Terminal",
      assignedStaff: Array.isArray(term.assignedStaff) ? term.assignedStaff : [],
      assignedStaffIds: Array.isArray(term.assignedStaffIds) ? term.assignedStaffIds : [],
      status: term.status === "inactive" ? COUNTER_STATUSES.INACTIVE : COUNTER_STATUSES.ACTIVE,
      isActive: term.status !== "inactive",
      shiftStatus:
        term.sessionStatus === SESSION_STATUSES.OPEN
          ? COUNTER_SHIFT_STATUSES.OPEN
          : COUNTER_SHIFT_STATUSES.CLOSED,
      currentShiftId: term.currentSessionId || null,
      currentHandoverId: null,
      activeStaffId: term.activeStaffId || null,
      activeStaffName: term.activeStaffName || null,
      openingFloat: 0,
      currentCashInDrawer: 0,
      openedAtMs: term.sessionStatus === SESSION_STATUSES.OPEN ? Date.now() : null,
      lastHandoverAtMs: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    workingCounters.push(item);
    toCreate.push({ ref, item });
  }

  if (toCreate.length === 0) {
    return 0;
  }

  const batch = writeBatch(db);
  toCreate.forEach(({ ref, item }) => batch.set(ref, item));
  await batch.commit();
  return toCreate.length;
}

export async function openCounterShift(
  db,
  {
    shopId,
    counterId,
    staffId = "OWNER",
    staffName = "Store Owner",
    openingFloat = 0,
    shiftLabel = "Morning Shift",
    notes = "",
  }
) {
  if (!shopId || !counterId) throw new Error("Counter selection is required.");
  const openAmt = Math.max(0, round2(openingFloat));
  const nowMs = Date.now();
  const shiftId = `SHIFT-${nowMs}`;

  const counterRef = doc(db, "users", shopId, "counters", counterId);
  const movRef = doc(collection(db, "users", shopId, "counters", counterId, "movements"));
  const batch = writeBatch(db);

  batch.update(counterRef, {
    shiftStatus: COUNTER_SHIFT_STATUSES.OPEN,
    currentShiftId: shiftId,
    activeStaffId: String(staffId || "OWNER"),
    activeStaffName: String(staffName || "Store Owner"),
    lastActionStaffId: String(staffId || "OWNER"),
    openingFloat: openAmt,
    currentCashInDrawer: openAmt,
    shiftLabel: String(shiftLabel || "Morning Shift"),
    openedAtMs: nowMs,
    lastMovementAtMs: nowMs,
    updatedAt: serverTimestamp(),
  });

  batch.set(movRef, {
    id: movRef.id,
    shopId,
    counterId,
    shiftId,
    type: CASH_MOVEMENT_TYPES.OPENING_FLOAT,
    amount: openAmt,
    reason: notes || `Counter opened (${shiftLabel})`,
    staffId: String(staffId || "OWNER"),
    staffName: String(staffName || "Store Owner"),
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { shiftId, openingFloat: openAmt, openedAtMs: nowMs };
}

export async function closeCounterShift(
  db,
  {
    shopId,
    counterId,
    staffId = "OWNER",
    staffName = "Store Owner",
    actualClosingCash = 0,
    closingNotes = "",
  }
) {
  if (!shopId || !counterId) throw new Error("Counter selection is required.");
  const actualAmt = Math.max(0, round2(actualClosingCash));
  const nowMs = Date.now();

  const counterRef = doc(db, "users", shopId, "counters", counterId);
  const counterSnap = await getDoc(counterRef);
  const currentShiftId = counterSnap.exists() ? counterSnap.data().currentShiftId : null;
  const movRef = doc(collection(db, "users", shopId, "counters", counterId, "movements"));
  const batch = writeBatch(db);

  batch.update(counterRef, {
    shiftStatus: COUNTER_SHIFT_STATUSES.CLOSED,
    currentShiftId: null,
    activeStaffId: null,
    activeStaffName: null,
    lastActionStaffId: String(staffId || "OWNER"),
    currentCashInDrawer: actualAmt,
    lastMovementAtMs: nowMs,
    updatedAt: serverTimestamp(),
  });

  batch.set(movRef, {
    id: movRef.id,
    shopId,
    counterId,
    shiftId: currentShiftId || null,
    type: CASH_MOVEMENT_TYPES.CLOSING_COUNT,
    amount: actualAmt,
    reason: closingNotes || "Counter closed",
    staffId: String(staffId || "OWNER"),
    staffName: String(staffName || "Store Owner"),
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  return { closedAtMs: nowMs, actualClosingCash: actualAmt };
}

export async function recordCounterCashMovement(
  db,
  {
    shopId,
    counterId,
    counterName = "",
    type,
    amount,
    reason = "",
    staffId = "OWNER",
    staffName = "Store Owner",
    shiftId = null,
    currentExpectedCash = 0,
  }
) {
  if (!shopId || !counterId) throw new Error("Missing counter reference.");
  const amt = round2(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error("Please enter an amount greater than 0.");
  }
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) {
    throw new Error("Please enter a reason / remark for this cash drawer movement.");
  }

  const nowMs = Date.now();
  const nextDrawerBalance =
    type === CASH_MOVEMENT_TYPES.CASH_IN
      ? round2(currentExpectedCash + amt)
      : round2(Math.max(0, currentExpectedCash - amt));

  const movRef = doc(collection(db, "users", shopId, "counters", counterId, "movements"));
  const counterRef = doc(db, "users", shopId, "counters", counterId);
  const batch = writeBatch(db);

  batch.set(movRef, {
    id: movRef.id,
    shopId,
    counterId,
    counterName,
    shiftId: shiftId || null,
    type,
    amount: amt,
    reason: cleanReason,
    staffId: String(staffId || "OWNER"),
    staffName: String(staffName || "Store Owner"),
    createdAtMs: nowMs,
    createdAt: serverTimestamp(),
  });

  batch.update(counterRef, {
    currentCashInDrawer: nextDrawerBalance,
    lastActionStaffId: String(staffId || "OWNER"),
    lastMovementAtMs: nowMs,
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
  return { id: movRef.id, amount: amt, nextDrawerBalance, createdAtMs: nowMs };
}

export function subscribeShiftHandovers(db, shopId, onData, onError) {
  if (!shopId) return () => {};
  return onSnapshot(
    collection(db, "users", shopId, "shift_handovers"),
    (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort(
          (a, b) =>
            toMillis(b.handedOverAt || b.handedOverAtMs) -
            toMillis(a.handedOverAt || a.handedOverAtMs)
        );
      onData(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function createShiftHandover(
  db,
  {
    shopId,
    counter = null,
    terminal = null,
    session = null,
    outgoingStaffId,
    outgoingStaffName,
    incomingStaffId,
    incomingStaffName,
    shiftLabel = "Morning Shift",
    shiftStartedAtMs = null,
    openingCash = 0,
    cashSales = 0,
    upiSales = 0,
    cardSales = 0,
    creditSales = 0,
    totalSales = 0,
    totalRefunds = 0,
    totalCashRefunds = 0,
    billsCount = 0,
    cashInTotal = 0,
    cashDropTotal = 0,
    pettyCashTotal = 0,
    expectedCash = 0,
    denominations = {},
    coinsMisc = 0,
    actualCashCounted = 0,
    cashCarriedForward = 0,
    checklist = [],
    handoverNotes = "",
    pendingIssues = "",
    requireIncomingAcceptance = true,
    closeActiveTerminalSession = false,
    openNextSessionForIncoming = false,
  }
) {
  if (!shopId) throw new Error("Shop authentication missing.");
  if (!outgoingStaffId || !outgoingStaffName) {
    throw new Error("Outgoing staff details are required.");
  }
  if (!incomingStaffId || !incomingStaffName) {
    throw new Error("Please select an incoming cashier / recipient for handover.");
  }

  const reconciliation = calculateHandoverReconciliation({
    expectedCash,
    actualCashCounted,
    cashCarriedForward,
  });

  const nowMs = Date.now();
  const handoverRef = doc(collection(db, "users", shopId, "shift_handovers"));
  const initialStatus = requireIncomingAcceptance
    ? HANDOVER_STATUSES.PENDING_ACCEPTANCE
    : HANDOVER_STATUSES.COMPLETED;

  const cleanChecklist = (checklist || []).map((item) => ({
    id: String(item.id || ""),
    label: String(item.label || ""),
    checked: Boolean(item.checked),
  }));

  const handoverDoc = {
    id: handoverRef.id,
    shopId,
    counterId: counter?.id || "",
    counterName: counter?.name || terminal?.name || "Main Counter",
    counterCode: counter?.code || terminal?.code || "MAIN",
    floorName: counter?.floorName || terminal?.floorName || "Main Floor",
    terminalId: terminal?.id || counter?.terminalId || "",
    terminalName: terminal?.name || counter?.terminalName || "",
    terminalCode: terminal?.code || counter?.terminalCode || "",
    sessionId: session?.id || "",
    shiftLabel: String(shiftLabel || "Shift"),
    shiftStartedAtMs: shiftStartedAtMs || nowMs,
    handedOverAtMs: nowMs,
    handedOverAt: serverTimestamp(),
    outgoingStaffId: String(outgoingStaffId),
    outgoingStaffName: String(outgoingStaffName),
    incomingStaffId: String(incomingStaffId),
    incomingStaffName: String(incomingStaffName),
    status: initialStatus,
    openingCash: round2(openingCash),
    cashSales: round2(cashSales),
    upiSales: round2(upiSales),
    cardSales: round2(cardSales),
    creditSales: round2(creditSales),
    totalSales: round2(totalSales),
    totalRefunds: round2(totalRefunds),
    totalCashRefunds: round2(totalCashRefunds),
    billsCount: Number(billsCount || 0),
    cashInTotal: round2(cashInTotal),
    cashDropTotal: round2(cashDropTotal),
    pettyCashTotal: round2(pettyCashTotal),
    denominations: denominations || {},
    coinsMisc: round2(coinsMisc),
    ...reconciliation,
    checklist: cleanChecklist,
    handoverNotes: String(handoverNotes || "").trim(),
    pendingIssues: String(pendingIssues || "").trim(),
    verificationNotes: requireIncomingAcceptance ? "" : "Verified & completed directly",
    acceptedAtMs: requireIncomingAcceptance ? null : nowMs,
    acceptedById: requireIncomingAcceptance ? null : String(incomingStaffId),
    acceptedByName: requireIncomingAcceptance ? null : String(incomingStaffName),
    disputedAtMs: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  // Close active terminal session if requested and open
  if (closeActiveTerminalSession && terminal?.id && session?.id && session?.status === "open") {
    await closeTerminalSession(db, {
      shopId,
      terminalId: terminal.id,
      sessionId: session.id,
      actualClosingCash: reconciliation.actualCashCounted,
      closingStaffId: outgoingStaffId,
      closingStaffName: outgoingStaffName,
      closingNotes: `Shift handover (${shiftLabel}) to ${incomingStaffName}${
        handoverNotes ? ` — ${handoverNotes}` : ""
      }`,
    });

    // If immediately completed and requested, open next session for incoming staff with carried forward cash
    if (
      !requireIncomingAcceptance &&
      openNextSessionForIncoming &&
      incomingStaffId !== "SAFE_EOD"
    ) {
      await openTerminalSession(db, {
        shopId,
        terminalId: terminal.id,
        staffId: incomingStaffId,
        staffName: incomingStaffName,
        openingCash: reconciliation.cashCarriedForward,
        isOwner: incomingStaffId === "OWNER",
      });
    }
  }

  const batch = writeBatch(db);
  batch.set(handoverRef, handoverDoc);

  if (counter?.id) {
    const isImmediateTakeover =
      !requireIncomingAcceptance && incomingStaffId !== "SAFE_EOD";
    batch.update(doc(db, "users", shopId, "counters", counter.id), {
      currentHandoverId: handoverRef.id,
      lastHandoverAtMs: nowMs,
      lastActionStaffId: String(outgoingStaffId),
      shiftStatus: isImmediateTakeover
        ? COUNTER_SHIFT_STATUSES.OPEN
        : COUNTER_SHIFT_STATUSES.CLOSED,
      activeStaffId: isImmediateTakeover ? String(incomingStaffId) : null,
      activeStaffName: isImmediateTakeover ? String(incomingStaffName) : null,
      openingFloat: isImmediateTakeover ? reconciliation.cashCarriedForward : 0,
      currentCashInDrawer: reconciliation.cashCarriedForward,
      openedAtMs: isImmediateTakeover ? nowMs : null,
      updatedAt: serverTimestamp(),
    });
  }

  // Notify owner when variance exists or handover is awaiting acceptance
  if (
    Math.abs(reconciliation.variance) >= 1 ||
    requireIncomingAcceptance
  ) {
    const notifRef = doc(collection(db, "users", shopId, "owner_notifications"));
    batch.set(notifRef, {
      id: notifRef.id,
      shopId,
      type: "shift_handover",
      title:
        reconciliation.varianceStatus === "shortage"
          ? `Cash Shortage in Shift Handover (${handoverDoc.counterName})`
          : `Shift Handover Submitted (${handoverDoc.counterName})`,
      message: `${outgoingStaffName} → ${incomingStaffName} | Counted: ₹${reconciliation.actualCashCounted.toFixed(
        2
      )} | Variance: ${reconciliation.variance >= 0 ? "+" : ""}₹${reconciliation.variance.toFixed(2)}`,
      isRead: false,
      createdAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return handoverDoc;
}

export async function respondToShiftHandover(
  db,
  {
    shopId,
    handover,
    action, // "accept" | "dispute"
    responderId,
    responderName,
    verificationNotes = "",
    openNextTerminalSession = false,
    openNextCounterShift = true,
  }
) {
  if (!shopId || !handover?.id) throw new Error("Shift handover record not found.");
  if (handover.status !== HANDOVER_STATUSES.PENDING_ACCEPTANCE) {
    throw new Error("This shift handover has already been processed.");
  }

  const nowMs = Date.now();
  const isAccept = action === "accept";
  const handoverRef = doc(db, "users", shopId, "shift_handovers", handover.id);

  if (isAccept && openNextTerminalSession && handover.terminalId && responderId !== "SAFE_EOD") {
    const termSnap = await getDoc(doc(db, "users", shopId, "terminals", handover.terminalId));
    if (termSnap.exists() && termSnap.data().sessionStatus !== SESSION_STATUSES.OPEN) {
      await openTerminalSession(db, {
        shopId,
        terminalId: handover.terminalId,
        staffId: responderId || handover.incomingStaffId,
        staffName: responderName || handover.incomingStaffName,
        openingCash: Number(handover.cashCarriedForward || 0),
        isOwner: (responderId || handover.incomingStaffId) === "OWNER",
      });
    }
  }

  const batch = writeBatch(db);
  batch.update(handoverRef, {
    status: isAccept ? HANDOVER_STATUSES.COMPLETED : HANDOVER_STATUSES.DISPUTED,
    verificationNotes: String(verificationNotes || "").trim(),
    ...(isAccept
      ? {
          acceptedAtMs: nowMs,
          acceptedById: String(responderId || handover.incomingStaffId),
          acceptedByName: String(responderName || handover.incomingStaffName),
        }
      : {
          disputedAtMs: nowMs,
          disputedById: String(responderId || handover.incomingStaffId),
          disputedByName: String(responderName || handover.incomingStaffName),
        }),
    updatedAt: serverTimestamp(),
  });

  if (isAccept && openNextCounterShift && handover.counterId && responderId !== "SAFE_EOD") {
    batch.update(doc(db, "users", shopId, "counters", handover.counterId), {
      shiftStatus: COUNTER_SHIFT_STATUSES.OPEN,
      currentShiftId: `SHIFT-${nowMs}`,
      activeStaffId: String(responderId || handover.incomingStaffId),
      activeStaffName: String(responderName || handover.incomingStaffName),
      lastActionStaffId: String(responderId || handover.incomingStaffId),
      openingFloat: round2(handover.cashCarriedForward || 0),
      currentCashInDrawer: round2(handover.cashCarriedForward || 0),
      openedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  }

  await batch.commit();
  return {
    status: isAccept ? HANDOVER_STATUSES.COMPLETED : HANDOVER_STATUSES.DISPUTED,
    processedAtMs: nowMs,
  };
}
