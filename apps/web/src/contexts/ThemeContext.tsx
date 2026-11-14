"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  normalizarPreferenciaTema,
  resolverTema,
  type PreferenciaTema,
  type Tema,
} from "@/lib/tema";

interface ThemeContextType {
  theme: Tema;
  preference: PreferenciaTema;
  toggleTheme: () => void;
  setThemePreference: (preference: PreferenciaTema) => void;
}

const ThemeContext = createContext<ThemeContextType>({
  theme: "light",
  preference: "light",
  toggleTheme: () => {},
  setThemePreference: () => {},
});

const CONSULTA_OSCURO = "(prefers-color-scheme: dark)";

function sistemaPrefiereOscuro(): boolean {
  return window.matchMedia?.(CONSULTA_OSCURO).matches ?? false;
}

function leerPreferenciaGuardada(): PreferenciaTema {
  try {
    return normalizarPreferenciaTema(localStorage.getItem("theme"));
  } catch {
    // Acceder a localStorage puede fallar en modo privado.
    return "system";
  }
}

function aplicarTema(tema: Tema): void {
  const raiz = document.documentElement;
  raiz.classList.toggle("dark", tema === "dark");
  raiz.style.colorScheme = tema;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Tema>("light");
  const [preference, setPreference] = useState<PreferenciaTema>("system");

  // Al montar solo se SINCRONIZA el estado con lo que el script del <head> ya
  // pintó. Aplicar aquí un tema calculado con la preferencia inicial (antes de
  // leer lo guardado) hacía parpadear el sitio: con el sistema en oscuro y el
  // tema guardado en claro, pasaba por oscuro y volvía a claro.
  useEffect(() => {
    const guardada = leerPreferenciaGuardada();
    const resuelto = resolverTema(guardada, sistemaPrefiereOscuro());
    setPreference(guardada);
    setTheme(resuelto);
    aplicarTema(resuelto);
  }, []);

  // Con «Sistema», sigue los cambios del sistema operativo.
  useEffect(() => {
    if (preference !== "system") return undefined;
    const media = window.matchMedia(CONSULTA_OSCURO);
    const alCambiar = () => {
      const siguiente = resolverTema("system", media.matches);
      setTheme(siguiente);
      aplicarTema(siguiente);
    };
    media.addEventListener("change", alCambiar);
    return () => media.removeEventListener("change", alCambiar);
  }, [preference]);

  const setThemePreference = useCallback((siguiente: PreferenciaTema) => {
    setPreference(siguiente);
    try {
      localStorage.setItem("theme", siguiente);
    } catch {
      // Ignorar errores de almacenamiento (modo incógnito, etc.).
    }
    const resuelto = resolverTema(siguiente, sistemaPrefiereOscuro());
    setTheme(resuelto);
    aplicarTema(resuelto);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemePreference(theme === "light" ? "dark" : "light");
  }, [theme, setThemePreference]);

  return (
    <ThemeContext.Provider value={{ theme, preference, toggleTheme, setThemePreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
