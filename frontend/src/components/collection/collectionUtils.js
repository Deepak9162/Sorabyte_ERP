export const DEFAULT_SCHOOL_TIMEZONE = "Asia/Kolkata";

export function getSchoolDateKey(date = new Date(), timezone = DEFAULT_SCHOOL_TIMEZONE) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Format integer paise as Indian Rupees (en-IN grouping).
 * Shows paise only when present (totalPaise % 100 !== 0).
 */
export function formatPaiseINR(totalPaise) {
  const safePaise = Number.isFinite(Number(totalPaise)) ? Math.round(Number(totalPaise)) : 0;
  const hasPaise = Math.abs(safePaise % 100) !== 0;
  const rupees = safePaise / 100;
  return (
    "₹" +
    rupees.toLocaleString("en-IN", {
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: hasPaise ? 2 : 0,
    })
  );
}

export function resolveTotalPaise(data) {
  if (!data) return 0;
  if (Number.isFinite(Number(data.totalPaise))) {
    return Math.round(Number(data.totalPaise));
  }
  return Math.round(Number(data.todayCollection || 0) * 100);
}

export function formatPaymentCountToday(count) {
  const n = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
  if (n === 1) return "1 Payment Today";
  return `${n} Payments Today`;
}

export function formatCollectionDate(dateKey, timezone = DEFAULT_SCHOOL_TIMEZONE) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return "—";
  const d = new Date(`${dateKey}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDateButtonLabel(selectedDate, todayDate, timezone = DEFAULT_SCHOOL_TIMEZONE) {
  const full = formatCollectionDate(selectedDate, timezone);
  if (selectedDate === todayDate && full !== "—") {
    const shortParts = full.split(" ").slice(0, 2).join(" ");
    return `Today · ${shortParts}`;
  }
  return full;
}

export function formatPaidTime(value, timezone = DEFAULT_SCHOOL_TIMEZONE) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function formatPaymentDescription(payment) {
  if (!payment) return "Fee";
  const type = String(payment.type || "Fee").trim();
  const month = String(payment.month || "").trim();
  const hasTransport =
    Number(payment.transportAmount || 0) > 0 &&
    !/transport/i.test(type);
  const customNames = Array.isArray(payment.customFees)
    ? payment.customFees.map((f) => String(f?.name || "").trim()).filter(Boolean)
    : [];
  const headParts = [type];
  if (hasTransport) headParts.push("Transport");
  const label = headParts.join(" + ");
  const parts = [label];
  if (month && month !== "—") parts.push(month);
  if (customNames.length > 0) parts.push(customNames.join(", "));
  return parts.join(" · ");
}

export function formatClassGroup(payment) {
  if (!payment) return "—";
  const cls = String(payment.className || "—").trim();
  const sec = String(payment.section || "").trim();
  if (!cls || cls === "—") return "—";
  const prefixed = /^class\b/i.test(cls) ? cls : `Class ${cls}`;
  if (sec && !prefixed.toLowerCase().endsWith(`-${sec.toLowerCase()}`) && !prefixed.toLowerCase().endsWith(` ${sec.toLowerCase()}`)) {
    return `${prefixed} - ${sec}`;
  }
  return prefixed;
}

