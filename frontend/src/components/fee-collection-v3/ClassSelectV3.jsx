import React, { useState, useRef, useEffect, useMemo } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";

/**
 * ClassSelectV3 — Professional searchable dropdown matching the Sorabyte v3
 * lavender/navy/indigo theme (zero orange, no native OS select popup).
 */
export default function ClassSelectV3({
  label = "Academic Class",
  placeholder = "Select Class Group",
  searchPlaceholder = "Search class...",
  emptyText = "No classes found",
  value = "",
  onChange,
  options = [],
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const selectedOption = useMemo(
    () => options.find((opt) => String(opt.value) === String(value)) || null,
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => String(opt.label || "").toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
      window.clearTimeout(timer);
    };
  }, [open]);

  const handleToggle = () => {
    if (open) {
      setOpen(false);
    } else {
      setQuery("");
      setActiveIndex(
        Math.max(0, options.findIndex((opt) => String(opt.value) === String(value)))
      );
      setOpen(true);
    }
  };

  const handleSelect = (optValue) => {
    onChange?.(optValue);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (e) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleToggle();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length ? (prev + 1) % filteredOptions.length : -1
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredOptions.length
          ? (prev - 1 + filteredOptions.length) % filteredOptions.length
          : -1
      );
    } else if (e.key === "Enter" && activeIndex >= 0 && filteredOptions[activeIndex]) {
      e.preventDefault();
      handleSelect(filteredOptions[activeIndex].value);
    }
  };

  return (
    <div className="space-y-1.5 relative" ref={containerRef}>
      {label && (
        <label className="text-[10px] font-bold text-[#53617b] uppercase tracking-widest ml-0.5 block">
          {label}
        </label>
      )}

      {/* Trigger */}
      <button
        type="button"
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={[
          "w-full flex items-center justify-between gap-2 pl-3.5 pr-3 py-2.5 rounded-[12px] border text-[13px] font-semibold transition-all duration-150 cursor-pointer text-left",
          open
            ? "bg-white border-[#4569ea] ring-3 ring-[#dce4ff] text-[#172342]"
            : "bg-[#f7f9ff] border-[#dbe1ef] text-[#172342] hover:bg-white hover:border-[#b7c5e8]",
        ].join(" ")}
      >
        <span className={selectedOption ? "truncate text-[#172342]" : "truncate text-[#7c89a6] font-medium"}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <span className="flex items-center gap-1.5 shrink-0">
          {selectedOption && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear selected class"
              onClick={(e) => {
                e.stopPropagation();
                handleSelect("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSelect("");
                }
              }}
              className="p-0.5 rounded-full text-[#7c89a6] hover:text-[#172342] hover:bg-[#e8edf7] transition-colors"
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown
            size={16}
            className={`text-[#4569ea] transition-transform duration-150 ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {/* Popover Dropdown */}
      {open && (
        <div
          className="absolute left-0 right-0 top-full mt-2 z-50 bg-white rounded-[16px] border border-[#dfe5f3] shadow-[0_14px_34px_#1f2d591f,0_2px_8px_#1f2d590d] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          role="listbox"
          aria-label={label}
        >
          {/* Search Input */}
          <div className="p-2.5 border-b border-[#edf1f9] bg-[#fafbff]">
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7a99] pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="w-full pl-8.5 pr-3 py-2 bg-white border border-[#dbe1ef] rounded-[10px] text-[12.5px] font-medium text-[#172342] placeholder:text-[#8692ad] focus:outline-none focus:border-[#4569ea] focus:ring-2 focus:ring-[#dce4ff] transition-all"
              />
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-60 overflow-y-auto custom-scrollbar p-1.5 space-y-0.5">
            {filteredOptions.length === 0 ? (
              <div className="py-6 text-center text-[12px] font-medium text-[#7c89a6]">
                {emptyText}
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = String(opt.value) === String(value);
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelect(opt.value)}
                    className={[
                      "w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-[11px] text-[12.5px] font-semibold transition-colors cursor-pointer text-left",
                      isSelected
                        ? "bg-[#4569ea] text-white shadow-[0_4px_12px_#4569ea30]"
                        : isHighlighted
                          ? "bg-[#eef2ff] text-[#172342]"
                          : "text-[#394464] hover:bg-[#eef2ff] hover:text-[#172342]",
                    ].join(" ")}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      {opt.badge && (
                        <span
                          className={[
                            "px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums",
                            isSelected
                              ? "bg-white/20 text-white"
                              : "bg-[#eef2ff] text-[#4569ea]",
                          ].join(" ")}
                        >
                          {opt.badge}
                        </span>
                      )}
                      {isSelected && <Check size={14} strokeWidth={2.5} className="shrink-0" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
