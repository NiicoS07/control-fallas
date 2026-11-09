import React, { useState, useEffect, useCallback } from 'react';
import LoginScreen from './screens/LoginScreen';
import MainScreen from './screens/MainScreen';

// Tokens ya resueltos (ver @shared/theme resolveTheme) para el encabezado y
// los botones del escritorio — solo la variante clara: el escritorio no
// tiene modo oscuro.
export interface DesktopThemeTokens {
  navbar: { bg: string; text: string; active: string };
  buttonPrimary: { bg: string; text: string; hoverBg: string; border: string; invert: boolean };
  buttonSecondary: { border: string; text: string; bg: string; hoverBg: string; invert: boolean };
}

export interface Branding {
  displayName?: string | null;
  availability?: 'AVAILABLE' | 'SUSPENDED';
  primaryColor?: string | null;
  accentColor?: string | null;
  secondaryColor?: string | null;
  logoUrl?: string | null;
  logoFondoActivo?: boolean;
  logoFondoColor?: string | null;
  /** Padding/redondeo/tamaño ajustables del logo (ticket branding-logo-botones); defaults defensivos si falta (snapshot cacheado de antes de este ticket). */
  logoPadding?: number | null;
  logoRadiusPercent?: number | null;
  logoSizeDesktop?: number | null;
  theme?: DesktopThemeTokens | null;
  offline?: boolean;
  stale?: boolean;
}

function applyBranding(branding: Branding | null) {
  const root = document.documentElement.style;
  // Sin sesión (login global) se vuelve a los colores genéricos del CSS.
  if (branding?.primaryColor) root.setProperty('--color-primary', branding.primaryColor);
  else root.removeProperty('--color-primary');
  if (branding?.accentColor) root.setProperty('--color-primary-hover', branding.accentColor);
  else root.removeProperty('--color-primary-hover');

  // Encabezado y botones (ticket tema-base): tokens ya resueltos, con
  // default defensivo a los mismos valores de siempre (primaryColor/
  // accentColor) cuando no hay tema personalizado.
  const theme = branding?.theme;
  if (theme) {
    root.setProperty('--theme-navbar-bg', theme.navbar.bg);
    root.setProperty('--theme-navbar-text', theme.navbar.text);
    root.setProperty('--theme-navbar-active', theme.navbar.active);
    root.setProperty('--theme-button-primary-bg', theme.buttonPrimary.bg);
    root.setProperty('--theme-button-primary-text', theme.buttonPrimary.text);
    root.setProperty('--theme-button-primary-hover-bg', theme.buttonPrimary.hoverBg);
    root.setProperty('--theme-button-primary-border', theme.buttonPrimary.border);
    root.setProperty('--theme-button-secondary-border', theme.buttonSecondary.border);
    root.setProperty('--theme-button-secondary-text', theme.buttonSecondary.text);
    root.setProperty('--theme-button-secondary-bg', theme.buttonSecondary.bg);
    root.setProperty('--theme-button-secondary-hover-bg', theme.buttonSecondary.hoverBg);
  } else {
    root.removeProperty('--theme-navbar-bg');
    root.removeProperty('--theme-navbar-text');
    root.removeProperty('--theme-navbar-active');
    root.removeProperty('--theme-button-primary-bg');
    root.removeProperty('--theme-button-primary-text');
    root.removeProperty('--theme-button-primary-hover-bg');
    root.removeProperty('--theme-button-primary-border');
    root.removeProperty('--theme-button-secondary-border');
    root.removeProperty('--theme-button-secondary-text');
    root.removeProperty('--theme-button-secondary-bg');
    root.removeProperty('--theme-button-secondary-hover-bg');
  }
}

interface User {
  id: string;
  username?: string;
  email?: string;
  name?: string;
  descripcion?: string;
  rol?: string;
  type?: string;
  laboratorioId?: number | null;
  laboratorio?: { id: number; nombre: string } | null;
  equiposAsignados?: any[];
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [branding, setBranding] = useState<Branding | null>(null);

  const refreshBranding = useCallback(async () => {
    try {
      const snapshot = await window.controlFallas.invoke('tenant.branding.get') as Branding;
      setBranding(snapshot);
    } catch (error) {
      console.error('Error al obtener la marca del tenant:', error);
    }
  }, []);

  const checkSavedSession = useCallback(async () => {
    try {
      const savedUser = await window.controlFallas.invoke('auth.session') as User | null;
      if (savedUser) {
        console.log(
          '[App] sesion guardada encontrada:',
          savedUser.email || savedUser.username || savedUser.id
        );
        setUser(savedUser);
      }
    } catch (error) {
      console.error('Error al verificar sesion guardada:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSavedSession();
    refreshBranding();
  }, [checkSavedSession, refreshBranding]);

  useEffect(() => window.controlFallas.onBrandingUpdated((snapshot) => {
    setBranding(snapshot as Branding);
  }), []);

  useEffect(() => applyBranding(user ? branding : null), [user, branding]);

  useEffect(() => window.controlFallas.onSessionRevoked((reason) => {
    setUser(null);
    setNotice(reason === 'TENANT_SUSPENDED' ? 'Institución no disponible temporalmente' : null);
    if (reason === 'TENANT_SUSPENDED') void refreshBranding();
  }), [refreshBranding]);

  const handleLogin = useCallback(async (userData: User) => {
    setNotice(null);
    setUser(userData);
  }, []);

  const handleLogout = useCallback(async () => {
    await window.controlFallas.invoke('auth.logout', {});
    setUser(null);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="flex flex-col items-center gap-4">
          <div className="animate-spin" style={{ width: '48px', height: '48px' }}>
            <svg viewBox="0 0 24 24" fill="none">
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
                className="text-red-200"
              />
              <path
                d="M12 2a10 10 0 0 1 10 10"
                stroke="currentColor"
                strokeWidth="4"
                className="text-red-600"
              />
            </svg>
          </div>
          <p className="text-gray-600">Cargando...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full">
      {user ? (
        <MainScreen key={user.id} user={user} onLogout={handleLogout} branding={branding} />
      ) : (
        <LoginScreen onLogin={handleLogin} notice={notice} branding={branding} />
      )}
    </div>
  );
}

export default App;
