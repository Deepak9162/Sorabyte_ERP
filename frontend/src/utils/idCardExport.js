import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

const CR80_WIDTH_MM = 54;
const CR80_HEIGHT_MM = 85.6;

/**
 * Captures an ID card DOM node to a crisp PNG data URL while hiding
 * the preview-only slot-punch guide.
 */
export async function captureIdCardImage(element, scale = 4) {
  if (!element) return null;

  const prevExportAttr = element.getAttribute("data-exporting");
  const prevTransform = element.style.transform;

  try {
    element.setAttribute("data-exporting", "true");
    element.style.transform = "none";

    const canvas = await html2canvas(element, {
      scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: "#ffffff",
      logging: false,
    });

    return canvas.toDataURL("image/png");
  } finally {
    if (prevExportAttr === null) {
      element.removeAttribute("data-exporting");
    } else {
      element.setAttribute("data-exporting", prevExportAttr);
    }
    element.style.transform = prevTransform;
  }
}

/**
 * Exports a single card to an exact CR80 (54mm × 85.6mm) print-ready PDF.
 */
export async function exportSingleCardPdf(element, filename = "LFES_ID_Card.pdf") {
  const imgData = await captureIdCardImage(element, 4);
  if (!imgData) throw new Error("Card preview element not found.");

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [CR80_WIDTH_MM, CR80_HEIGHT_MM],
  });
  pdf.addImage(imgData, "PNG", 0, 0, CR80_WIDTH_MM, CR80_HEIGHT_MM);
  pdf.save(filename);
}

/**
 * Exports multiple cards to an A4 9-Up print sheet (3 cols × 3 rows of exact CR80 cards)
 * with subtle hairline cut marks.
 */
export async function exportBulkCardsPdf(elements, filename = "LFES_ID_Cards_A4.pdf", onProgress) {
  const validEls = Array.from(elements || []).filter(Boolean);
  if (validEls.length === 0) throw new Error("No ID cards selected for export.");

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const cols = 3;
  const rows = 3;
  const perPage = cols * rows;
  const gapX = 8;
  const gapY = 8;
  const sheetW = cols * CR80_WIDTH_MM + (cols - 1) * gapX;
  const sheetH = rows * CR80_HEIGHT_MM + (rows - 1) * gapY;
  const startX = (210 - sheetW) / 2;
  const startY = (297 - sheetH) / 2;

  for (let i = 0; i < validEls.length; i += 1) {
    if (onProgress) onProgress(i + 1, validEls.length);
    const imgData = await captureIdCardImage(validEls[i], 3);
    if (!imgData) continue;

    if (i > 0 && i % perPage === 0) {
      pdf.addPage();
    }
    const idxOnPage = i % perPage;
    const col = idxOnPage % cols;
    const row = Math.floor(idxOnPage / cols);
    const x = startX + col * (CR80_WIDTH_MM + gapX);
    const y = startY + row * (CR80_HEIGHT_MM + gapY);

    pdf.addImage(imgData, "PNG", x, y, CR80_WIDTH_MM, CR80_HEIGHT_MM);
    pdf.setDrawColor(190, 198, 214);
    pdf.setLineWidth(0.18);
    pdf.setLineDashPattern([1.2, 1.2], 0);
    pdf.rect(x, y, CR80_WIDTH_MM, CR80_HEIGHT_MM, "D");
    pdf.setLineDashPattern([], 0);
  }

  pdf.save(filename);
}

/**
 * Opens an isolated print iframe with exact CR80 single or A4 9-Up card images
 * so the surrounding ERP UI never appears on the printed sheet.
 */
export async function printCardElements(elements, mode = "single") {
  const validEls = Array.from(elements || []).filter(Boolean);
  if (validEls.length === 0) throw new Error("No ID cards available to print.");

  const images = [];
  for (const el of validEls) {
    const imgData = await captureIdCardImage(el, 3.5);
    if (imgData) images.push(imgData);
  }
  if (images.length === 0) throw new Error("Failed to render card for printing.");

  const oldFrame = document.getElementById("lfes-id-print-frame");
  if (oldFrame) oldFrame.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "lfes-id-print-frame";
  iframe.style.position = "fixed";
  iframe.style.top = "-10000px";
  iframe.style.left = "-10000px";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const isSingle = mode === "single" && images.length === 1;
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${isSingle ? `${CR80_WIDTH_MM}mm ${CR80_HEIGHT_MM}mm` : "A4 portrait"}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #fff; }
    ${
      isSingle
        ? `.single-img { width: ${CR80_WIDTH_MM}mm; height: ${CR80_HEIGHT_MM}mm; display: block; }`
        : `.grid { width: 210mm; padding: 12mm; display: grid; grid-template-columns: repeat(3, ${CR80_WIDTH_MM}mm); gap: 8mm; justify-content: center; }
           .card-slot { width: ${CR80_WIDTH_MM}mm; height: ${CR80_HEIGHT_MM}mm; border: 0.2mm dashed #cbd5e1; overflow: hidden; page-break-inside: avoid; }
           .card-slot img { width: 100%; height: 100%; display: block; }`
    }
  </style>
</head>
<body>
  ${
    isSingle
      ? `<img class="single-img" src="${images[0]}" alt="ID Card" />`
      : `<div class="grid">${images.map((src) => `<div class="card-slot"><img src="${src}" alt="ID Card" /></div>`).join("")}</div>`
  }
</body>
</html>`;

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(html);
  doc.close();

  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) {
        console.error("Print failed:", e);
      }
      setTimeout(() => iframe.remove(), 60000);
    }, 180);
  };
}
