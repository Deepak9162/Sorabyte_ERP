import React, { useState } from "react";
import { Download, ExternalLink, Upload, X } from "lucide-react";
import {
  BLOCK_TYPE_MAP,
  sanitizeDisplayHtml,
} from "./noteConstants";
import { AuthNoteImage } from "./AuthNoteMedia";

/**
 * Approved Student Portal Preview Modal (#modalPreview).
 * Reused by BOTH Teacher Portal and Admin Notes Center (with `readOnly`).
 */
export default function NotePreviewModal({
  chapter,
  onClose,
  onOpenPdf,
  onPublish,
  readOnly = false,
  publishing = false,
}) {
  const [showAnswers, setShowAnswers] = useState(true);

  if (!chapter) return null;

  const blocks = Array.isArray(chapter.blocks) ? chapter.blocks : [];

  return (
    <div
      className="lfes-nt-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nt-preview-title"
      onClick={onClose}
    >
      <div
        className="lfes-nt-modal lfes-nt-modal--lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lfes-nt-modal-head">
          <h2 id="nt-preview-title">
            {readOnly ? "Notes Preview" : "Student Portal Preview"}
          </h2>
          <button
            type="button"
            className="lfes-nt-btn-icon"
            aria-label="Close"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="lfes-nt-modal-body">
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600, cursor: "pointer", color: "var(--text-secondary)" }}>
              <input
                type="checkbox"
                checked={showAnswers}
                onChange={(e) => setShowAnswers(e.target.checked)}
              />
              Show Answers
            </label>
          </div>

          <div className="lfes-nt-preview-intro">
            <div className="lfes-nt-preview-eyebrow">
              {chapter.classLabel || chapter.className} • {chapter.subjectName}
              {chapter.teacherName ? ` • ${chapter.teacherName}` : ""}
            </div>
            <h3 style={{ margin: "4px 0 0", fontSize: 20, fontWeight: 800, color: "var(--text-primary)" }}>
              {chapter.chapterNumber ? `Ch. ${chapter.chapterNumber} — ` : ""}
              {chapter.title}
            </h3>
            {chapter.description && (
              <p style={{ margin: "6px 0 0", fontSize: 13.5, color: "var(--text-secondary)" }}>
                {chapter.description}
              </p>
            )}
            {Array.isArray(chapter.referenceLinks) && chapter.referenceLinks.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                {chapter.referenceLinks.map((lnk, idx) => (
                  <a
                    key={`${lnk.url}-${idx}`}
                    href={lnk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="lfes-nt-btn"
                    style={{ textDecoration: "none", fontSize: 12.5, padding: "6px 12px" }}
                  >
                    <ExternalLink size={13} /> {lnk.label || "Open Study Link"}
                  </a>
                ))}
              </div>
            )}
          </div>

          {blocks.length === 0 && (
            <div className="lfes-nt-preview-block" style={{ textAlign: "center", color: "var(--text-muted)" }}>
              No study material blocks added yet.
            </div>
          )}

          {blocks.map((block, bIdx) => {
            const meta = BLOCK_TYPE_MAP[block.type] || { label: block.type };
            const items = Array.isArray(block.items) ? block.items : [];
            return (
              <div key={block.id || bIdx} className="lfes-nt-preview-block">
                <h4>
                  {bIdx + 1}. {block.type === "explanation" && block.title ? block.title : meta.label}
                </h4>

                {block.type === "explanation" && (
                  <>
                    <div
                      className="lfes-nt-rte-surface"
                      style={{ minHeight: 0, border: "none", background: "transparent", boxShadow: "none", padding: 0 }}
                      dangerouslySetInnerHTML={{ __html: sanitizeDisplayHtml(block.content || "") }}
                    />
                    {Array.isArray(block.images) && block.images.length > 0 && (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 10, marginTop: 12 }}>
                        {block.images.map((img) => (
                          <AuthNoteImage
                            key={img.id}
                            filePath={img.filePath}
                            alt={img.fileName}
                            className="lfes-nt-pdf-img"
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}

                {["qa", "fill_blanks", "short_answer", "long_answer"].includes(block.type) && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {items.map((it, idx) => (
                      <div key={it.id || idx} style={{ fontSize: 13.5 }}>
                        <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                          Q{idx + 1}. {it.question}
                        </div>
                        {showAnswers && it.answer && (
                          <div className="lfes-nt-preview-ans">
                            <strong>Ans:</strong> {it.answer}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {block.type === "mcq" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {items.map((it, idx) => (
                      <div key={it.id || idx} style={{ fontSize: 13.5 }}>
                        <div style={{ fontWeight: 700, color: "var(--text-primary)", marginBottom: 6 }}>
                          Q{idx + 1}. {it.question}
                        </div>
                        <div className="lfes-nt-mcq-grid">
                          {["A", "B", "C", "D"].map((optKey) => {
                            const isCorrect = showAnswers && it.correct === optKey;
                            return (
                              <div
                                key={optKey}
                                className={`lfes-nt-preview-mcq-opt ${isCorrect ? "is-correct" : ""}`}
                              >
                                <strong>({optKey})</strong> {it.options?.[optKey] || "—"}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {block.type === "true_false" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {items.map((it, idx) => (
                      <div
                        key={it.id || idx}
                        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, fontSize: 13.5 }}
                      >
                        <span>
                          <strong>{idx + 1}.</strong> {it.statement}
                        </span>
                        {showAnswers && (
                          <span className={`lfes-nt-status-badge ${it.correct === "False" ? "is-draft" : "is-published"}`}>
                            {it.correct || "True"}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {block.type === "match" && (
                  <table className="lfes-nt-match-table">
                    <thead>
                      <tr>
                        <th>Column A</th>
                        <th>Column B</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it, idx) => (
                        <tr key={it.id || idx}>
                          <td>{it.left}</td>
                          <td>{it.right}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}

        </div>

        <div className={`lfes-nt-modal-foot ${!readOnly ? "lfes-nt-modal-foot--preview" : ""}`}>
          <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={onClose}>
            Close
          </button>
          <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={onOpenPdf}>
            <Download size={14} /> PDF
          </button>
          {!readOnly && onPublish && (
            <button
              type="button"
              className="lfes-nt-btn lfes-nt-btn--sm lfes-nt-btn--success"
              disabled={publishing}
              onClick={onPublish}
            >
              <Upload size={14} />
              {publishing
                ? "Publishing..."
                : chapter.status === "published" && chapter.hasUnpublishedChanges
                  ? "Publish Updates"
                  : "Publish"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
