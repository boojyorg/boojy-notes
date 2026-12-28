import { createContext, useState, useEffect, useMemo, useRef } from "react";
import { NIGHT, DAY } from "../constants/themes";

export const ThemeContext = createContext(null);

const LS_KEY = "boojy-theme";

function loadThemeSettings() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveThemeSettings(settings) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(settings));
  } catch {}
}

// Dev-only theme tweaking (`?tweak` on a dev build mounts dev/ThemeTweaker.jsx):
// a flat map of token paths (`BG.editor`, `callouts.tip.colour`, `codeBlockBg`)
// laid over the resolved theme. Nothing sets it in the product, so `theme` is
// the palette.
function withOverrides(base, overrides) {
  if (!overrides || Object.keys(overrides).length === 0) return base;
  const out = { ...base };
  for (const [path, value] of Object.entries(overrides)) {
    const keys = path.split(".");
    // Copy each level on the way down, so the palette itself is never changed.
    let at = out;
    for (const k of keys.slice(0, -1)) {
      at[k] = { ...at[k] };
      at = at[k];
    }
    at[keys[keys.length - 1]] = value;
  }
  return out;
}

function systemPrefersDark() {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  );
}

/**
 * `startMode` stands in for the saved mode from the first frame: the phone's first run, on System.
 * @param {{ children: React.ReactNode, startMode?: "day" | "night" | "auto" }} props
 */
export function ThemeProvider({ children, startMode }) {
  const saved = useMemo(loadThemeSettings, []);

  // Stored keys stay "day" / "night" / "auto" so every saved preference keeps
  // working; the product words are Light / Dark / System. "auto" follows the OS
  // appearance and nothing else (the time-of-day schedule was removed 2026-09;
  // a saved `autoMethod` is simply ignored).
  const [themeMode, setThemeMode] = useState(startMode || saved.themeMode || "day");
  const [resolvedMode, setResolvedMode] = useState(() =>
    themeMode !== "auto" ? themeMode : systemPrefersDark() ? "night" : "day",
  );

  // Persist settings
  useEffect(() => {
    saveThemeSettings({ themeMode });
  }, [themeMode]);

  // The system's own surfaces take the same theme. Back on "auto" the window
  // reads the OS again, and the listener below hears the change.
  useEffect(() => {
    window.electronAPI?.setNativeTheme?.(themeMode);
  }, [themeMode]);

  // Resolve System mode against the OS and follow it live.
  useEffect(() => {
    if (themeMode !== "auto") {
      setResolvedMode(themeMode);
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e) => setResolvedMode(e.matches ? "night" : "day");
    setResolvedMode(mq.matches ? "night" : "day");
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [themeMode]);

  // Smooth crossfade when theme changes
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const ms = 400;
    const id = "boojy-theme-transition";
    let style = document.getElementById(id);
    if (!style) {
      style = document.createElement("style");
      style.id = id;
      document.head.appendChild(style);
    }
    style.textContent = `*, *::before, *::after { transition: background-color ${ms}ms ease, color ${ms}ms ease, border-color ${ms}ms ease, box-shadow ${ms}ms ease, fill ${ms}ms ease !important; }`;
    const timer = setTimeout(() => {
      style.textContent = "";
    }, ms + 50);
    return () => clearTimeout(timer);
  }, [resolvedMode]);

  const [themeOverrides, setThemeOverrides] = useState(null);
  const theme = useMemo(
    () => withOverrides(resolvedMode === "day" ? DAY : NIGHT, themeOverrides),
    [resolvedMode, themeOverrides],
  );
  const isDark = resolvedMode === "night";

  const value = useMemo(
    () => ({ theme, themeMode, setThemeMode, isDark, setThemeOverrides }),
    [theme, themeMode, isDark, setThemeMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
