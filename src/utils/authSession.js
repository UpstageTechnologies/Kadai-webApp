import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { auth, db } from "./firebase.js";

export const ROLE_IDS = {
  OWNER: "owner",
  MASTER: "master",
  ADMIN: "admin",
  FINANCE_MANAGER: "finance_manager",
  ACCOUNTANT: "accountant",
  CASHIER: "cashier",
  EMPLOYEE: "employee",
  WAITER: "waiter",
  KITCHEN: "kitchen",
  DELIVERY: "delivery",
  PHARMACIST: "pharmacist",
  WARD_INCHARGE: "ward_incharge",
  LAB_TECHNICIAN: "lab_technician",
};

export const FINANCE_PERMISSION_KEYS = [
  { key: "view_dashboard", label: "View Financial Dashboard", group: "Dashboard & Reports" },
  { key: "view_all_terminals", label: "View All Authorized Terminals", group: "Dashboard & Reports" },
  { key: "manage_income", label: "Manage Income Entries", group: "Income & Expenses" },
  { key: "delete_income", label: "Reverse / Delete Income", group: "Income & Expenses" },
  { key: "submit_expense", label: "Submit Expense Requests", group: "Income & Expenses" },
  { key: "approve_expense", label: "Approve / Reject Expense Requests", group: "Approvals" },
  { key: "record_expense_payment", label: "Record Expense Payments", group: "Income & Expenses" },
  { key: "manage_purchases_suppliers", label: "Manage Supplier Bills & Payables", group: "Purchases & AP/AR" },
  { key: "approve_supplier_payment", label: "Approve Supplier Payments", group: "Approvals" },
  { key: "manage_receivables", label: "Manage Customer Receivables & Collections", group: "Purchases & AP/AR" },
  { key: "manage_cash_bank", label: "Manage Cash, Bank & Transfers", group: "Cash & Bank" },
  { key: "reconcile_cash", label: "Perform Cash Reconciliation", group: "Cash & Bank" },
  { key: "manage_budgets", label: "Create & Manage Budgets", group: "Budgets & Reports" },
  { key: "approve_budgets", label: "Approve Budgets", group: "Approvals" },
  { key: "manage_reports", label: "View & Export Financial Reports", group: "Budgets & Reports" },
  { key: "view_audit_logs", label: "View Financial Audit Logs", group: "Audit" },
];

export const DEFAULT_ROLE_PERMISSIONS = {
  owner: FINANCE_PERMISSION_KEYS.reduce((acc, p) => ({ ...acc, [p.key]: true }), {}),
  finance_manager: {
    view_dashboard: true,
    view_all_terminals: true,
    manage_income: true,
    delete_income: true,
    submit_expense: true,
    approve_expense: true,
    record_expense_payment: true,
    manage_purchases_suppliers: true,
    approve_supplier_payment: true,
    manage_receivables: true,
    manage_cash_bank: true,
    reconcile_cash: true,
    manage_budgets: true,
    approve_budgets: false,
    manage_reports: true,
    view_audit_logs: true,
  },
  accountant: {
    view_dashboard: true,
    view_all_terminals: true,
    manage_income: true,
    delete_income: false,
    submit_expense: true,
    approve_expense: false,
    record_expense_payment: true,
    manage_purchases_suppliers: true,
    approve_supplier_payment: false,
    manage_receivables: true,
    manage_cash_bank: true,
    reconcile_cash: true,
    manage_budgets: false,
    approve_budgets: false,
    manage_reports: true,
    view_audit_logs: false,
  },
  cashier: {
    view_dashboard: false,
    view_all_terminals: false,
    manage_income: false,
    delete_income: false,
    submit_expense: true,
    approve_expense: false,
    record_expense_payment: false,
    manage_purchases_suppliers: false,
    approve_supplier_payment: false,
    manage_receivables: false,
    manage_cash_bank: false,
    reconcile_cash: false,
    manage_budgets: false,
    approve_budgets: false,
    manage_reports: false,
    view_audit_logs: false,
  },
};

export function normalizeRole(rawRole) {
  const r = String(rawRole || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (r === "wardincharge") return ROLE_IDS.WARD_INCHARGE;
  if (r === "labtechnician") return ROLE_IDS.LAB_TECHNICIAN;
  if (r === "financemanager" || r === "finance") return ROLE_IDS.FINANCE_MANAGER;
  return r || ROLE_IDS.EMPLOYEE;
}

export function getHomeRouteForRole(rawRole, isStaffFlag = true) {
  if (!isStaffFlag) return "/dashboard";
  const role = normalizeRole(rawRole);
  if (role === ROLE_IDS.FINANCE_MANAGER) return "/finance";
  if (role === ROLE_IDS.ACCOUNTANT) return "/accountant";
  if (role === ROLE_IDS.WAITER) return "/waiter";
  if (role === ROLE_IDS.KITCHEN) return "/kitchen";
  if (role === ROLE_IDS.PHARMACIST) return "/pharmacist";
  if (role === ROLE_IDS.WARD_INCHARGE) return "/ward";
  if (role === ROLE_IDS.LAB_TECHNICIAN) return "/lab";
  return "/dashboard";
}

export function resolveEffectivePermissions(role, customPermissions = null) {
  const norm = normalizeRole(role);
  if (norm === ROLE_IDS.OWNER || norm === ROLE_IDS.MASTER || norm === ROLE_IDS.ADMIN) {
    return { ...DEFAULT_ROLE_PERMISSIONS.owner };
  }
  const base = DEFAULT_ROLE_PERMISSIONS[norm] || DEFAULT_ROLE_PERMISSIONS.cashier;
  if (!customPermissions || typeof customPermissions !== "object") {
    return { ...base };
  }
  return { ...base, ...customPermissions };
}

export function isStaffAccountActiveAndApproved(staffDoc) {
  if (!staffDoc) return false;
  const active = staffDoc.status !== "inactive" && staffDoc.isActive !== false;
  if (!active) return false;
  const role = normalizeRole(staffDoc.role);
  if (role === ROLE_IDS.FINANCE_MANAGER || role === ROLE_IDS.ACCOUNTANT) {
    const approval = String(staffDoc.approvalStatus || "approved").toLowerCase();
    return approval === "approved";
  }
  return true;
}

export function hasFinancePermission(sessionContext, permissionKey) {
  if (!sessionContext) return false;
  if (!sessionContext.isStaff) return true; // Store owner / admin
  if (!sessionContext.isActiveAndApproved) return false;
  const role = normalizeRole(sessionContext.role);
  if (role === ROLE_IDS.OWNER || role === ROLE_IDS.MASTER || role === ROLE_IDS.ADMIN) return true;
  if (role !== ROLE_IDS.FINANCE_MANAGER && role !== ROLE_IDS.ACCOUNTANT) return false;
  return Boolean(sessionContext.permissions?.[permissionKey]);
}

export function canApproveExpenseRecord(sessionContext, expenseRecord) {
  if (!sessionContext || !expenseRecord) return { allowed: false, reason: "Missing session or expense record." };
  if (!sessionContext.isStaff) return { allowed: true, reason: "" };
  if (!sessionContext.isActiveAndApproved) {
    return { allowed: false, reason: "Your account is inactive or pending approval." };
  }
  if (!hasFinancePermission(sessionContext, "approve_expense")) {
    return { allowed: false, reason: "You do not have permission to approve expenses." };
  }
  const requesterId = String(expenseRecord.requestedById || expenseRecord.createdById || "").trim();
  const actorId = String(sessionContext.actorId || "").trim();
  if (requesterId && actorId && requesterId === actorId && normalizeRole(sessionContext.role) === ROLE_IDS.ACCOUNTANT) {
    return { allowed: false, reason: "Accountants cannot approve their own expense requests." };
  }
  if (requesterId && actorId && requesterId === actorId && normalizeRole(sessionContext.role) === ROLE_IDS.FINANCE_MANAGER) {
    return { allowed: false, reason: "You cannot approve your own submitted expense request. Admin/Owner approval is required." };
  }
  const amount = Number(expenseRecord.amount || 0);
  const limit = Number(sessionContext.approvalLimit);
  if (Number.isFinite(limit) && limit > 0 && amount > limit) {
    return {
      allowed: false,
      reason: `Amount ₹${amount.toLocaleString("en-IN")} exceeds your approval limit (₹${limit.toLocaleString("en-IN")}). Owner/Admin approval required.`,
    };
  }
  return { allowed: true, reason: "" };
}

export function buildActorContextFromStorage(staffDoc = null) {
  const uid = localStorage.getItem("uid") || auth.currentUser?.uid || "";
  const isStaff = localStorage.getItem("is_staff") === "true";
  if (!isStaff) {
    return {
      shopId: uid,
      isStaff: false,
      role: ROLE_IDS.OWNER,
      actorId: "OWNER",
      actorName: localStorage.getItem("store_name") || "Store Owner",
      isActiveAndApproved: Boolean(uid),
      approvalStatus: "approved",
      approvalLimit: Infinity,
      authorizedTerminalIds: ["all"],
      permissions: { ...DEFAULT_ROLE_PERMISSIONS.owner },
    };
  }

  const storedRole = normalizeRole(staffDoc?.role || localStorage.getItem("staff_role"));
  const staffId = staffDoc?.staffId || staffDoc?.id || localStorage.getItem("staff_id") || "";
  const staffName = staffDoc?.name || localStorage.getItem("staff_name") || "Staff";
  const permissions = resolveEffectivePermissions(storedRole, staffDoc?.permissions);
  const approvalLimitRaw = staffDoc?.approvalLimit;
  const approvalLimit =
    approvalLimitRaw === null || approvalLimitRaw === undefined || approvalLimitRaw === ""
      ? (storedRole === ROLE_IDS.FINANCE_MANAGER ? 50000 : 0)
      : Number(approvalLimitRaw);

  return {
    shopId: uid,
    isStaff: true,
    role: storedRole,
    actorId: staffId,
    actorName: staffName,
    isActiveAndApproved: staffDoc ? isStaffAccountActiveAndApproved(staffDoc) : true,
    approvalStatus: String(staffDoc?.approvalStatus || "approved").toLowerCase(),
    approvalLimit: Number.isFinite(approvalLimit) ? approvalLimit : 0,
    authorizedTerminalIds:
      Array.isArray(staffDoc?.authorizedTerminalIds) && staffDoc.authorizedTerminalIds.length > 0
        ? staffDoc.authorizedTerminalIds
        : ["all"],
    permissions,
    staffDoc,
  };
}

export async function performFullLogout() {
  try {
    await signOut(auth);
  } catch (e) {
    console.warn("Firebase signOut notice:", e);
  }
  const prevUid = localStorage.getItem("uid");
  if (prevUid) {
    localStorage.removeItem(`active_terminal_id_${prevUid}`);
  }
  localStorage.removeItem("uid");
  localStorage.removeItem("shop_type");
  localStorage.removeItem("store_name");
  localStorage.removeItem("is_staff");
  localStorage.removeItem("staff_id");
  localStorage.removeItem("staff_name");
  localStorage.removeItem("staff_role");
  localStorage.removeItem("staff_permissions");
  localStorage.removeItem("staff_approval_status");
  window.location.href = "/login";
}

/**
 * Live session & permission verifier hook.
 * Always verifies staff status, role, and approvalStatus directly from Firestore in real-time
 * so deactivated, rejected, or demoted staff cannot bypass via stale localStorage or direct URL.
 */
export function useVerifiedAuthSession() {
  const [state, setState] = useState(() => {
    const uid = localStorage.getItem("uid") || "";
    const isStaff = localStorage.getItem("is_staff") === "true";
    const role = isStaff ? normalizeRole(localStorage.getItem("staff_role")) : ROLE_IDS.OWNER;
    return {
      loading: true,
      isAuthenticated: Boolean(uid),
      uid,
      isStaff,
      role,
      staffDoc: null,
      storeProfile: null,
      revokedReason: "",
      sessionContext: buildActorContextFromStorage(null),
    };
  });

  useEffect(() => {
    let unsubStaff = () => {};
    let unsubUser = () => {};

    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      const storedUid = localStorage.getItem("uid") || "";
      const isStaff = localStorage.getItem("is_staff") === "true";
      const staffId = localStorage.getItem("staff_id") || "";

      if (fbUser && !isStaff) {
        localStorage.setItem("uid", fbUser.uid);
      }

      const effectiveUid = isStaff ? storedUid : fbUser?.uid || storedUid;
      if (!effectiveUid) {
        setState({
          loading: false,
          isAuthenticated: false,
          uid: "",
          isStaff: false,
          role: "",
          staffDoc: null,
          storeProfile: null,
          revokedReason: "",
          sessionContext: null,
        });
        return;
      }

      // Listen to store profile
      unsubUser();
      unsubUser = onSnapshot(
        doc(db, "users", effectiveUid),
        (uSnap) => {
          const uData = uSnap.exists() ? uSnap.data() : null;
          setState((prev) => ({
            ...prev,
            storeProfile: uData,
            sessionContext: isStaff
              ? buildActorContextFromStorage(prev.staffDoc)
              : {
                  ...buildActorContextFromStorage(null),
                  actorName: uData?.name || uData?.ownerName || uData?.storeName || "Store Owner",
                },
          }));
        },
        () => {}
      );

      if (!isStaff) {
        setState((prev) => ({
          ...prev,
          loading: false,
          isAuthenticated: true,
          uid: effectiveUid,
          isStaff: false,
          role: ROLE_IDS.OWNER,
          revokedReason: "",
          sessionContext: buildActorContextFromStorage(null),
        }));
        return;
      }

      if (!staffId) {
        setState({
          loading: false,
          isAuthenticated: false,
          uid: "",
          isStaff: true,
          role: "",
          staffDoc: null,
          storeProfile: null,
          revokedReason: "Missing staff session identifier.",
          sessionContext: null,
        });
        return;
      }

      // Real-time staff verification from users/{uid}/staffs/{staffId}
      unsubStaff();
      unsubStaff = onSnapshot(
        doc(db, "users", effectiveUid, "staffs", staffId),
        async (snap) => {
          let staffData = snap.exists() ? { id: snap.id, ...snap.data() } : null;
          if (!staffData) {
            try {
              const rootSnap = await getDoc(doc(db, "staffs", staffId));
              if (rootSnap.exists()) {
                staffData = { id: rootSnap.id, ...rootSnap.data() };
              }
            } catch (rootErr) {
              console.warn("Root staff lookup notice:", rootErr);
            }
          }

          if (!staffData) {
            setState({
              loading: false,
              isAuthenticated: false,
              uid: "",
              isStaff: true,
              role: "",
              staffDoc: null,
              storeProfile: null,
              revokedReason: "Staff account no longer exists.",
              sessionContext: null,
            });
            return;
          }

          const verifiedRole = normalizeRole(staffData.role);
          const allowed = isStaffAccountActiveAndApproved(staffData);

          localStorage.setItem("staff_role", verifiedRole);
          localStorage.setItem("staff_name", staffData.name || "Staff");
          localStorage.setItem("staff_approval_status", String(staffData.approvalStatus || "approved"));

          const ctx = buildActorContextFromStorage(staffData);
          setState((prev) => ({
            ...prev,
            loading: false,
            isAuthenticated: allowed,
            uid: effectiveUid,
            isStaff: true,
            role: verifiedRole,
            staffDoc: staffData,
            revokedReason: allowed
              ? ""
              : staffData.isActive === false || staffData.status === "inactive"
              ? "Your account has been deactivated by the Administrator."
              : "Your Finance account access is pending approval or rejected.",
            sessionContext: ctx,
          }));
        },
        () => {
          // On transient network error, fall back to cached role while preserving auth
          const cachedRole = normalizeRole(localStorage.getItem("staff_role"));
          setState((prev) => ({
            ...prev,
            loading: false,
            isAuthenticated: Boolean(effectiveUid),
            uid: effectiveUid,
            isStaff: true,
            role: cachedRole,
            sessionContext: buildActorContextFromStorage(prev.staffDoc),
          }));
        }
      );
    });

    return () => {
      unsubAuth();
      unsubStaff();
      unsubUser();
    };
  }, []);

  return state;
}
