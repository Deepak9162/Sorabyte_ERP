import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";

const CR80_WIDTH_MM = 54;
const CR80_HEIGHT_MM = 85.6;
const IMG_CARD_RATIO = 1664 / 2496; // Exact 2:3 ratio of Id_card.png

/**
 * Extracts "CITY, STATE - PINCODE" cleanly from InstituteSettings address.
 */
export function formatSchoolLocation(address, fallback = "CITY, STATE") {
  const raw = String(address || "").trim();
  if (!raw) return fallback;
  const pinMatch = raw.match(/\b(\d{6})\b/);
  const pin = pinMatch ? pinMatch[1] : "";
  const withoutPin = raw.replace(/\s*[-–,]?\s*\b\d{6}\b\s*/g, "").trim();
  const parts = withoutPin
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const cityState = parts.length >= 2 ? parts.slice(-2).join(", ") : parts[0] || "";
  if (!cityState) return fallback;
  return `${cityState}${pin ? ` - ${pin}` : ""}`.toUpperCase();
}

/**
 * Waits for every <img> inside an element to finish loading/decoding
 * so PNG/PDF exports never capture blank backgrounds, logos, or QRs.
 */
async function waitForImagesLoaded(element) {
  const imgs = Array.from(element.querySelectorAll("img"));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) {
        return typeof img.decode === "function" ? img.decode().catch(() => {}) : Promise.resolve();
      }
      return new Promise((resolve) => {
        const done = () => resolve();
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
        setTimeout(done, 4000);
      });
    })
  );
}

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
    await waitForImagesLoaded(element);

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
 * Exports a single card to a high-resolution print-ready PNG file.
 */
export async function exportSingleCardPng(element, filename = "LFES_ID_Card.png") {
  const imgData = await captureIdCardImage(element, 4);
  if (!imgData) throw new Error("Card preview element not found.");

  const link = document.createElement("a");
  link.href = imgData;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Exports a single card to a print-ready PDF preserving its exact aspect ratio
 * (no disproportionate stretching).
 */
export async function exportSingleCardPdf(element, filename = "LFES_ID_Card.pdf") {
  const imgData = await captureIdCardImage(element, 4);
  if (!imgData) throw new Error("Card preview element not found.");

  const isImgCard = element.classList?.contains("lfes-imgcard");
  const pdfW = CR80_WIDTH_MM;
  const pdfH = isImgCard ? +(CR80_WIDTH_MM / IMG_CARD_RATIO).toFixed(2) : CR80_HEIGHT_MM;

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: [pdfW, pdfH],
  });
  pdf.addImage(imgData, "PNG", 0, 0, pdfW, pdfH);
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

    const isImgCard = validEls[i].classList?.contains("lfes-imgcard");
    const drawW = CR80_WIDTH_MM;
    const drawH = isImgCard ? +(CR80_WIDTH_MM / IMG_CARD_RATIO).toFixed(2) : CR80_HEIGHT_MM;
    const drawY = y + (CR80_HEIGHT_MM - drawH) / 2;

    pdf.addImage(imgData, "PNG", x, drawY, drawW, drawH);
    pdf.setDrawColor(190, 198, 214);
    pdf.setLineWidth(0.18);
    pdf.setLineDashPattern([1.2, 1.2], 0);
    pdf.rect(x, drawY, drawW, drawH, "D");
    pdf.setLineDashPattern([], 0);
  }

  pdf.save(filename);
}

/**
 * Opens an isolated print iframe with exact single or A4 9-Up card images
 * preserving exact aspect ratio so the surrounding ERP UI never prints.
 */
export async function printCardElements(elements, mode = "single") {
  const validEls = Array.from(elements || []).filter(Boolean);
  if (validEls.length === 0) throw new Error("No ID cards available to print.");

  const entries = [];
  for (const el of validEls) {
    const imgData = await captureIdCardImage(el, 3.5);
    if (imgData) {
      entries.push({
        src: imgData,
        isImgCard: Boolean(el.classList?.contains("lfes-imgcard")),
      });
    }
  }
  if (entries.length === 0) throw new Error("Failed to render card for printing.");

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

  const isSingle = mode === "single" && entries.length === 1;
  const singleH =
    isSingle && entries[0].isImgCard
      ? +(CR80_WIDTH_MM / IMG_CARD_RATIO).toFixed(2)
      : CR80_HEIGHT_MM;

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: ${isSingle ? `${CR80_WIDTH_MM}mm ${singleH}mm` : "A4 portrait"}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #fff; }
    ${
      isSingle
        ? `.single-img { width: ${CR80_WIDTH_MM}mm; height: ${singleH}mm; display: block; }`
        : `.grid { width: 210mm; padding: 12mm; display: grid; grid-template-columns: repeat(3, ${CR80_WIDTH_MM}mm); gap: 8mm; justify-content: center; }
           .card-slot { width: ${CR80_WIDTH_MM}mm; height: ${CR80_HEIGHT_MM}mm; border: 0.2mm dashed #cbd5e1; overflow: hidden; page-break-inside: avoid; display: flex; align-items: center; justify-content: center; }
           .card-slot img { width: 100%; height: auto; max-height: 100%; object-fit: contain; display: block; }`
    }
  </style>
</head>
<body>
  ${
    isSingle
      ? `<img class="single-img" src="${entries[0].src}" alt="ID Card" />`
      : `<div class="grid">${entries.map((e) => `<div class="card-slot"><img src="${e.src}" alt="ID Card" /></div>`).join("")}</div>`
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
