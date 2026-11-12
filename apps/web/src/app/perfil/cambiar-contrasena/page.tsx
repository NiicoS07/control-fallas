'use client';
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, AlertCircle, CheckCircle } from 'lucide-react';
import { Boton } from '@/components/ui/Boton';

export default function CambiarContrasenaPage() {
  const router = useRouter();

  const [formData, setFormData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  const [showPasswords, setShowPasswords] = useState({
    current: false,
    new: false,
    confirm: false,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [mensaje, setMensaje] = useState<{
    show: boolean;
    tipo: 'error' | 'success';
    texto: string;
  }>({ show: false, tipo: 'success', texto: '' });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validaciones
    if (!formData.currentPassword || !formData.newPassword || !formData.confirmPassword) {
      setMensaje({
        show: true,
        tipo: 'error',
        texto: 'Todos los campos son obligatorios',
      });
      return;
    }

    if (formData.newPassword.length < 8) {
      setMensaje({
        show: true,
        tipo: 'error',
        texto: 'La nueva contraseña debe tener al menos 8 caracteres',
      });
      return;
    }

    if (formData.newPassword !== formData.confirmPassword) {
      setMensaje({
        show: true,
        tipo: 'error',
        texto: 'Las contraseñas nuevas no coinciden',
      });
      return;
    }

    if (formData.currentPassword === formData.newPassword) {
      setMensaje({
        show: true,
        tipo: 'error',
        texto: 'La nueva contraseña debe ser diferente a la actual',
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': newUuid(),
        },
        body: JSON.stringify({
          currentPassword: formData.currentPassword,
          newPassword: formData.newPassword,
        }),
      });

      const data = await res.json();

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          texto: 'Contraseña cambiada exitosamente',
        });

        // Limpiar formulario
        setFormData({
          currentPassword: '',
          newPassword: '',
          confirmPassword: '',
        });

        // Mantener visible la confirmación antes de cerrar sesión y redirigir.
        setTimeout(() => {
          setIsRedirecting(true);
          setTimeout(() => {
            void signOut({ callbackUrl: '/auth/login' });
          }, 500);
        }, 1500);
      } else {
        setMensaje({
          show: true,
          tipo: 'error',
          texto: data.error || 'Error al cambiar la contraseña',
        });
      }
    } catch {
      setMensaje({
        show: true,
        tipo: 'error',
        texto: 'Error inesperado. Por favor, intenta de nuevo.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 text-slate-900 dark:bg-zinc-950 dark:text-zinc-100 sm:py-12">
      <div className="mx-auto max-w-2xl px-4 sm:px-6">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Cambiar contraseña
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Actualiza tu contraseña de acceso
          </p>
        </div>

        {/* Mensaje */}
        {mensaje.show && (
          <div
            className={`mb-6 p-4 rounded-lg flex items-center gap-3 ${
              mensaje.tipo === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100'
                : 'border-red-200 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100'
            }`}
          >
            {mensaje.tipo === 'success' ? (
              <CheckCircle className="w-5 h-5 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
            )}
            <p className="text-sm font-medium" role={mensaje.tipo === 'error' ? 'alert' : 'status'}>{mensaje.texto}</p>
          </div>
        )}

        {/* Formulario */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900 sm:p-7">
          <div className="mb-6 border-b border-slate-100 pb-5 dark:border-zinc-800">
            <h2 className="text-base font-semibold">Nueva contraseña</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">Debe tener al menos 8 caracteres.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Contraseña actual */}
            <div>
              <label htmlFor="current-password" className="mb-1.5 block text-sm font-medium">Contraseña actual</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="w-5 h-5 text-gray-400" />
                </div>
                <input
                  type={showPasswords.current ? 'text' : 'password'}
                  id="current-password"
                  autoComplete="current-password"
                  value={formData.currentPassword}
                  onChange={(e) =>
                    setFormData({ ...formData, currentPassword: e.target.value })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-12 text-sm outline-none transition-colors focus:border-[var(--brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 dark:border-zinc-600 dark:bg-zinc-950 dark:text-white"
                  placeholder="Ingresa tu contraseña actual"
                  required
                />
                <button
                  type="button"
                  onClick={() =>
                    setShowPasswords({ ...showPasswords, current: !showPasswords.current })
                  }
                  className="absolute inset-y-0 right-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:text-gray-400 dark:hover:text-white"
                  aria-label={showPasswords.current ? 'Ocultar contraseña actual' : 'Mostrar contraseña actual'}
                >
                  {showPasswords.current ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>

            {/* Nueva contraseña */}
            <div>
              <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium">Nueva contraseña</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="w-5 h-5 text-gray-400" />
                </div>
                <input
                  type={showPasswords.new ? 'text' : 'password'}
                  id="new-password"
                  aria-describedby="new-password-help"
                  autoComplete="new-password"
                  value={formData.newPassword}
                  onChange={(e) => setFormData({ ...formData, newPassword: e.target.value })}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-12 text-sm outline-none transition-colors focus:border-[var(--brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 dark:border-zinc-600 dark:bg-zinc-950 dark:text-white"
                  placeholder="Mínimo 8 caracteres"
                  required
                />
                <button
                  type="button"
                  onClick={() =>
                    setShowPasswords({ ...showPasswords, new: !showPasswords.new })
                  }
                  className="absolute inset-y-0 right-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:text-gray-400 dark:hover:text-white"
                  aria-label={showPasswords.new ? 'Ocultar nueva contraseña' : 'Mostrar nueva contraseña'}
                >
                  {showPasswords.new ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
              <p id="new-password-help" className={`mt-1.5 text-xs ${formData.newPassword.length >= 8 ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-zinc-400'}`} aria-live="polite">
                {formData.newPassword.length >= 8 ? '✓ ' : '• '}Al menos 8 caracteres
              </p>
            </div>

            {/* Confirmar nueva contraseña */}
            <div>
              <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium">Confirmar nueva contraseña</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="w-5 h-5 text-gray-400" />
                </div>
                <input
                  type={showPasswords.confirm ? 'text' : 'password'}
                  id="confirm-password"
                  autoComplete="new-password"
                  value={formData.confirmPassword}
                  onChange={(e) =>
                    setFormData({ ...formData, confirmPassword: e.target.value })
                  }
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-12 text-sm outline-none transition-colors focus:border-[var(--brand-primary)] focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 dark:border-zinc-600 dark:bg-zinc-950 dark:text-white"
                  placeholder="Confirma tu nueva contraseña"
                  required
                />
                <button
                  type="button"
                  onClick={() =>
                    setShowPasswords({ ...showPasswords, confirm: !showPasswords.confirm })
                  }
                  className="absolute inset-y-0 right-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] dark:text-gray-400 dark:hover:text-white"
                  aria-label={showPasswords.confirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                >
                  {showPasswords.confirm ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
              {formData.confirmPassword && (
                <p className={`mt-1.5 text-xs ${formData.newPassword === formData.confirmPassword ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`} aria-live="polite">
                  {formData.newPassword === formData.confirmPassword ? 'Las contraseñas coinciden.' : 'Las contraseñas no coinciden.'}
                </p>
              )}
            </div>

            {/* Botones */}
            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
              <Boton
                type="button"
                onClick={() => router.back()}
                variant="secondary"
                className="min-h-11 flex-1 px-4 py-2.5"
              >
                Cancelar
              </Boton>
              <Boton
                type="submit"
                disabled={isSubmitting}
                className="min-h-11 flex-1 px-4 py-2.5"
                cargando={isSubmitting}
                textoCargando="Cambiando..."
              >
                Cambiar contraseña
              </Boton>
            </div>
          </form>
        </div>

        {/* Modal de redirección */}
        {isRedirecting && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 dark:border-zinc-700 dark:bg-zinc-900">
              <div className="flex flex-col items-center">
                <div className="mb-4">
                  <CheckCircle className="h-10 w-10 text-emerald-600 dark:text-emerald-400" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                  Contraseña actualizada
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400 text-center">
                  Redirigiendo al inicio...
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
