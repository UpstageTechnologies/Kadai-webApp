import { round2 } from "./financeService.js";

export const DEFAULT_PAYROLL_RULES = {
  workingDaysInMonth: 30,
  shiftStartTime: "09:00 AM",
  graceMinutes: 15,
  paidLeaveDays: 1,
  absentDeductionDays: 1,
  halfDayDeductionDays: 0.5,
  lateDeductionType: "fixed", // "fixed" | "quarter_day" | "half_day" | "per_minute"
  lateDeductionAmount: 100,
};

/**
 * Parses "09:00 AM", "9:15 am", "18:30", "06:00 PM" into minutes since midnight (0..1439).
 * Returns null if empty or invalid.
 */
export function parseTimeToMinutes(raw) {
  const str = String(raw || "").trim();
  if (!str) return null;

  // 12-hour format: HH:MM AM/PM
  const match12 = str.match(/^(\d{1,2})\s*:\s*(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let hour = Number(match12[1]);
    const minute = Number(match12[2]);
    const meridiem = match12[3].toUpperCase();
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    if (meridiem === "AM") {
      if (hour === 12) hour = 0;
    } else {
      if (hour !== 12) hour += 12;
    }
    return hour * 60 + minute;
  }

  // 24-hour format: HH:MM
  const match24 = str.match(/^(\d{1,2})\s*:\s*(\d{2})$/);
  if (match24) {
    const hour = Number(match24[1]);
    const minute = Number(match24[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }

  return null;
}

/**
 * Formats minutes since midnight (0..1439) to "09:00 AM".
 */
export function formatMinutesTo12Hour(totalMinutes) {
  if (!Number.isFinite(totalMinutes)) return "";
  const clamped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const mins = clamped % 60;
  const meridiem = h24 >= 12 ? "PM" : "AM";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return `${String(h12).padStart(2, "0")}:${String(mins).padStart(2, "0")} ${meridiem}`;
}

export function normalizeTimeString(raw) {
  const mins = parseTimeToMinutes(raw);
  if (mins === null) return String(raw || "").trim();
  return formatMinutesTo12Hour(mins);
}

/**
 * Returns minutes late beyond shiftStartTime when exceeding graceMinutes.
 * Returns 0 if on-time, within grace period, or unparseable.
 */
export function calculateLateMinutes(
  inTimeStr,
  shiftStartTimeStr = DEFAULT_PAYROLL_RULES.shiftStartTime,
  graceMinutes = DEFAULT_PAYROLL_RULES.graceMinutes
) {
  const inMins = parseTimeToMinutes(inTimeStr);
  const startMins = parseTimeToMinutes(shiftStartTimeStr);
  if (inMins === null || startMins === null) return 0;
  const grace = Math.max(0, Number(graceMinutes) || 0);
  const diff = inMins - startMins;
  return diff > grace ? diff : 0;
}

export function normalizePayrollRules(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const validLateTypes = ["fixed", "quarter_day", "half_day", "per_minute"];
  return {
    workingDaysInMonth: Math.max(1, Math.min(31, Number(r.workingDaysInMonth) || DEFAULT_PAYROLL_RULES.workingDaysInMonth)),
    shiftStartTime: normalizeTimeString(r.shiftStartTime || DEFAULT_PAYROLL_RULES.shiftStartTime) || DEFAULT_PAYROLL_RULES.shiftStartTime,
    graceMinutes: Math.max(0, Number(r.graceMinutes ?? DEFAULT_PAYROLL_RULES.graceMinutes) || 0),
    paidLeaveDays: Math.max(0, Number(r.paidLeaveDays ?? DEFAULT_PAYROLL_RULES.paidLeaveDays) || 0),
    absentDeductionDays: Math.max(0, Number(r.absentDeductionDays ?? DEFAULT_PAYROLL_RULES.absentDeductionDays) || 0),
    halfDayDeductionDays: Math.max(0, Number(r.halfDayDeductionDays ?? DEFAULT_PAYROLL_RULES.halfDayDeductionDays) || 0),
    lateDeductionType: validLateTypes.includes(r.lateDeductionType)
      ? r.lateDeductionType
      : DEFAULT_PAYROLL_RULES.lateDeductionType,
    lateDeductionAmount: Math.max(0, Number(r.lateDeductionAmount ?? DEFAULT_PAYROLL_RULES.lateDeductionAmount) || 0),
  };
}

/**
 * Summarizes a staff member's attendance across daily attendance documents for a month (YYYY-MM).
 */
export function summarizeStaffMonthlyAttendance(attendanceDocs = [], staffId, rules = DEFAULT_PAYROLL_RULES, salaryMonth = "") {
  const normalizedRules = normalizePayrollRules(rules);
  const idStr = String(staffId || "").trim();
  const summary = {
    present: 0,
    halfDay: 0,
    leave: 0,
    absent: 0,
    lateCount: 0,
    totalLateMinutes: 0,
    markedDays: 0,
  };
  if (!idStr) return summary;

  for (const dayDoc of attendanceDocs) {
    if (!dayDoc) continue;
    const dateKey = String(dayDoc.date || dayDoc.id || "");
    if (salaryMonth && !dateKey.startsWith(salaryMonth)) continue;

    const records = dayDoc.records || {};
    const rec = records[idStr];
    if (!rec || !rec.status || rec.status === "not_marked") continue;

    summary.markedDays += 1;
    if (rec.status === "present") summary.present += 1;
    else if (rec.status === "half_day") summary.halfDay += 1;
    else if (rec.status === "leave") summary.leave += 1;
    else if (rec.status === "absent") summary.absent += 1;

    if (rec.status === "present" || rec.status === "half_day") {
      const lateMins = calculateLateMinutes(
        rec.inTime,
        normalizedRules.shiftStartTime,
        normalizedRules.graceMinutes
      );
      if (lateMins > 0) {
        summary.lateCount += 1;
        summary.totalLateMinutes += lateMins;
      }
    }
  }

  return summary;
}

/**
 * Computes attendance-based deductions and net payable salary.
 */
export function calculateSalaryWithDeductions({
  baseSalary = 0,
  attendanceSummary = {},
  rules = DEFAULT_PAYROLL_RULES,
}) {
  const base = Math.max(0, round2(baseSalary || 0));
  const r = normalizePayrollRules(rules);
  const perDaySalary = base > 0 ? base / r.workingDaysInMonth : 0;

  const absentDays = Math.max(0, Number(attendanceSummary.absent || 0));
  const halfDays = Math.max(0, Number(attendanceSummary.halfDay || 0));
  const leaveDays = Math.max(0, Number(attendanceSummary.leave || 0));
  const lateCount = Math.max(0, Number(attendanceSummary.lateCount || 0));
  const totalLateMinutes = Math.max(0, Number(attendanceSummary.totalLateMinutes || 0));

  const absentCut = round2(absentDays * r.absentDeductionDays * perDaySalary);
  const halfDayCut = round2(halfDays * r.halfDayDeductionDays * perDaySalary);
  const unpaidLeaveDays = Math.max(0, leaveDays - r.paidLeaveDays);
  const leaveCut = round2(unpaidLeaveDays * perDaySalary);

  let lateCut = 0;
  if (r.lateDeductionType === "fixed") {
    lateCut = round2(lateCount * r.lateDeductionAmount);
  } else if (r.lateDeductionType === "quarter_day") {
    lateCut = round2(lateCount * 0.25 * perDaySalary);
  } else if (r.lateDeductionType === "half_day") {
    lateCut = round2(lateCount * 0.5 * perDaySalary);
  } else if (r.lateDeductionType === "per_minute") {
    lateCut = round2(totalLateMinutes * r.lateDeductionAmount);
  }

  const rawDeduction = round2(absentCut + halfDayCut + leaveCut + lateCut);
  const totalDeduction = round2(Math.min(base, rawDeduction));
  const netSalary = round2(Math.max(0, base - totalDeduction));

  return {
    baseSalary: base,
    perDaySalary: round2(perDaySalary),
    absentCut,
    halfDayCut,
    unpaidLeaveDays,
    leaveCut,
    lateCut,
    totalDeduction,
    netSalary,
  };
}
