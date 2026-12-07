import { doc, runTransaction, serverTimestamp, setDoc } from "firebase/firestore";
import {
  SALARY_STATUS,
  getSalaryMonthKey,
} from "./financeDashboardService";
import {
  addMoney,
  generateReferenceCode,
  normalizePaymentBucket,
  round2,
  subMoney,
} from "./financeService";
import {
  DEFAULT_PAYROLL_RULES,
  calculateSalaryWithDeductions,
  normalizePayrollRules,
  summarizeStaffMonthlyAttendance,
} from "./attendanceUtils";

export function getSalaryDocId(staffId, salaryMonth) {
  const safeStaffId = String(staffId || "staff").replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeMonth = String(salaryMonth || getSalaryMonthKey()).replace(/[^0-9-]/g, "");
  return `${safeStaffId}_${safeMonth}`;
}

export function deriveSalaryStatus(monthlySalary, amountPaid) {
  const salary = round2(monthlySalary || 0);
  const paid = round2(amountPaid || 0);
  if (salary >= 0 && paid >= salary - 0.01 && (salary > 0 || paid > 0)) return SALARY_STATUS.PAID;
  if (paid > 0) return SALARY_STATUS.PARTIALLY_PAID;
  return SALARY_STATUS.PENDING;
}

export function getSalaryRecordTotals(record) {
  const baseSalary = round2(record?.baseSalary ?? record?.monthlySalary ?? 0);
  const deductionAmount = round2(record?.deductionAmount || 0);
  const monthlySalary = round2(record?.monthlySalary ?? Math.max(0, subMoney(baseSalary, deductionAmount)));
  const amountPaid = round2(
    record?.amountPaid ??
      (Array.isArray(record?.payments)
        ? record.payments.reduce((sum, payment) => addMoney(sum, payment.amount || 0), 0)
        : 0)
  );
  return {
    baseSalary,
    deductionAmount,
    monthlySalary,
    amountPaid,
    pendingAmount: round2(Math.max(0, subMoney(monthlySalary, amountPaid))),
    status: record?.status || deriveSalaryStatus(monthlySalary, amountPaid),
  };
}

export async function savePayrollRules(db, shopId, rules, actorContext) {
  const normalized = normalizePayrollRules(rules);
  await setDoc(
    doc(db, "users", shopId, "finance_settings", "payroll_rules"),
    {
      ...normalized,
      shopId,
      updatedById: actorContext?.actorId || "OWNER",
      updatedByName: actorContext?.actorName || "Store Owner",
      updatedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return normalized;
}

export async function saveStaffSalaryConfig(db, shopId, payload, actorContext) {
  const baseSalary = round2(payload.baseSalary ?? payload.monthlySalary);
  if (baseSalary <= 0) throw new Error("Base monthly salary must be greater than zero.");

  const deductionAmount = round2(Math.max(0, payload.deductionAmount || 0));
  const netSalary = round2(
    payload.netSalary !== undefined ? Math.max(0, payload.netSalary) : Math.max(0, baseSalary - deductionAmount)
  );

  const salaryMonth = String(payload.salaryMonth || getSalaryMonthKey());
  const salaryId = getSalaryDocId(payload.staffId, salaryMonth);
  const ref = doc(db, "users", shopId, "finance_staff_salaries", salaryId);
  const nowMs = Date.now();

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    const existing = snap.exists() ? snap.data() : {};
    const payments = Array.isArray(existing.payments) ? existing.payments : [];
    const amountPaid = payments.reduce((sum, payment) => addMoney(sum, payment.amount || 0), 0);
    if (netSalary < amountPaid) {
      throw new Error("Net payable salary cannot be lower than the amount already paid.");
    }

    transaction.set(
      ref,
      {
        shopId,
        staffId: String(payload.staffId || ""),
        staffName: String(payload.staffName || ""),
        role: String(payload.role || ""),
        salaryMonth,
        baseSalary,
        deductionAmount,
        deductionBreakdown: payload.deductionBreakdown || null,
        attendanceSummary: payload.attendanceSummary || null,
        monthlySalary: netSalary,
        amountPaid,
        status: deriveSalaryStatus(netSalary, amountPaid),
        terminalId: payload.terminalId || existing.terminalId || "legacy_counter",
        terminalName: payload.terminalName || existing.terminalName || "Main Counter",
        payments,
        createdById: existing.createdById || actorContext?.actorId || "OWNER",
        createdByName: existing.createdByName || actorContext?.actorName || "Store Owner",
        updatedById: actorContext?.actorId || "OWNER",
        updatedByName: actorContext?.actorName || "Store Owner",
        createdAtMs: existing.createdAtMs || nowMs,
        createdAt: existing.createdAt || serverTimestamp(),
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });

  return salaryId;
}

export async function recordStaffSalaryPayment(db, shopId, salaryId, payload, actorContext) {
  const amount = round2(payload.amount);
  if (amount <= 0) throw new Error("Payment amount must be greater than zero.");
  const ref = doc(db, "users", shopId, "finance_staff_salaries", salaryId);
  const nowMs = Date.now();

  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error("Salary record not found. Configure salary first.");
    const record = snap.data();
    const existingPayments = Array.isArray(record.payments) ? record.payments : [];
    const alreadyPaid = existingPayments.reduce(
      (sum, payment) => addMoney(sum, payment.amount || 0),
      0
    );
    const effectiveNet =
      payload.effectiveNetSalary !== undefined
        ? round2(Math.max(alreadyPaid, Number(payload.effectiveNetSalary) || 0))
        : round2(record.monthlySalary || 0);
    const remaining = round2(subMoney(effectiveNet, alreadyPaid));
    if (remaining <= 0.01) throw new Error("This salary is already fully paid.");
    if (amount > remaining + 0.01) {
      throw new Error(`Payment exceeds the pending salary of ₹${remaining.toLocaleString("en-IN")}.`);
    }

    const paymentId = generateReferenceCode("SALPAY");
    const nextPaid = round2(addMoney(alreadyPaid, amount));
    const payment = {
      id: paymentId,
      amount,
      paymentDate: String(payload.paymentDate || new Date(nowMs).toISOString().slice(0, 10)),
      paymentMethod: String(payload.paymentMethod || "Bank Transfer"),
      paymentBucket: normalizePaymentBucket(payload.paymentMethod),
      terminalId: payload.terminalId || record.terminalId || "legacy_counter",
      terminalName: payload.terminalName || record.terminalName || "Main Counter",
      note: String(payload.note || "").trim(),
      recordedById: actorContext?.actorId || "OWNER",
      recordedByName: actorContext?.actorName || "Store Owner",
      paidAtMs: nowMs,
    };

    transaction.set(
      ref,
      {
        ...record,
        monthlySalary: effectiveNet,
        ...(payload.deductionAmount !== undefined ? { deductionAmount: round2(payload.deductionAmount) } : {}),
        ...(payload.deductionBreakdown ? { deductionBreakdown: payload.deductionBreakdown } : {}),
        ...(payload.attendanceSummary ? { attendanceSummary: payload.attendanceSummary } : {}),
        payments: [...existingPayments, payment],
        amountPaid: nextPaid,
        status: deriveSalaryStatus(effectiveNet, nextPaid),
        updatedById: actorContext?.actorId || "OWNER",
        updatedByName: actorContext?.actorName || "Store Owner",
        updatedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });
}

export function buildSalaryRows(
  staffList = [],
  salaryRecords = [],
  salaryMonth = "",
  attendanceDocs = [],
  payrollRules = DEFAULT_PAYROLL_RULES
) {
  const month = salaryMonth || getSalaryMonthKey();
  const recordsByStaff = new Map();
  for (const record of salaryRecords) {
    if (!record || record.salaryMonth !== month) continue;
    recordsByStaff.set(String(record.staffId || ""), record);
  }

  return staffList
    .filter((staff) => staff && staff.isActive !== false && staff.status !== "inactive")
    .map((staff) => {
      const staffId = String(staff.staffId || staff.id || "");
      const record = recordsByStaff.get(staffId);
      const baseSalary = round2(record?.baseSalary ?? record?.monthlySalary ?? staff.monthlySalary ?? staff.salary ?? 0);

      const attendanceSummary = summarizeStaffMonthlyAttendance(
        attendanceDocs,
        staffId,
        payrollRules,
        month
      );
      const calc = calculateSalaryWithDeductions({
        baseSalary,
        attendanceSummary,
        rules: payrollRules,
      });

      const amountPaid = record
        ? round2(
            record.amountPaid ??
              (Array.isArray(record.payments)
                ? record.payments.reduce((sum, p) => addMoney(sum, p.amount || 0), 0)
                : 0)
          )
        : 0;

      const netSalary = baseSalary > 0 ? calc.netSalary : 0;
      const pendingAmount = round2(Math.max(0, subMoney(netSalary, amountPaid)));
      const status =
        baseSalary <= 0
          ? SALARY_STATUS.PENDING
          : amountPaid >= netSalary - 0.01 && netSalary > 0
          ? SALARY_STATUS.PAID
          : amountPaid > 0
          ? SALARY_STATUS.PARTIALLY_PAID
          : SALARY_STATUS.PENDING;

      return {
        ...staff,
        staffId,
        salaryRecordId: record?.id || getSalaryDocId(staffId, month),
        hasConfig: Boolean(record),
        salaryMonth: month,
        baseSalary,
        deductionAmount: calc.totalDeduction,
        deductionBreakdown: calc,
        attendanceSummary,
        monthlySalary: netSalary,
        amountPaid,
        pendingAmount,
        status,
      };
    })
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}
