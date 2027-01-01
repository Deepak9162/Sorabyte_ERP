import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";
import { fetchAuthNoteBlob } from "./noteMediaHelpers";

/**
 * Renders a private authenticated note image inside `<img>` without leaking JWT in URLs.
 */
export function AuthNoteImage({ filePath, alt = "Note attachment", className = "" }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!filePath) return undefined;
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
  }, [filePath]);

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
