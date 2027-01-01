/**
 * Note HTML & Block Sanitizer
 *
 * Strict allowlist sanitizer for rich-text Explanation blocks and structured
 * block payloads. Prevents XSS (scripts, event handlers, javascript: URLs,
 * iframes, forms, SVG injection) while preserving Hindi/English typography
 * and safe formatting tags (h2, h3, p, strong, em, ul, ol, li, align).
 */

const ALLOWED_TAGS = new Set([
  'h2',
  'h3',
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'ul',
  'ol',
  'li',
  'div',
  'span',
  'sub',
  'sup',
  'blockquote',
]);

const ALLOWED_ALIGN = new Set(['left', 'center', 'right', 'justify']);

const sanitizeStyleAttr = (rawStyle = '') => {
  const safeParts = [];
  const match = String(rawStyle).match(/text-align\s*:\s*([a-z]+)/i);
  if (match && ALLOWED_ALIGN.has(match[1].toLowerCase())) {
    safeParts.push(`text-align: ${match[1].toLowerCase()}`);
  }
  return safeParts.length ? ` style="${safeParts.join('; ')}"` : '';
};

const sanitizeNoteHtml = (input = '') => {
  let html = String(input || '');
  if (!html) return '';

  // Remove dangerous elements along with their inner content
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|svg|math|form|textarea|select|button|meta|link|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  );
  html = html.replace(
    /<\s*(script|style|iframe|object|embed|svg|math|form|input|meta|link|base)[^>]*\/?\s*>/gi,
    ''
  );

  // Strip HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // Filter tags via allowlist and strip all attributes except safe text-align style
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (match, slash, rawTag, rawAttrs) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    if (slash) return tag === 'br' ? '' : `</${tag}>`;
    if (tag === 'br') return '<br />';

    const styleMatch = rawAttrs.match(/style\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const alignAttr = styleMatch
      ? sanitizeStyleAttr(styleMatch[1] || styleMatch[2] || styleMatch[3] || '')
      : '';

    const alignHtmlAttr = rawAttrs.match(/\balign\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    let finalStyle = alignAttr;
    if (!finalStyle && alignHtmlAttr) {
      const val = (alignHtmlAttr[1] || alignHtmlAttr[2] || alignHtmlAttr[3] || '').toLowerCase();
      if (ALLOWED_ALIGN.has(val)) {
        finalStyle = ` style="text-align: ${val}"`;
      }
    }

    return `<${tag}${finalStyle}>`;
  });

  // Final safety pass against inline protocols
  html = html.replace(/javascript\s*:/gi, '').replace(/vbscript\s*:/gi, '');

  // Cap raw HTML length per block to prevent oversized payloads (100 KB)
  if (html.length > 100000) {
    html = html.slice(0, 100000);
  }
  return html;
};

const sanitizePlainText = (val, maxLen = 5000) => {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/\0/g, '')
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .trim()
    .slice(0, maxLen);
};

const SAFE_LOCAL_NOTE_FILE_PATH = /^\/api\/files\/notes\/[a-zA-Z0-9._-]+$/;
const SAFE_CLOUDINARY_NOTE_URL = /^https:\/\/res\.cloudinary\.com\/[a-zA-Z0-9._/-]+$/;
const SAFE_NOTE_FILE_PATH = {
  test: (val) => {
    const s = String(val || '').trim();
    return SAFE_LOCAL_NOTE_FILE_PATH.test(s) || SAFE_CLOUDINARY_NOTE_URL.test(s);
  },
};

const sanitizeImageList = (images) => {
  if (!Array.isArray(images)) return [];
  return images
    .filter((img) => img && typeof img === 'object' && SAFE_NOTE_FILE_PATH.test(String(img.filePath || '')))
    .slice(0, 20)
    .map((img) => ({
      id: sanitizePlainText(img.id || `img-${Date.now()}`, 80),
      fileName: sanitizePlainText(img.fileName || 'image', 180),
      filePath: String(img.filePath).trim(),
      publicId: sanitizePlainText(img.publicId || '', 240),
      fileType: sanitizePlainText(img.fileType || '', 80),
      fileSize: Number.isFinite(Number(img.fileSize)) ? Math.max(0, Number(img.fileSize)) : 0,
    }));
};

const sanitizeBlocks = (rawBlocks) => {
  if (!Array.isArray(rawBlocks)) return [];

  const VALID_TYPES = new Set([
    'explanation',
    'qa',
    'mcq',
    'true_false',
    'fill_blanks',
    'short_answer',
    'long_answer',
    'match',
  ]);

  return rawBlocks
    .filter((b) => b && typeof b === 'object' && VALID_TYPES.has(b.type))
    .slice(0, 60)
    .map((b, idx) => {
      const base = {
        id: sanitizePlainText(b.id || `blk-${Date.now()}-${idx}`, 80),
        type: b.type,
        title: sanitizePlainText(b.title || '', 180),
        collapsed: Boolean(b.collapsed),
        content: '',
        images: [],
        items: [],
      };

      if (b.type === 'explanation') {
        base.content = sanitizeNoteHtml(b.content || '');
        base.images = sanitizeImageList(b.images);
        return base;
      }

      const rawItems = Array.isArray(b.items) ? b.items.slice(0, 100) : [];

      if (b.type === 'mcq') {
        base.items = rawItems.map((it, i) => {
          const opts = it?.options && typeof it.options === 'object' ? it.options : {};
          const correctRaw = String(it?.correct || 'A').toUpperCase();
          return {
            id: sanitizePlainText(it?.id || `it-${idx}-${i}`, 80),
            question: sanitizePlainText(it?.question || '', 2000),
            options: {
              A: sanitizePlainText(opts.A || '', 500),
              B: sanitizePlainText(opts.B || '', 500),
              C: sanitizePlainText(opts.C || '', 500),
              D: sanitizePlainText(opts.D || '', 500),
            },
            correct: ['A', 'B', 'C', 'D'].includes(correctRaw) ? correctRaw : 'A',
          };
        });
        return base;
      }

      if (b.type === 'true_false') {
        base.items = rawItems.map((it, i) => ({
          id: sanitizePlainText(it?.id || `it-${idx}-${i}`, 80),
          statement: sanitizePlainText(it?.statement || '', 2000),
          correct: String(it?.correct || 'True') === 'False' ? 'False' : 'True',
        }));
        return base;
      }

      if (b.type === 'match') {
        base.items = rawItems.map((it, i) => ({
          id: sanitizePlainText(it?.id || `it-${idx}-${i}`, 80),
          left: sanitizePlainText(it?.left || '', 500),
          right: sanitizePlainText(it?.right || '', 500),
        }));
        return base;
      }

      // qa, fill_blanks, short_answer, long_answer
      base.items = rawItems.map((it, i) => ({
        id: sanitizePlainText(it?.id || `it-${idx}-${i}`, 80),
        question: sanitizePlainText(it?.question || '', 3000),
        answer: sanitizePlainText(it?.answer || '', 8000),
      }));
      return base;
    });
};

const deriveLinkLabel = (rawUrl) => {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host.includes('youtube.com') || host === 'youtu.be') return 'YouTube Video';
    if (host.includes('drive.google.com')) return 'Google Drive';
    if (host.includes('docs.google.com')) return 'Google Docs';
    return host || 'Study Link';
  } catch {
    return 'Study Link';
  }
};

const sanitizeReferenceLinks = (raw) => {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (out.length >= 10) break;
    const urlStr = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
    if (!urlStr) continue;
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      continue;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    const cleanUrl = parsed.toString().slice(0, 2000);
    if (seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    const rawLabel = typeof item === 'object' ? sanitizePlainText(item?.label || '', 120) : '';
    out.push({
      label: rawLabel || deriveLinkLabel(cleanUrl),
      url: cleanUrl,
    });
  }
  return out;
};

module.exports = {
  sanitizeNoteHtml,
  sanitizePlainText,
  sanitizeImageList,
  sanitizeReferenceLinks,
  sanitizeBlocks,
  SAFE_NOTE_FILE_PATH,
};
