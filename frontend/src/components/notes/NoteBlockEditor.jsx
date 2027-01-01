import React, { useEffect, useRef } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Italic,
  List,
  ListOrdered,
  Plus,
  Trash2,
} from "lucide-react";
import {
  BLOCK_TYPE_MAP,
  createBlockItem,
  getBlockSummary,
  sanitizeDisplayHtml,
} from "./noteConstants";
import { AuthNoteImage } from "./AuthNoteMedia";

/**
 * Rich-text contenteditable editor with safe formatting toolbar & image upload trigger.
 */
function RichTextExplanation({ block, onChange, onUploadImage, uploadingImage }) {
  const editorRef = useRef(null);
  const fileInputRef = useRef(null);
  const lastHtmlRef = useRef(block.content || "");

  // Sync external content only when switching blocks or resetting
  useEffect(() => {
    if (!editorRef.current) return;
    if (editorRef.current.innerHTML !== (block.content || "")) {
      if (lastHtmlRef.current !== (block.content || "")) {
        editorRef.current.innerHTML = sanitizeDisplayHtml(block.content || "");
        lastHtmlRef.current = block.content || "";
      }
    }
  }, [block.id, block.content]);

  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = sanitizeDisplayHtml(block.content || "");
      lastHtmlRef.current = block.content || "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.id]);

  const exec = (cmd, val = null) => {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(cmd, false, val);
    const html = editorRef.current.innerHTML;
    lastHtmlRef.current = html;
    onChange({ ...block, content: html });
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !onUploadImage) return;
    await onUploadImage(block.id, file);
  };

  const handleRemoveImage = (imgId) => {
    const nextImages = (block.images || []).filter((img) => img.id !== imgId);
    onChange({ ...block, images: nextImages });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="lfes-nt-field">
        <label className="lfes-nt-label">Section Heading (Optional)</label>
        <input
          type="text"
          className="lfes-nt-input"
          placeholder="e.g., मुख्य परिभाषा / Key Concepts"
          value={block.title || ""}
          onChange={(e) => onChange({ ...block, title: e.target.value })}
        />
      </div>

      <div>
        <div className="lfes-nt-rte-toolbar" role="toolbar" aria-label="Text formatting">
          <button type="button" className="lfes-nt-rte-btn" title="Bold" onMouseDown={(e) => { e.preventDefault(); exec("bold"); }}>
            <Bold size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Italic" onMouseDown={(e) => { e.preventDefault(); exec("italic"); }}>
            <Italic size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Heading 2" onMouseDown={(e) => { e.preventDefault(); exec("formatBlock", "H2"); }}>
            H2
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Heading 3" onMouseDown={(e) => { e.preventDefault(); exec("formatBlock", "H3"); }}>
            H3
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Paragraph" onMouseDown={(e) => { e.preventDefault(); exec("formatBlock", "P"); }}>
            P
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Bullet List" onMouseDown={(e) => { e.preventDefault(); exec("insertUnorderedList"); }}>
            <List size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Numbered List" onMouseDown={(e) => { e.preventDefault(); exec("insertOrderedList"); }}>
            <ListOrdered size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Align Left" onMouseDown={(e) => { e.preventDefault(); exec("justifyLeft"); }}>
            <AlignLeft size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Align Center" onMouseDown={(e) => { e.preventDefault(); exec("justifyCenter"); }}>
            <AlignCenter size={14} />
          </button>
          <button type="button" className="lfes-nt-rte-btn" title="Align Right" onMouseDown={(e) => { e.preventDefault(); exec("justifyRight"); }}>
            <AlignRight size={14} />
          </button>
          <button
            type="button"
            className="lfes-nt-rte-btn"
            style={{ marginLeft: "auto", padding: "0 10px" }}
            disabled={uploadingImage}
            onClick={() => fileInputRef.current?.click()}
            title="Insert Image"
          >
            <ImagePlus size={14} />
            <span>{uploadingImage ? "Uploading..." : "Image"}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={handleFileChange}
          />
        </div>

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          className="lfes-nt-rte-surface"
          data-placeholder="Write notes here in Hindi or English... (e.g., संज्ञा किसी व्यक्ति, वस्तु, स्थान के नाम को कहते हैं।)"
          onInput={(e) => {
            const html = e.currentTarget.innerHTML;
            lastHtmlRef.current = html;
            onChange({ ...block, content: html });
          }}
        />
      </div>

      {Array.isArray(block.images) && block.images.length > 0 && (
        <div className="lfes-nt-images-strip">
          {block.images.map((img) => (
            <div key={img.id} className="lfes-nt-img-card">
              <AuthNoteImage filePath={img.filePath} alt={img.fileName} />
              <div className="lfes-nt-img-card-foot">
                <span className="lfes-nt-img-name" title={img.fileName}>
                  {img.fileName}
                </span>
                <button
                  type="button"
                  className="lfes-nt-remove-img"
                  onClick={() => handleRemoveImage(img.id)}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Editable card for any of the 8 reusable content block types.
 */
export default function NoteBlockEditor({
  block,
  index,
  total,
  onChange,
  onMoveUp,
  onMoveDown,
  onRequestDelete,
  onUploadImage,
  uploadingImage,
  onNotify,
}) {
  const meta = BLOCK_TYPE_MAP[block.type] || { label: block.type };
  const items = Array.isArray(block.items) ? block.items : [];

  const updateItem = (itemId, patch) => {
    const next = items.map((it) => (it.id === itemId ? { ...it, ...patch } : it));
    onChange({ ...block, items: next });
  };

  const addItem = () => {
    onChange({ ...block, items: [...items, createBlockItem(block.type)] });
  };

  const removeItem = (itemId) => {
    if (items.length <= 1) {
      onNotify?.("At least 1 item is required. Delete the whole block to remove it.", "warning");
      return;
    }
    onChange({ ...block, items: items.filter((it) => it.id !== itemId) });
  };

  const addLabel =
    block.type === "mcq"
      ? "Add Another MCQ"
      : block.type === "true_false"
        ? "Add Another Statement"
        : block.type === "fill_blanks"
          ? "Add Another Blank"
          : block.type === "match"
            ? "Add Another Pair"
            : "Add Another Question";

  return (
    <section className="lfes-nt-card lfes-nt-block-card">
      <div className="lfes-nt-block-head">
        <div className="lfes-nt-block-head-left">
          <span className="lfes-nt-order-pill">{index + 1}</span>
          <div style={{ minWidth: 0 }}>
            <div className="lfes-nt-block-title">{meta.label}</div>
            <div className="lfes-nt-block-sub">{getBlockSummary(block)}</div>
          </div>
        </div>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className="lfes-nt-btn-icon"
            title="Move Up"
            disabled={index === 0}
            onClick={onMoveUp}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            className="lfes-nt-btn-icon"
            title="Move Down"
            disabled={index === total - 1}
            onClick={onMoveDown}
          >
            <ArrowDown size={15} />
          </button>
          <button
            type="button"
            className="lfes-nt-btn-icon"
            title={block.collapsed ? "Expand" : "Collapse"}
            onClick={() => onChange({ ...block, collapsed: !block.collapsed })}
          >
            {block.collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
          <button
            type="button"
            className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
            title="Delete Block"
            onClick={onRequestDelete}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      {!block.collapsed && (
        <div className="lfes-nt-block-body">
          {block.type === "explanation" && (
            <RichTextExplanation
              block={block}
              onChange={onChange}
              onUploadImage={onUploadImage}
              uploadingImage={uploadingImage}
            />
          )}

          {block.type === "mcq" && (
            <>
              {items.map((it, idx) => (
                <div key={it.id} className="lfes-nt-item-box">
                  <div className="lfes-nt-item-head">
                    <span>MCQ #{idx + 1}</span>
                    <button
                      type="button"
                      className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                      title="Remove item"
                      onClick={() => removeItem(it.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="lfes-nt-field">
                    <label className="lfes-nt-label">Question</label>
                    <textarea
                      className="lfes-nt-textarea"
                      placeholder="Enter MCQ question..."
                      value={it.question || ""}
                      onChange={(e) => updateItem(it.id, { question: e.target.value })}
                    />
                  </div>
                  <div className="lfes-nt-mcq-grid">
                    {["A", "B", "C", "D"].map((optKey) => (
                      <div key={optKey} className="lfes-nt-mcq-opt-wrap">
                        <span className="lfes-nt-opt-badge">{optKey}</span>
                        <input
                          type="text"
                          className="lfes-nt-input"
                          placeholder={`Option ${optKey}`}
                          value={it.options?.[optKey] || ""}
                          onChange={(e) =>
                            updateItem(it.id, {
                              options: { ...(it.options || {}), [optKey]: e.target.value },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                  <div className="lfes-nt-field">
                    <label className="lfes-nt-label">Correct Answer</label>
                    <div className="lfes-nt-pill-row">
                      {["A", "B", "C", "D"].map((optKey) => (
                        <button
                          key={optKey}
                          type="button"
                          className={`lfes-nt-choice-pill ${it.correct === optKey ? "is-selected" : ""}`}
                          onClick={() => updateItem(it.id, { correct: optKey })}
                        >
                          Option {optKey}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
              <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={addItem} style={{ alignSelf: "flex-start" }}>
                <Plus size={14} /> {addLabel}
              </button>
            </>
          )}

          {block.type === "true_false" && (
            <>
              {items.map((it, idx) => (
                <div key={it.id} className="lfes-nt-item-box">
                  <div className="lfes-nt-item-head">
                    <span>Statement #{idx + 1}</span>
                    <button
                      type="button"
                      className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                      title="Remove item"
                      onClick={() => removeItem(it.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <input
                    type="text"
                    className="lfes-nt-input"
                    placeholder="Enter statement..."
                    value={it.statement || ""}
                    onChange={(e) => updateItem(it.id, { statement: e.target.value })}
                  />
                  <div className="lfes-nt-pill-row">
                    <button
                      type="button"
                      className={`lfes-nt-choice-pill ${it.correct !== "False" ? "is-selected" : ""}`}
                      onClick={() => updateItem(it.id, { correct: "True" })}
                    >
                      True
                    </button>
                    <button
                      type="button"
                      className={`lfes-nt-choice-pill ${it.correct === "False" ? "is-selected-false" : ""}`}
                      onClick={() => updateItem(it.id, { correct: "False" })}
                    >
                      False
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={addItem} style={{ alignSelf: "flex-start" }}>
                <Plus size={14} /> {addLabel}
              </button>
            </>
          )}

          {block.type === "match" && (
            <>
              <div className="lfes-nt-match-row" style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase" }}>
                <span>Column A</span>
                <span>Column B</span>
                <span />
              </div>
              {items.map((it) => (
                <div key={it.id} className="lfes-nt-match-row">
                  <input
                    type="text"
                    className="lfes-nt-input"
                    placeholder="Item in Column A"
                    value={it.left || ""}
                    onChange={(e) => updateItem(it.id, { left: e.target.value })}
                  />
                  <input
                    type="text"
                    className="lfes-nt-input"
                    placeholder="Matching item in Column B"
                    value={it.right || ""}
                    onChange={(e) => updateItem(it.id, { right: e.target.value })}
                  />
                  <button
                    type="button"
                    className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                    title="Remove pair"
                    onClick={() => removeItem(it.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={addItem} style={{ alignSelf: "flex-start" }}>
                <Plus size={14} /> {addLabel}
              </button>
            </>
          )}

          {["qa", "fill_blanks", "short_answer", "long_answer"].includes(block.type) && (
            <>
              {items.map((it, idx) => (
                <div key={it.id} className="lfes-nt-item-box">
                  <div className="lfes-nt-item-head">
                    <span>Item #{idx + 1}</span>
                    <button
                      type="button"
                      className="lfes-nt-btn-icon lfes-nt-btn-icon--danger"
                      title="Remove item"
                      onClick={() => removeItem(it.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div className="lfes-nt-field">
                    <label className="lfes-nt-label">
                      {block.type === "fill_blanks" ? "Sentence (use ________ for blank)" : "Question"}
                    </label>
                    <textarea
                      className="lfes-nt-textarea"
                      placeholder={
                        block.type === "fill_blanks"
                          ? "e.g., भारत की राजधानी ________ है।"
                          : "Enter question..."
                      }
                      value={it.question || ""}
                      onChange={(e) => updateItem(it.id, { question: e.target.value })}
                    />
                  </div>
                  <div className="lfes-nt-field">
                    <label className="lfes-nt-label">
                      {block.type === "short_answer"
                        ? "Expected Answer"
                        : block.type === "long_answer"
                          ? "Detailed Answer"
                          : "Answer"}
                    </label>
                    <textarea
                      className={`lfes-nt-textarea ${block.type === "long_answer" ? "lfes-nt-textarea--long" : ""}`}
                      placeholder="Enter answer..."
                      value={it.answer || ""}
                      onChange={(e) => updateItem(it.id, { answer: e.target.value })}
                    />
                  </div>
                </div>
              ))}
              <button type="button" className="lfes-nt-btn lfes-nt-btn--sm" onClick={addItem} style={{ alignSelf: "flex-start" }}>
                <Plus size={14} /> {addLabel}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
