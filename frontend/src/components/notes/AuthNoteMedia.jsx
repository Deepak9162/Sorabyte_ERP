import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { fetchAuthNoteBlob } from "./noteMediaHelpers";

/**
 * Renders a private authenticated note image inside `<img>` without leaking JWT in URLs.
 */
export function AuthNoteImage({ filePath, alt = "Note attachment", className = "" }) {
  const isRemoteHttps = /^https:\/\/res\.cloudinary\.com\//i.test(String(filePath || "").trim());
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!filePath || isRemoteHttps) return undefined;
    let active = true;
    let objectUrl = "";

    fetchAuthNoteBlob(filePath)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filePath, isRemoteHttps]);

  if (isRemoteHttps) {
    if (failed) {
      return (
        <div className={`lfes-nt-img-fallback ${className}`}>
          <ImageOff size={18} />
          <span>Image unavailable</span>
        </div>
      );
    }
    return <img src={filePath} alt={alt} className={className} onError={() => setFailed(true)} />;
  }

  if (failed) {
    return (
      <div className={`lfes-nt-img-fallback ${className}`}>
        <ImageOff size={18} />
        <span>Image unavailable</span>
      </div>
    );
  }

  if (!src) {
    return <div className={`lfes-nt-img-skeleton ${className}`} aria-label="Loading image" />;
  }

  return <img src={src} alt={alt} className={className} />;
}
