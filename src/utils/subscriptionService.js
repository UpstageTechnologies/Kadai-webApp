/**
 * Kadai Web App / Upstage POS Centralized Subscription Service
 * 
 * Central source of truth for:
 * - Subscription Plans (BASIC, PARTNER, PREMIUM, PRO)
 * - Durations & Date Calculations
 * - Expiry Detection
 * - Feature Locks & Limits (Inventory, Purchases, Journal Reports, Shop UID)
 * - Safe Upgrades & Renewals
 */

export const PLAN_NAMES = {
  BASIC: "Basic",
  PARTNER: "Partner Basic",
  PARTNER_BASIC: "Partner Basic",
  PARTNER_PREMIUM: "Partner Premium",
  PARTNER_PRO: "Partner Pro",
  PREMIUM: "Premium",
  PRO: "Pro",
};

export const BILLING_CYCLES = {
  MONTHLY: "monthly",
  YEARLY: "yearly",
};

export const PLAN_CONFIG = {
  [PLAN_NAMES.BASIC]: {
    name: "Basic",
    color: "#6366f1",
    prices: {
      yearly: 0,
    },
    days: {
      yearly: 365,
    },
    limits: {
      inventoryLimit: 10,
      purchaseLimit: 10,
      reportLimitMonths: 1,
    },
    scanLocks: {
      sales: false,
      purchase: false,
      product: false,
      salesLimit: 10,
    },
    features: [
      "Sales Scanner Unlocks Up To 10 Sales",
      "Manual Sales After 10 Sales",
      "Max 10 Purchases Only",
      "Inventory Limit: Max 10 Items",
      "Journal Reports: Last 1 Month Only",
    ],
  },
  [PLAN_NAMES.PARTNER_BASIC]: {
    name: "Partner Basic",
    color: "#0ea5e9",
    prices: {
      monthly: 299,
    },
    days: {
      monthly: 30,
    },
    limits: {
      inventoryLimit: 50,
      purchaseLimit: 50,
      reportLimitMonths: 1,
    },
    scanLocks: {
      sales: true,
      purchase: false,
      product: false,
      salesLimit: null,
    },
    features: [
      "Unlimited Manual Sales",
      "Purchase Scan: Max 50 Products",
      "Inventory Limit: Max 50 Items",
      "Journal Reports: Last 1 Month Only",
    ],
  },
  [PLAN_NAMES.PARTNER_PREMIUM]: {
    name: "Partner Premium",
    color: "#10b981",
    prices: {
      monthly: 499,
    },
    days: {
      monthly: 30,
    },
    limits: {
      inventoryLimit: 100,
      purchaseLimit: 100,
      reportLimitMonths: 6,
    },
    scanLocks: {
      sales: false,
      purchase: false,
      product: false,
      salesLimit: null,
    },
    features: [
      "Unlimited Manual Sales & Sales Scanner",
      "Purchase Scan: Max 100 Products",
      "Inventory Limit: Max 100 Items",
      "Journal Reports: Last 6 Months + PDF Export",
      "Hold Bill & Custom Receipt Print",
      "Direct WhatsApp Invoicing",
    ],
  },
  [PLAN_NAMES.PARTNER_PRO]: {
    name: "Partner Pro",
    color: "#f59e0b",
    prices: {
      monthly: 1999,
    },
    days: {
      monthly: 30,
    },
    limits: {
      inventoryLimit: 200,
      purchaseLimit: 200,
      reportLimitMonths: -1, // Unlimited
    },
    scanLocks: {
      sales: false,
      purchase: false,
      product: false,
      salesLimit: null,
    },
    features: [
      "Unlimited Manual Sales",
      "Purchase Scan: Max 200 Products",
      "Inventory Limit: Max 200 Items",
      "Journal Reports: Unlimited History + GST / Profit & Loss Reports",
      "Custom Store Branding on Receipts & Invoices",
      "24/7 Priority Partner Support",
    ],
  },
  [PLAN_NAMES.PREMIUM]: {
    name: "Premium",
    color: "#10b981",
    prices: {
      monthly: 499,
      yearly: 4999,
    },
    days: {
      monthly: 30,
      yearly: 365,
    },
    limits: {
      inventoryLimit: 100,
      purchaseLimit: 100,
      reportLimitMonths: 3,
    },
    scanLocks: {
      sales: false,
      purchase: false,
      product: false,
      salesLimit: null,
    },
    features: [
      "Unlimited Barcode Scans",
      "Max 100 Purchases Only",
      "Inventory Limit: Max 100 Items",
      "Journal Reports: Last 3 Months",
    ],
  },
  [PLAN_NAMES.PRO]: {
    name: "Pro",
    color: "#f59e0b",
    prices: {
      monthly: 1999,
      yearly: 19999,
    },
    days: {
      monthly: 30,
      yearly: 365,
    },
    limits: {
      inventoryLimit: 200,
      purchaseLimit: 200,
      reportLimitMonths: -1, // Unlimited
    },
    scanLocks: {
      sales: false,
      purchase: false,
      product: false,
      salesLimit: null,
    },
    features: [
      "Unlimited Barcode Scans",
      "Max 200 Purchases Only",
      "Inventory Limit: Max 200 Items",
      "Unlimited Journal Reports (All Time)",
    ],
  },
};

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Normalizes plan name string to standard casing.
 */
export const normalizePlanName = (rawPlan) => {
  if (!rawPlan || typeof rawPlan !== "string") return PLAN_NAMES.BASIC;
  const lower = rawPlan.trim().toLowerCase();
  if (lower.includes("partner")) {
    if (lower.includes("pro")) return PLAN_NAMES.PARTNER_PRO;
    if (lower.includes("premium")) return PLAN_NAMES.PARTNER_PREMIUM;
    return PLAN_NAMES.PARTNER_BASIC;
  }
  if (lower.includes("premium")) return PLAN_NAMES.PREMIUM;
  if (lower.includes("pro")) return PLAN_NAMES.PRO;
  return PLAN_NAMES.BASIC;
};

export const isPartnerPlan = (planName) => {
  const norm = normalizePlanName(planName);
  return (
    norm === PLAN_NAMES.PARTNER_BASIC ||
    norm === PLAN_NAMES.PARTNER_PREMIUM ||
    norm === PLAN_NAMES.PARTNER_PRO
  );
};

/**
 * Calculates remaining days from now until expiry timestamp.
 * Avoids off-by-one errors by ceiling millisecond differences to full days.
 * Returns 0 if expired or invalid.
 */
export const calculateRemainingDays = (expiryTimestamp, currentTimestamp = Date.now()) => {
  if (!expiryTimestamp || typeof expiryTimestamp !== "number" || isNaN(expiryTimestamp)) {
    return 0;
  }
  const diffMs = expiryTimestamp - currentTimestamp;
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / ONE_DAY_MS);
};

/**
 * Checks whether subscription is expired.
 */
export const isSubscriptionExpired = (expiryTimestamp, currentTimestamp = Date.now()) => {
  if (!expiryTimestamp || typeof expiryTimestamp !== "number" || isNaN(expiryTimestamp)) {
    return true; // No valid expiry means expired / unactivated
  }
  return currentTimestamp >= expiryTimestamp;
};

/**
 * Calculates new expiry timestamp for a plan renewal or upgrade.
 * If current subscription is active and has remaining time, the new duration
 * is added on top of the existing expiry (preserving paid days).
 * If already expired, starts from currentTimestamp.
 */
export const calculateNewExpiry = (planDays, currentExpiry = null, currentTimestamp = Date.now()) => {
  const durationMs = (Number(planDays) || 30) * ONE_DAY_MS;
  const isCurrentlyActive = currentExpiry && typeof currentExpiry === "number" && currentExpiry > currentTimestamp;
  const baseTimestamp = isCurrentlyActive ? currentExpiry : currentTimestamp;
  return baseTimestamp + durationMs;
};

/**
 * Formats an expiry timestamp to Indian English locale format (e.g. "10 Nov 2026").
 */
export const formatExpiryDate = (expiryTimestamp) => {
  if (!expiryTimestamp || typeof expiryTimestamp !== "number" || isNaN(expiryTimestamp)) {
    return "N/A";
  }
  try {
    const date = new Date(expiryTimestamp);
    return date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "N/A";
  }
};

/**
 * Returns limits for a plan.
 */
export const getPlanLimits = (planName) => {
  const norm = normalizePlanName(planName);
  return PLAN_CONFIG[norm]?.limits || PLAN_CONFIG[PLAN_NAMES.BASIC].limits;
};

/**
 * Returns scanner lock configuration for a plan.
 */
export const getScanLocks = (planName) => {
  const norm = normalizePlanName(planName);
  return PLAN_CONFIG[norm]?.scanLocks || PLAN_CONFIG[PLAN_NAMES.BASIC].scanLocks;
};

export const isSalesScannerLocked = (planName, totalSales = 0) => {
  const locks = getScanLocks(planName);
  if (locks.sales) return true;
  if (locks.salesLimit != null) {
    return Number(totalSales || 0) >= Number(locks.salesLimit);
  }
  return false;
};

export const isPurchaseScannerLocked = (planName) => {
  return Boolean(getScanLocks(planName).purchase);
};

export const isProductScannerLocked = (planName) => {
  return Boolean(getScanLocks(planName).product);
};

/**
 * Feature Lock: Can user add an inventory item?
 * When subscription is expired, adding new items is locked.
 * Basic: up to 10 items.
 * Partner: up to 50 items.
 * Premium: up to 100 items.
 * Pro: up to 200 items.
 */
export const canAddInventoryItem = (currentCount, planName, isExpired = false) => {
  if (isExpired) return false;
  const limits = getPlanLimits(planName);
  if (limits.inventoryLimit === -1) return true;
  return Number(currentCount || 0) < limits.inventoryLimit;
};

/**
 * Feature Lock: Can user access a journal entry / report from a given date?
 * Pro & Partner Pro: Unlimited history.
 * Other plans: Based on plan's reportLimitMonths (1 / 3 / 6 months).
 * Expired: Locked.
 */
export const canAccessReportForDate = (dateOrTimestamp, planName, isExpired = false, currentTimestamp = Date.now()) => {
  if (isExpired) return false;
  const limits = getPlanLimits(planName);
  if (limits.reportLimitMonths === -1) return true;

  const allowedDays = Math.max(1, Number(limits.reportLimitMonths) || 1) * 30;
  const cutoffTime = currentTimestamp - (allowedDays * ONE_DAY_MS);
  const targetTime = dateOrTimestamp instanceof Date
    ? dateOrTimestamp.getTime()
    : typeof dateOrTimestamp === "number"
    ? dateOrTimestamp
    : new Date(dateOrTimestamp).getTime();

  if (isNaN(targetTime)) return true;
  return targetTime >= cutoffTime;
};

/**
 * Feature Lock: Shop UID Access.
 * Accessible when subscription is active and not expired.
 */
export const canAccessShopUID = (subscriptionActive, isExpired = false) => {
  return Boolean(subscriptionActive) && !isExpired;
};

/**
 * Returns an authoritative timestamp that guards against device clock rollback attacks.
 * If a user changes their device clock to a past date earlier than their last recorded
 * activity, transaction, or update in Firestore, the function uses the maximum known
 * server-persisted timestamp instead.
 */
export const getAuthoritativeTimestamp = (userData = {}, currentTimestamp = Date.now()) => {
  const lastRecordedTime = Math.max(
    Number(userData?.lastPaymentDate) || 0,
    Number(userData?.lastUpdated) || 0,
    Number(userData?.updatedAt) || 0
  );
  return Math.max(currentTimestamp, lastRecordedTime);
};

/**
 * Resolves effective subscription for a specific terminal.
 * Uses terminal-level plan override if configured, otherwise inherits the shop owner's active plan.
 */
export const resolveTerminalSubscription = (
  userData = {},
  terminalData = null,
  currentTimestamp = Date.now()
) => {
  const shopSub = resolveUserSubscription(userData, currentTimestamp);
  if (
    terminalData &&
    (terminalData.subscriptionPlan || terminalData.userPlan || terminalData.plan)
  ) {
    return resolveUserSubscription(
      {
        ...userData,
        userPlan: terminalData.userPlan || terminalData.subscriptionPlan || terminalData.plan,
        subscriptionExpiry: terminalData.subscriptionExpiry ?? userData?.subscriptionExpiry,
        subscriptionActive: terminalData.subscriptionActive ?? userData?.subscriptionActive,
      },
      currentTimestamp
    );
  }
  return shopSub;
};

/**
 * Counts how many products belong to a specific terminal for enforcing per-terminal plan limits.
 * When shop has multiple terminals, each terminal independently gets the full plan item limit
 * (e.g., Basic plan = 10 items in Terminal 1 AND 10 items in Terminal 2).
 */
export const countProductsForTerminalLimit = (
  products = [],
  {
    terminalId = null,
    shopInventoryMode = "shared",
    primaryTerminalId = null,
    assignments = null,
  } = {}
) => {
  const list = Array.isArray(products) ? products : [];
  if (!terminalId || terminalId === "all") {
    return list.length;
  }

  const countedIds = new Set();

  if (Array.isArray(assignments)) {
    assignments.forEach((a) => {
      if (a && (!a.terminalId || a.terminalId === terminalId) && (a.productId || a.id)) {
        countedIds.add(String(a.productId || a.id));
      }
    });
  }

  const isPrimary = Boolean(primaryTerminalId) && terminalId === primaryTerminalId;

  list.forEach((p) => {
    const pId = String(p?.id || "");
    if (!pId || countedIds.has(pId)) return;

    if (p.terminalId === terminalId) {
      countedIds.add(pId);
      return;
    }

    // Legacy unassigned products only count against primary terminal in terminal_wise mode,
    // or all items matching floor/shared mode
    const isUnassigned = !p.terminalId || p.terminalId === "all";
    if (isUnassigned && !p.isTerminalExclusive && p.productSource !== "independent") {
      if (shopInventoryMode === "terminal_wise") {
        if (isPrimary) countedIds.add(pId);
      } else if (shopInventoryMode === "shared") {
        countedIds.add(pId);
      }
    }
  });

  return countedIds.size;
};

/**
 * Full Subscription Status Resolver for a User.
 * Accepts user document data from Firestore or local session.
 */
export const resolveUserSubscription = (userData = {}, currentTimestamp = Date.now()) => {
  const authoritativeTime = getAuthoritativeTimestamp(userData, currentTimestamp);
  const rawPlan = userData?.userPlan || userData?.subscriptionPlan || userData?.plan || PLAN_NAMES.BASIC;
  const plan = normalizePlanName(rawPlan);
  const expiryTimestamp = userData?.subscriptionExpiry ? Number(userData.subscriptionExpiry) : null;
  const cycle = userData?.subscriptionCycle || (expiryTimestamp && (expiryTimestamp - authoritativeTime > 45 * ONE_DAY_MS) ? BILLING_CYCLES.YEARLY : BILLING_CYCLES.MONTHLY);

  const isExpired = isSubscriptionExpired(expiryTimestamp, authoritativeTime);
  const remainingDays = calculateRemainingDays(expiryTimestamp, authoritativeTime);
  const limits = getPlanLimits(plan);
  const isActive = Boolean(userData?.subscriptionActive !== false) && !isExpired;

  return {
    plan,
    cycle,
    status: isExpired ? "expired" : "active",
    isActive,
    isExpired,
    expiryTimestamp,
    formattedExpiry: formatExpiryDate(expiryTimestamp),
    remainingDays,
    limits,
    customShopUid: userData?.customShopUid || null,
  };
};
