import api from "../../services/api";

const normalizeApiPath = (filePath = "") => {
  const s = String(filePath || "").trim();
  if (!s) return "";
  // Axios `api` already has baseURL ending in `/api`
  if (s.startsWith("/api/")) return s.slice(4);
  return s;
};

/**
 * Fetches a private authenticated note attachment blob using Axios JWT headers.
 */
export const fetchAuthNoteBlob = async (filePath, { download = false } = {}) => {
  const url = normalizeApiPath(filePath);
  if (!url) throw new Error("Missing file path");
  const finalUrl = download
    ? `${url}${url.includes("?") ? "&" : "?"}download=1`
    : url;
  const res = await api.get(finalUrl, { responseType: "blob" });
  return res.data;
};

/**
 * Converts a private note image to a base64 data URL (used by PDF print window).
 */
export const fetchAuthNoteDataUrl = async (filePath) => {
  const s = String(filePath || "").trim();
  if (/^https:\/\/res\.cloudinary\.com\//i.test(s)) return s;
  const blob = await fetchAuthNoteBlob(filePath);
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image blob"));
    reader.readAsDataURL(blob);
  });
};

/**
 * Opens or downloads a private note PDF via authenticated blob URL.
 */
export const openAuthNotePdf = async (filePath, fileName = "chapter-notes.pdf", download = false) => {
  const blob = await fetchAuthNoteBlob(filePath, { download });
  const typedBlob = new Blob([blob], { type: "application/pdf" });
  const objectUrl = URL.createObjectURL(typedBlob);

  if (download) {
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = fileName || "chapter-notes.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    return;
  }

  const win = window.open(objectUrl, "_blank");
  if (win) win.opener = null;
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
};
