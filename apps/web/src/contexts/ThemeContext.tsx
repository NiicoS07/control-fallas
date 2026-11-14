"use client";

import { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark";
type ThemePreference = Theme | "system";

interface ThemeContextType {
  theme: Theme;
  preference: ThemePreference;
  toggleTheme: () => void;
  setThemePreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "light",
  preference: "light",
  toggleTheme: () => {},
  setThemePreference: () => {},
});

function systemTheme(): Theme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  // Sin preferencia guardada se sigue el sistema, como antes de existir la opción.
  const [preference, setPreference] = useState<ThemePreference>("system");

  const applyTheme = (nextTheme: Theme) => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.classList.toggle("dark", nextTheme === "dark");
    root.style.colorScheme = nextTheme === "dark" ? "dark" : "light";
  };

  useEffect(() => {
    try {
      const stored = localStorage.getItem("theme");
      if (stored === "light" || stored === "dark" || stored === "system") setPreference(stored);
    } catch {}
  }, []);

  useEffect(() => {
    const resolved = preference === "system" ? systemTheme() : preference;
    setTheme(resolved);
    applyTheme(resolved);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (preference === "system") {
        const next = systemTheme();
        setTheme(next);
        applyTheme(next);
      }
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [preference]);

  const setThemePreference = (next: ThemePreference) => {
    setPreference(next);
    try { localStorage.setItem("theme", next); } catch {}
    const resolved = next === "system" ? systemTheme() : next;
    setTheme(resolved);
    applyTheme(resolved);
  };

  const toggleTheme = () => setThemePreference(theme === "light" ? "dark" : "light");

  return (
    <ThemeContext.Provider value={{ theme, preference, toggleTheme, setThemePreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
