import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "../../utils/cn";
import "./deepPillControls.css";

/**
 * DeepPillSelect — Reusable soft neumorphic inset dropdown pill.
 * Supports compact `size="sm"`, `disabled`, `searchable`, and `portal` (for tables/overflow containers).
 */
export default function DeepPillSelect({
  prefix,
  value,
  placeholder = "Select",
  options = [],
  onChange,
  isFiltered = false,
  searchable = false,
  searchPlaceholder = "Search...",
  emptyText = "No options found",
  loading = false,
  disabled = false,
  size = "md",
  portal = false,
  align = "left",
  title,
  ariaLabel,
  className,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [menuPos, setMenuPos] = useState(null);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const updatePortalPosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const minW = Math.max(rect.width, 136);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 160 && rect.top > spaceBelow;
    let left = align === "right" ? rect.right - minW : rect.left;
    if (left + minW > window.innerWidth - 10) {
      left = Math.max(10, window.innerWidth - minW - 10);
    }
    if (left < 10) left = 10;
    setMenuPos({
      left,
      minWidth: minW,
      top: openUp ? undefined : rect.bottom + 6,
      bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      const inTrigger = wrapRef.current && wrapRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onReposition = () => {
      if (portal) updatePortalPosition();
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    if (portal) {
      window.addEventListener("scroll", onReposition, true);
      window.addEventListener("resize", onReposition);
    }
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
      if (portal) {
        window.removeEventListener("scroll", onReposition, true);
        window.removeEventListener("resize", onReposition);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, portal, align]);

  const activeOpt = options.find((opt) => String(opt.value) === String(value));
  const filteredOptions = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter(
      (opt) =>
        String(opt.label || "").toLowerCase().includes(q) ||
        String(opt.badge || "").toLowerCase().includes(q),
    );
  }, [options, searchable, query]);

  const handleToggle = () => {
    if (disabled) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery("");
        if (portal) updatePortalPosition();
      }
      return next;
    });
  };

  const menuNode = open ? (
    <div
      ref={menuRef}
      style={
        portal && menuPos
          ? {
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.minWidth}px`,
              top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
              bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
            }
          : undefined
      }
      className={cn(
        "lfes-dp-dd-menu custom-scrollbar",
        !portal && align === "right" && "is-align-right",
        portal && "lfes-dp-dd-menu--portal",
      )}
      role="listbox"
    >
      {searchable && (
        <div className="lfes-dp-dd-search">
          <div className="lfes-dp-search">
            <Search size={13} className="lfes-dp-search-ico" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="lfes-dp-search-input"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="lfes-dp-search-clear"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      )}

      {filteredOptions.length === 0 ? (
        <div className="lfes-dp-dd-empty">{emptyText}</div>
      ) : (
        filteredOptions.map((opt) => {
          const selected = String(opt.value) === String(value);
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
                setQuery("");
              }}
              className={cn("lfes-dp-dd-opt", selected && "is-selected")}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {opt.label}
                </span>
                {opt.badge && <span className="lfes-dp-dd-badge">{opt.badge}</span>}
              </span>
              {selected && <Check size={14} style={{ flexShrink: 0 }} />}
            </button>
          );
        })
      )}
    </div>
  ) : null;

  return (
    <div className={cn("lfes-dp-dd", className)} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        title={title}
        onClick={handleToggle}
        className={cn(
          "lfes-dp-dd-trigger",
          size === "sm" && "lfes-dp-dd-trigger--sm",
          open && "is-open",
          isFiltered && "is-filtered",
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || prefix || placeholder}
      >
        <span className="lfes-dp-dd-text">
          {prefix && <span className="lfes-dp-dd-prefix">{prefix}:</span>}
          <span
            className="lfes-dp-dd-val"
            style={!activeOpt ? { color: "var(--text-muted)", fontWeight: 500 } : undefined}
          >
            {loading ? "Loading..." : activeOpt?.label ?? placeholder}
          </span>
        </span>
        <ChevronDown size={size === "sm" ? 12 : 14} className="lfes-dp-dd-caret" />
      </button>

      {portal && menuNode ? createPortal(menuNode, document.body) : menuNode}
    </div>
  );
}
