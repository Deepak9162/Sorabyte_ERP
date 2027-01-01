import React, { useState } from "react";
import { Printer, X } from "lucide-react";
import schoolLogo from "../../assets/schoollogo.png";
import {
  BLOCK_TYPE_MAP,
  escapeHtml,
  formatNoteDate,
  sanitizeDisplayHtml,
} from "./noteConstants";
import { AuthNoteImage } from "./AuthNoteMedia";
import { fetchAuthNoteDataUrl } from "./noteMediaHelpers";

/**
 * Generates a crisp white printable chapter-wise PDF document using native
 * browser print shaping so Hindi (Noto Sans Devanagari) conjuncts and matras
 * render accurately alongside English (Inter).
 */
export default function NotePdfExportModal({ chapter, school, onClose }) {
  const [printing, setPrinting] = useState(false);

  if (!chapter) return null;

  const schoolName = school?.schoolName || "Sorabyte Public School";
  const blocks = Array.isArray(chapter.blocks) ? chapter.blocks : [];

  const handlePrintPdf = async () => {
    setPrinting(true);
    try {
      // Pre-convert private authenticated images into data URLs so the print window renders them offline/reliably
      const imageDataMap = new Map();
      const imagePaths = [];
      blocks.forEach((b) => {
        if (b.type === "explanation" && Array.isArray(b.images)) {
          b.images.forEach((img) => {
            if (img?.filePath) imagePaths.push(img.filePath);
          });
        }
      });

      await Promise.allSettled(
        imagePaths.map(async (p) => {
          const dataUrl = await fetchAuthNoteDataUrl(p);
          if (dataUrl) imageDataMap.set(p, dataUrl);
        })
      );

      // Convert bundled school logo URL to absolute URL for print popup
      const logoUrl = new URL(schoolLogo, window.location.origin).href;

      const blocksHtml = blocks
        .map((block, bIdx) => {
          const meta = BLOCK_TYPE_MAP[block.type] || { label: block.type };
          const heading =
            block.type === "explanation" && block.title ? block.title : meta.label;
          let body = "";

          if (block.type === "explanation") {
            const imgs = (block.images || [])
              .map((img) => {
                const src = imageDataMap.get(img.filePath);
                if (!src) return "";
                return `<div style="margin:8px 0;"><img src="${src}" alt="${escapeHtml(img.fileName)}" style="max-width:100%;max-height:260px;object-fit:contain;border:1px solid #dfe3f2;border-radius:6px;" /></div>`;
              })
              .join("");
            body = `<div class="rte-body">${sanitizeDisplayHtml(block.content || "")}</div>${imgs}`;
          } else if (["qa", "fill_blanks", "short_answer", "long_answer"].includes(block.type)) {
            body = (block.items || [])
              .map(
                (it, i) => `
                  <div class="qa-item">
                    <div class="q">Q${i + 1}. ${escapeHtml(it.question || "")}</div>
                    ${it.answer ? `<div class="a"><strong>Ans:</strong> ${escapeHtml(it.answer).replace(/\n/g, "<br/>")}</div>` : ""}
                  </div>`
              )
              .join("");
          } else if (block.type === "mcq") {
            body = (block.items || [])
              .map(
                (it, i) => `
                  <div class="qa-item">
                    <div class="q">Q${i + 1}. ${escapeHtml(it.question || "")}</div>
                    <div class="mcq-grid">
                      ${["A", "B", "C", "D"]
                        .map((k) => `<div><strong>(${k})</strong> ${escapeHtml(it.options?.[k] || "—")}</div>`)
                        .join("")}
                    </div>
                    <div class="a"><strong>Correct Answer:</strong> Option ${escapeHtml(it.correct || "A")}</div>
                  </div>`
              )
              .join("");
          } else if (block.type === "true_false") {
            body = (block.items || [])
              .map(
                (it, i) => `
                  <div class="tf-row">
                    <span><strong>${i + 1}.</strong> ${escapeHtml(it.statement || "")}</span>
                    <span class="tf-badge">[${escapeHtml(it.correct || "True")}]</span>
                  </div>`
              )
              .join("");
          } else if (block.type === "match") {
            body = `
              <table class="match-tbl">
                <thead><tr><th>Column A</th><th>Column B</th></tr></thead>
                <tbody>
                  ${(block.items || [])
                    .map(
                      (it) => `<tr><td>${escapeHtml(it.left || "")}</td><td>${escapeHtml(it.right || "")}</td></tr>`
                    )
                    .join("")}
                </tbody>
              </table>`;
          }

          return `
            <section class="block">
              <div class="block-head">${bIdx + 1}. ${escapeHtml(heading)}</div>
              <div class="block-body">${body}</div>
            </section>`;
        })
        .join("");

      const printHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(chapter.chapterNumber ? `Ch_${chapter.chapterNumber}_` : "")}${escapeHtml(chapter.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Noto+Sans+Devanagari:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Inter', 'Noto Sans Devanagari', sans-serif; color: #1e2240; background: #fff; font-size: 12.5px; line-height: 1.55; }
    .hdr { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #1b1f45; padding-bottom: 12px; margin-bottom: 14px; }
    .hdr img { width: 52px; height: 52px; object-fit: contain; }
    .hdr h1 { margin: 0; font-size: 19px; font-weight: 800; color: #1b1f45; }
    .hdr p { margin: 2px 0 0; font-size: 11px; color: #555e7d; }
    .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 10px 12px; background: #f5f6fc; border: 1px solid #dfe3f2; border-radius: 6px; margin-bottom: 16px; }
    .meta strong { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7394; }
    .ch-title { margin: 0 0 4px; font-size: 17px; font-weight: 800; color: #1b1f45; }
    .ch-desc { margin: 0 0 14px; font-size: 12px; color: #4f5775; }
    .block { margin-bottom: 14px; page-break-inside: avoid; }
    .block-head { background: #eef1f8; border-left: 4px solid #4e5bc9; padding: 6px 11px; font-weight: 700; font-size: 13px; color: #1b1f45; margin-bottom: 8px; }
    .block-body { padding: 0 4px; }
    .rte-body h2 { font-size: 15px; margin: 6px 0 3px; }
    .rte-body h3 { font-size: 13.5px; margin: 5px 0 3px; }
    .qa-item { margin-bottom: 9px; }
    .q { font-weight: 700; }
    .a { color: #155c3c; margin-top: 2px; }
    .mcq-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3px 12px; margin: 4px 0; }
    .tf-row { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 1px dashed #e2e6f2; }
    .tf-badge { font-weight: 700; color: #1b1f45; white-space: nowrap; }
    .match-tbl { width: 100%; border-collapse: collapse; margin-top: 4px; }
    .match-tbl th, .match-tbl td { border: 1px solid #cbd2e6; padding: 6px 10px; text-align: left; }
    .match-tbl th { background: #f5f6fc; font-size: 11px; text-transform: uppercase; }
    .ftr { margin-top: 22px; padding-top: 8px; border-top: 1px solid #d5daf0; display: flex; justify-content: space-between; font-size: 10px; color: #6b7394; }
  </style>
</head>
<body>
  <header class="hdr">
    <img src="${logoUrl}" alt="School Logo" />
    <div>
      <h1>${escapeHtml(schoolName)}</h1>
      <p>Complete Chapter Study Material • Session ${escapeHtml(chapter.session || "")}</p>
    </div>
  </header>
  <div class="meta">
    <div><strong>Class</strong>${escapeHtml(chapter.classLabel || chapter.className)}</div>
    <div><strong>Subject</strong>${escapeHtml(chapter.subjectName)}</div>
    <div><strong>Chapter No.</strong>${escapeHtml(chapter.chapterNumber || "—")}</div>
    <div><strong>Teacher</strong>${escapeHtml(chapter.teacherName || "—")}</div>
  </div>
  <h2 class="ch-title">${escapeHtml(chapter.chapterNumber ? `Ch. ${chapter.chapterNumber} — ` : "")}${escapeHtml(chapter.title)}</h2>
  ${chapter.description ? `<p class="ch-desc">${escapeHtml(chapter.description)}</p>` : ""}
  ${blocksHtml || "<p>No content blocks in this chapter.</p>"}
  <footer class="ftr">
    <span>${escapeHtml(schoolName)} — Study Material Export</span>
    <span>Generated on ${escapeHtml(formatNoteDate(new Date()))}</span>
  </footer>
  <script>
    Promise.all([
      document.fonts ? document.fonts.ready : Promise.resolve(),
      new Promise(r => setTimeout(r, 400))
    ]).then(() => { window.print(); });
  </script>
</body>
</html>`;

      const printWin = window.open("", "_blank");
      if (printWin) {
        printWin.document.open();
        printWin.document.write(printHtml);
        printWin.document.close();
      }
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      className="lfes-nt-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nt-pdf-title"
      onClick={onClose}
    >
      <div
        className="lfes-nt-modal lfes-nt-modal--lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lfes-nt-modal-head">
          <h2 id="nt-pdf-title">Complete Chapter PDF Export</h2>
          <button type="button" className="lfes-nt-btn-icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="lfes-nt-modal-body" style={{ background: "var(--bg-inset)" }}>
          <div className="lfes-nt-pdf-sheet">
            <div className="lfes-nt-pdf-header">
              <img src={schoolLogo} alt={schoolName} className="lfes-nt-pdf-logo" />
              <div>
                <h3 className="lfes-nt-pdf-school">{schoolName}</h3>
                <p className="lfes-nt-pdf-sub">
                  Complete Chapter Study Material • Session {chapter.session}
                </p>
              </div>
            </div>

            <div className="lfes-nt-pdf-meta">
              <div><strong>Class</strong>{chapter.classLabel || chapter.className}</div>
              <div><strong>Subject</strong>{chapter.subjectName}</div>
              <div><strong>Chapter No.</strong>{chapter.chapterNumber || "—"}</div>
              <div><strong>Teacher</strong>{chapter.teacherName || "—"}</div>
            </div>

            <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 800, color: "#1b1f45" }}>
              {chapter.chapterNumber ? `Ch. ${chapter.chapterNumber} — ` : ""}
              {chapter.title}
            </h3>
            {chapter.description && (
              <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "#555e7d" }}>
                {chapter.description}
              </p>
            )}

            {blocks.length === 0 ? (
              <p style={{ color: "#6b7394", fontSize: 13 }}>No content blocks in this chapter.</p>
            ) : (
              blocks.map((block, bIdx) => {
                const meta = BLOCK_TYPE_MAP[block.type] || { label: block.type };
                return (
                  <div key={block.id || bIdx} className="lfes-nt-pdf-block">
                    <div className="lfes-nt-pdf-block-head">
                      {bIdx + 1}. {block.type === "explanation" && block.title ? block.title : meta.label}
                    </div>

                    {block.type === "explanation" && (
                      <>
                        <div
                          dangerouslySetInnerHTML={{ __html: sanitizeDisplayHtml(block.content || "") }}
                        />
                        {Array.isArray(block.images) &&
                          block.images.map((img) => (
                            <AuthNoteImage
                              key={img.id}
                              filePath={img.filePath}
                              alt={img.fileName}
                              className="lfes-nt-pdf-img"
                            />
                          ))}
                      </>
                    )}

                    {["qa", "fill_blanks", "short_answer", "long_answer"].includes(block.type) &&
                      (block.items || []).map((it, idx) => (
                        <div key={it.id || idx} style={{ marginBottom: 9, fontSize: 12.5 }}>
                          <div style={{ fontWeight: 700 }}>Q{idx + 1}. {it.question}</div>
                          {it.answer && (
                            <div style={{ color: "#155c3c", whiteSpace: "pre-wrap" }}>
                              <strong>Ans:</strong> {it.answer}
                            </div>
                          )}
                        </div>
                      ))}

                    {block.type === "mcq" &&
                      (block.items || []).map((it, idx) => (
                        <div key={it.id || idx} style={{ marginBottom: 10, fontSize: 12.5 }}>
                          <div style={{ fontWeight: 700 }}>Q{idx + 1}. {it.question}</div>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "3px 12px", margin: "4px 0" }}>
                            {["A", "B", "C", "D"].map((k) => (
                              <span key={k}><strong>({k})</strong> {it.options?.[k] || "—"}</span>
                            ))}
                          </div>
                          <div style={{ color: "#155c3c", fontWeight: 600 }}>
                            Correct Answer: Option {it.correct || "A"}
                          </div>
                        </div>
                      ))}

                    {block.type === "true_false" &&
                      (block.items || []).map((it, idx) => (
                        <div
                          key={it.id || idx}
                          style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "4px 0", borderBottom: "1px dashed #dde2f0", fontSize: 12.5 }}
                        >
                          <span><strong>{idx + 1}.</strong> {it.statement}</span>
                          <strong>[{it.correct || "True"}]</strong>
                        </div>
                      ))}

                    {block.type === "match" && (
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                        <thead>
                          <tr>
                            <th style={{ border: "1px solid #cfd5e8", background: "#f5f6fc", padding: "6px 10px", textAlign: "left" }}>Column A</th>
                            <th style={{ border: "1px solid #cfd5e8", background: "#f5f6fc", padding: "6px 10px", textAlign: "left" }}>Column B</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(block.items || []).map((it, idx) => (
                            <tr key={it.id || idx}>
                              <td style={{ border: "1px solid #cfd5e8", padding: "6px 10px" }}>{it.left}</td>
                              <td style={{ border: "1px solid #cfd5e8", padding: "6px 10px" }}>{it.right}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })
            )}

            <div style={{ marginTop: 18, paddingTop: 10, borderTop: "1px solid #d5daf0", display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#6b7394" }}>
              <span>{schoolName} — Study Material Export</span>
              <span>Generated on {formatNoteDate(new Date())}</span>
            </div>
          </div>
        </div>

        <div className="lfes-nt-modal-foot">
          <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--primary"
            disabled={printing}
            onClick={handlePrintPdf}
          >
            <Printer size={15} />
            {printing ? "Preparing..." : "Print / Save as PDF"}
          </button>
        </div>
      </div>
    </div>
  );
}
