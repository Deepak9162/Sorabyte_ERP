import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

const STORAGE_KEY = "lfes-theme-mode";
const VALID_MODES = new Set(["light", "dark", "system"]);

const getSystemTheme = () => {
  if (typeof window === "undefined" || !window.matchMedia) return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};

const readStoredMode = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return VALID_MODES.has(raw) ? raw : "system";
  } catch {
    return "system";
  }
};

const resolveTheme = (mode) => (mode === "light" || mode === "dark" ? mode : getSystemTheme());

const applyThemeToDocument = (mode) => {
  const resolved = resolveTheme(mode);
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", resolved);
    document.documentElement.setAttribute("data-theme-mode", mode);
  }
  return resolved;
};

const ThemeContext = createContext({
  mode: "system",
  resolvedTheme: "light",
  setMode: () => {},
});

export const ThemeProvider = ({ children }) => {
  const [mode, setModeState] = useState(() => readStoredMode());
  const [systemPref, setSystemPref] = useState(() => getSystemTheme());

  const resolvedTheme = mode === "system" ? systemPref : mode;

  useEffect(() => {
    applyThemeToDocument(mode);
  }, [mode, systemPref]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => {
      setSystemPref(mq.matches ? "dark" : "light");
    };
    if (mq.addEventListener) {
      mq.addEventListener("change", handleChange);
      return () => mq.removeEventListener("change", handleChange);
    }
    return undefined;
  }, []);

  const setMode = useCallback((nextMode) => {
    const safeMode = VALID_MODES.has(nextMode) ? nextMode : "system";
    setModeState(safeMode);
    applyThemeToDocument(safeMode);
    try {
      window.localStorage.setItem(STORAGE_KEY, safeMode);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ mode, resolvedTheme, setMode }}>
      {children}
    </ThemeContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);
