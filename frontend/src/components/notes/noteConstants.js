/**
 * Shared constants, block factories, and helpers for the LFES Notes Module.
 */

export const BLOCK_TYPES = [
  {
    type: "explanation",
    label: "Explanation / Notes",
    shortLabel: "Notes",
    desc: "Rich-text lesson notes with Hindi & English support and images.",
    icon: "file-text",
  },
  {
    type: "qa",
    label: "Question & Answer",
    shortLabel: "Q&A",
    desc: "Repeatable question and answer pairs.",
    icon: "message-square-text",
  },
  {
    type: "mcq",
    label: "Objective / MCQ",
    shortLabel: "MCQ",
    desc: "Multiple-choice questions with options A–D and answer key.",
    icon: "list-checks",
  },
  {
    type: "true_false",
    label: "True / False",
    shortLabel: "T/F",
    desc: "Statement-based True or False objective items.",
    icon: "toggle-left",
  },
  {
    type: "fill_blanks",
    label: "Fill in the Blanks",
    shortLabel: "Blanks",
    desc: "Sentence completion items with answer key.",
    icon: "minus-square",
  },
  {
    type: "short_answer",
    label: "Short Answer Questions",
    shortLabel: "Short Q",
    desc: "Concise short-response questions with expected answers.",
    icon: "align-left",
  },
  {
    type: "long_answer",
    label: "Long Answer Questions",
    shortLabel: "Long Q",
    desc: "Detailed descriptive questions with expanded answer space.",
    icon: "scroll-text",
  },
  {
    type: "match",
    label: "Match the Following",
    shortLabel: "Match",
    desc: "Two-column matching pairs rendered as a clean table.",
    icon: "arrow-left-right",
  },
];

export const BLOCK_TYPE_MAP = Object.fromEntries(
  BLOCK_TYPES.map((t) => [t.type, t])
);

const uid = (prefix = "id") =>
  `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

export const createBlockItem = (type) => {
  if (type === "mcq") {
    return {
      id: uid("mcq"),
      question: "",
      options: { A: "", B: "", C: "", D: "" },
      correct: "A",
    };
  }
  if (type === "true_false") {
    return {
      id: uid("tf"),
      statement: "",
      correct: "True",
    };
  }
  if (type === "match") {
    return {
      id: uid("mt"),
      left: "",
      right: "",
    };
  }
  return {
    id: uid("it"),
    question: "",
    answer: "",
  };
};

export const createBlock = (type) => {
  if (type === "explanation") {
    return {
      id: uid("blk"),
      type: "explanation",
      title: "",
      content: "",
      images: [],
      items: [],
      collapsed: false,
    };
  }
  return {
    id: uid("blk"),
    type,
    title: "",
    content: "",
    images: [],
    items: [createBlockItem(type)],
    collapsed: false,
  };
};

export const getBlockSummary = (block) => {
  if (!block) return "";
  if (block.type === "explanation") {
    const imgCount = Array.isArray(block.images) ? block.images.length : 0;
    const base = block.title?.trim() || "Rich-text notes";
    return imgCount > 0 ? `${base} • ${imgCount} img` : base;
  }
  const count = Array.isArray(block.items) ? block.items.length : 0;
  if (block.type === "match") return `${count} ${count === 1 ? "pair" : "pairs"}`;
  return `${count} ${count === 1 ? "item" : "items"}`;
};

export const getChapterStatusMeta = (ch) => {
  if (!ch) return { key: "draft", label: "Draft", badgeClass: "is-draft" };
  if (ch.status === "published" && ch.hasUnpublishedChanges) {
    return { key: "updated", label: "Unpublished Changes", badgeClass: "is-updated" };
  }
  if (ch.status === "published") {
    return { key: "published", label: "Published", badgeClass: "is-published" };
  }
  return { key: "draft", label: "Draft", badgeClass: "is-draft" };
};

export const formatNoteDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export const formatFileSize = (bytes = 0) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
};

export const escapeHtml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Defense-in-depth client-side HTML allowlist sanitizer before dangerouslySetInnerHTML.
 */
const SAFE_TAGS = new Set([
  "h2", "h3", "p", "br", "strong", "b", "em", "i", "u",
  "ul", "ol", "li", "div", "span", "sub", "sup", "blockquote",
]);
const SAFE_ALIGN = new Set(["left", "center", "right", "justify"]);

export const sanitizeDisplayHtml = (raw = "") => {
  let html = String(raw || "");
  if (!html) return "";
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|svg|math|form|textarea|select|button|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ""
  );
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_, slash, rawTag, attrs) => {
    const tag = rawTag.toLowerCase();
    if (!SAFE_TAGS.has(tag)) return "";
    if (slash) return tag === "br" ? "" : `</${tag}>`;
    if (tag === "br") return "<br />";
    const styleMatch = attrs.match(/style\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const alignMatch = styleMatch
      ? (styleMatch[1] || styleMatch[2] || "").match(/text-align\s*:\s*([a-z]+)/i)
      : null;
    if (alignMatch && SAFE_ALIGN.has(alignMatch[1].toLowerCase())) {
      return `<${tag} style="text-align: ${alignMatch[1].toLowerCase()}">`;
    }
    return `<${tag}>`;
  });
  return html.replace(/javascript\s*:/gi, "").replace(/vbscript\s*:/gi, "");
};
