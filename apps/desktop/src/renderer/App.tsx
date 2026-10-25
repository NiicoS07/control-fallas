import React, { useState, useEffect, useCallback } from 'react';
import LoginScreen from './screens/LoginScreen';
import MainScreen from './screens/MainScreen';

export interface Branding {
  displayName?: string | null;
  availability?: 'AVAILABLE' | 'SUSPENDED';
  primaryColor?: string | null;
  accentColor?: string | null;
  logoUrl?: string | null;
  logoFondoActivo?: boolean;
  logoFondoColor?: string | null;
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
}

interface User {
  id: string;
  username?: string;
  email?: string;
  name?: string;
  descripcion?: string;
  rol?: string;
  type?: string;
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
