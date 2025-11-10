import React, { useState, useEffect, useCallback } from 'react';
import LoginScreen from './screens/LoginScreen';
import MainScreen from './screens/MainScreen';

interface User {
  id: string;
  email: string;
  name: string;
  rol: string;
  token: string;
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const checkSavedSession = useCallback(async () => {
    try {
      const savedUser = await window.electronAPI.store.get('user');
      if (savedUser) {
        console.log('[App] sesion guardada encontrada:', savedUser.email || savedUser.username || savedUser.id);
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

    // Solicitar permisos de notificación al iniciar
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().then((permission) => {
        if (permission === "granted") {
          console.log("✅ Permisos de notificación otorgados");
        } else {
          console.log("❌ Permisos de notificación denegados");
        }
      });
    }
  }, [checkSavedSession]);

  const handleLogin = useCallback(async (userData: User) => {
    await window.electronAPI.store.set('user', userData);
    setUser(userData);
  }, []);

  const handleLogout = useCallback(async () => {
    await window.electronAPI.store.delete('user');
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
        <MainScreen key={user.id} user={user} onLogout={handleLogout} />
      ) : (
        <LoginScreen onLogin={handleLogin} />
      )}
    </div>
  );
}

export default App;
