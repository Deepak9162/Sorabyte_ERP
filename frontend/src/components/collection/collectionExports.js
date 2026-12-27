import { jsPDF } from "jspdf";
import * as XLSX from "xlsx";
import schoolLogo from "../../assets/schoollogo.png";
import {
  DEFAULT_SCHOOL_TIMEZONE,
  formatClassGroup,
  formatCollectionDate,
  formatPaidTime,
  formatPaymentDescription,
} from "./collectionUtils";

const SCHOOL_NAME = "Sorabyte Public School";
const SCHOOL_ADDRESS = "School Campus, City, State";

export function neutralizeFormula(value) {
  const str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

const formatPdfMoney = (paise) => {
  const safe = Number.isFinite(Number(paise)) ? Math.round(Number(paise)) : 0;
  const hasPaise = Math.abs(safe % 100) !== 0;
  const rupees = safe / 100;
  return (
    "Rs. " +
    rupees.toLocaleString("en-IN", {
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: hasPaise ? 2 : 0,
    })
  );
};

const getAmountPaise = (payment) =>
  Number.isFinite(Number(payment?.amountPaise))
    ? Math.round(Number(payment.amountPaise))
    : Math.round(Number(payment?.amount || 0) * 100);

const formatGeneratedAt = () =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: DEFAULT_SCHOOL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());

const loadLogoDataUrl = () =>
  new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || 128;
          canvas.height = img.naturalHeight || 128;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = schoolLogo;
    } catch {
      resolve(null);
    }
  });

export async function downloadCollectionPdf({
  selectedDate,
  totalPaise,
  transactionCount,
  payments = [],
}) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 10;
  const usableWidth = pageWidth - margin * 2; // 277mm

  // Column definitions (sum = 277mm)
  const columns = [
    { key: "sno", label: "S.No.", width: 12, align: "center" },
    { key: "student", label: "Student Name", width: 38, align: "left" },
    { key: "adm", label: "Adm. No.", width: 24, align: "left" },
    { key: "cls", label: "Class & Sec", width: 24, align: "left" },
    { key: "father", label: "Father's Name", width: 34, align: "left" },
    { key: "desc", label: "Payment Description", width: 50, align: "left" },
    { key: "mode", label: "Mode", width: 18, align: "center" },
    { key: "receipt", label: "Receipt No.", width: 30, align: "left" },
    { key: "time", label: "Time", width: 20, align: "center" },
    { key: "amount", label: "Amount", width: 27, align: "right" },
  ];

  const logoData = await loadLogoDataUrl();
  const generatedAt = formatGeneratedAt();
  const formattedDate = formatCollectionDate(selectedDate);

  const drawReportHeader = () => {
    let textX = margin;
    if (logoData) {
      try {
        doc.addImage(logoData, "PNG", margin, 8, 16, 16);
        textX = margin + 20;
      } catch {
        textX = margin;
      }
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(44, 32, 28);
    doc.text(SCHOOL_NAME, textX, 14);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(117, 107, 87);
    doc.text(SCHOOL_ADDRESS, textX, 19);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(44, 32, 28);
    doc.text("Daily Fee Collection Report", pageWidth - margin, 13, { align: "right" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(117, 107, 87);
    doc.text(`Payment Date: ${formattedDate}`, pageWidth - margin, 18, { align: "right" });
    doc.text(`Generated: ${generatedAt}`, pageWidth - margin, 22.5, { align: "right" });

    // Summary bar
    doc.setFillColor(240, 249, 243);
    doc.setDrawColor(220, 238, 228);
    doc.roundedRect(margin, 27, 68, 10, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(9, 98, 75);
    doc.text(`Total Collected: ${formatPdfMoney(totalPaise)}`, margin + 3, 33.2);

    doc.setFillColor(252, 250, 244);
    doc.setDrawColor(235, 220, 190);
    doc.roundedRect(margin + 72, 27, 56, 10, 2, 2, "FD");
    doc.setTextColor(56, 38, 33);
    doc.text(`Payments: ${transactionCount}`, margin + 75, 33.2);

    return 42;
  };

  const drawTableHeader = (y) => {
    doc.setFillColor(246, 242, 235);
    doc.setDrawColor(232, 221, 202);
    doc.rect(margin, y, usableWidth, 8, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(44, 32, 28);
    let x = margin;
    columns.forEach((col) => {
      const textX =
        col.align === "right"
          ? x + col.width - 1.5
          : col.align === "center"
            ? x + col.width / 2
            : x + 1.5;
      doc.text(col.label, textX, y + 5.2, { align: col.align });
      x += col.width;
    });
    return y + 8;
  };

  let cursorY = drawTableHeader(drawReportHeader());
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);

  payments.forEach((p, idx) => {
    const rowValues = {
      sno: String(idx + 1),
      student: String(p.studentName || "—"),
      adm: String(p.admissionNumber || "—"),
      cls: formatClassGroup(p),
      father: String(p.fatherName || "—"),
      desc: formatPaymentDescription(p),
      mode: String(p.paymentMode || "—"),
      receipt: String(p.receiptNumber || p.transactionId || "—"),
      time: formatPaidTime(p.paymentDate),
      amount: formatPdfMoney(getAmountPaise(p)),
    };

    const cellLines = columns.map((col) =>
      doc.splitTextToSize(rowValues[col.key], col.width - 3)
    );
    const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
    const rowHeight = Math.max(7, maxLines * 3.8 + 2.8);

    if (cursorY + rowHeight > pageHeight - 16) {
      doc.addPage();
      cursorY = drawTableHeader(drawReportHeader());
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(250, 249, 247);
      doc.rect(margin, cursorY, usableWidth, rowHeight, "F");
    }
    doc.setDrawColor(238, 232, 223);
    doc.line(margin, cursorY + rowHeight, margin + usableWidth, cursorY + rowHeight);

    doc.setTextColor(44, 32, 28);
    let x = margin;
    columns.forEach((col, cIdx) => {
      const textX =
        col.align === "right"
          ? x + col.width - 1.5
          : col.align === "center"
            ? x + col.width / 2
            : x + 1.5;
      if (col.key === "amount") {
        doc.setFont("helvetica", "bold");
        doc.setTextColor(21, 107, 54);
      } else {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(44, 32, 28);
      }
      doc.text(cellLines[cIdx], textX, cursorY + 4.3, { align: col.align });
      x += col.width;
    });

    cursorY += rowHeight;
  });

  // Grand total row
  if (cursorY + 10 > pageHeight - 12) {
    doc.addPage();
    cursorY = drawReportHeader();
  }
  doc.setFillColor(240, 249, 243);
  doc.setDrawColor(220, 238, 228);
  doc.rect(margin, cursorY + 2, usableWidth, 8.5, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(9, 98, 75);
  doc.text(`Grand Total (${transactionCount} payments)`, margin + 2, cursorY + 7.4);
  doc.text(formatPdfMoney(totalPaise), margin + usableWidth - 1.5, cursorY + 7.4, {
    align: "right",
  });

  // Page numbering footer
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(117, 107, 87);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6, {
      align: "right",
    });
  }

  doc.save(`Fee_Collection_${selectedDate}.pdf`);
}

export function downloadCollectionExcel({
  selectedDate,
  totalPaise,
  transactionCount,
  payments = [],
}) {
  const wb = XLSX.utils.book_new();
  const ws = {};

  const setCell = (addr, value, type = "s", numFmt) => {
    const cell = { v: value, t: type };
    if (numFmt) cell.z = numFmt;
    ws[addr] = cell;
  };

  // Summary block above table
  setCell("A1", "School Name", "s");
  setCell("B1", SCHOOL_NAME, "s");
  setCell("A2", "Selected Date", "s");
  setCell("B2", selectedDate, "s");
  setCell("A3", "Total Collection (INR)", "s");
  setCell("B3", Math.round(Number(totalPaise || 0)) / 100, "n", "#,##0.00");
  setCell("A4", "Payment Count", "s");
  setCell("B4", Number(transactionCount || 0), "n", "0");

  // Header row (Row 6, columns A..N)
  const headers = [
    "S.No.",
    "Payment Date",
    "Payment Time",
    "Receipt Number",
    "Admission Number",
    "Student Name",
    "Class",
    "Section",
    "Father's Name",
    "Address",
    "Fee Category",
    "Fee Month",
    "Payment Mode",
    "Amount Received",
  ];
  const colLetters = "ABCDEFGHIJKLMN".split("");
  headers.forEach((h, i) => {
    setCell(`${colLetters[i]}6`, h, "s");
  });

  const dataStartRow = 7;
  payments.forEach((p, idx) => {
    const r = dataStartRow + idx;
    const category =
      Number(p.transportAmount || 0) > 0 && !/transport/i.test(String(p.type || ""))
        ? `${p.type || "Fee"} + Transport`
        : String(p.type || "Fee");

    setCell(`A${r}`, idx + 1, "n", "0");
    setCell(`B${r}`, selectedDate, "s");
    setCell(`C${r}`, formatPaidTime(p.paymentDate), "s");
    setCell(`D${r}`, neutralizeFormula(p.receiptNumber || p.transactionId || "—"), "s");
    setCell(`E${r}`, neutralizeFormula(p.admissionNumber || "—"), "s");
    setCell(`F${r}`, neutralizeFormula(p.studentName || "—"), "s");
    setCell(`G${r}`, neutralizeFormula(p.className || "—"), "s");
    setCell(`H${r}`, neutralizeFormula(p.section || "—"), "s");
    setCell(`I${r}`, neutralizeFormula(p.fatherName || "—"), "s");
    setCell(`J${r}`, neutralizeFormula(p.address || "—"), "s");
    setCell(`K${r}`, neutralizeFormula(category), "s");
    setCell(`L${r}`, neutralizeFormula(p.month || "—"), "s");
    setCell(`M${r}`, neutralizeFormula(p.paymentMode || "—"), "s");
    setCell(`N${r}`, getAmountPaise(p) / 100, "n", "#,##0.00");
  });

  const lastDataRow = Math.max(dataStartRow, dataStartRow + payments.length - 1);
  const totalRow = lastDataRow + 1;
  setCell(`M${totalRow}`, "Grand Total", "s");
  ws[`N${totalRow}`] = {
    t: "n",
    f: `SUM(N${dataStartRow}:N${lastDataRow})`,
    v: Math.round(Number(totalPaise || 0)) / 100,
    z: "#,##0.00",
  };

  ws["!ref"] = `A1:N${totalRow}`;
  ws["!cols"] = [
    { wch: 7 },  // A: S.No.
    { wch: 13 }, // B: Payment Date
    { wch: 12 }, // C: Payment Time
    { wch: 20 }, // D: Receipt Number
    { wch: 16 }, // E: Admission Number
    { wch: 24 }, // F: Student Name
    { wch: 12 }, // G: Class
    { wch: 9 },  // H: Section
    { wch: 22 }, // I: Father's Name
    { wch: 28 }, // J: Address
    { wch: 20 }, // K: Fee Category
    { wch: 20 }, // L: Fee Month
    { wch: 14 }, // M: Payment Mode
    { wch: 16 }, // N: Amount Received
  ];
  ws["!autofilter"] = { ref: `A6:N${lastDataRow}` };
  ws["!freeze"] = { xSplit: 0, ySplit: 6 };

  XLSX.utils.book_append_sheet(wb, ws, "Daily Collection");
  XLSX.writeFile(wb, `Fee_Collection_${selectedDate}.xlsx`);
}
