import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../../context/ThemeContext";

const OPTIONS = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

const ThemeSwitcher = () => {
  const { mode, setMode } = useTheme();

  return (
    <div
      className="lfes-theme-switcher"
      role="group"
      aria-label="Theme mode"
    >
      {OPTIONS.map(({ id, label, icon }) => (
        <button
          key={id}
          type="button"
          className="lfes-theme-btn"
          data-set-theme={id}
          aria-pressed={mode === id}
          aria-label={`Switch to ${label} theme`}
          title={`${label} mode`}
          onClick={() => setMode(id)}
        >
          {React.createElement(icon, {
            size: 14,
            strokeWidth: 2.1,
            "aria-hidden": true,
          })}
          <span className="lfes-theme-label">{label}</span>
        </button>
      ))}
    </div>
  );
};

export default ThemeSwitcher;
