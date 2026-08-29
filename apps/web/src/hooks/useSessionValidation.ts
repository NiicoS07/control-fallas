import { apiFetch } from "@/lib/api/client";
import { useEffect } from 'react';
import { useSession, signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';

const TENANT_UNAVAILABLE_CODES = new Set(['TENANT_SUSPENDED', 'TENANT_ACCESS_STALE']);

export function useSessionValidation() {
  const { data: session, status } = useSession();
  const router = useRouter();

  useEffect(() => {
    // Solo validar si hay una sesión activa
    if (status !== 'authenticated' || !session?.user) {
      return;
    }

    const validateSession = async () => {
      try {
        // Llamar a un endpoint que valide la sesión
        const res = await apiFetch('/api/auth/validate-session');

        if (!res.ok) {
          console.error('Sesión inválida, cerrando sesión...');
          const payload = await res.clone().json().catch(() => null) as { code?: string } | null;
          // Tenant got suspended (or its access epoch rotated) mid-session: keep
          // the tenant slug we still have client-side (from the now-stale
          // session) so the unavailability screen can render that tenant's own
          // branding instead of dropping straight to the generic login page.
          const tenantSlug = (session.user as { tenantSlug?: string | null })?.tenantSlug;
          await signOut({ redirect: false });
          if (payload?.code && TENANT_UNAVAILABLE_CODES.has(payload.code) && tenantSlug) {
            router.push(`/institucion-suspendida?slug=${encodeURIComponent(tenantSlug)}`);
          } else {
            router.push('/auth/login?error=session-expired');
          }
        }
      } catch (error) {
        console.error('Error validando sesión:', error);
      }
    };

    // Validar cuando la ventana gana foco
    const handleFocus = () => {
      console.log('🔄 Ventana ganó foco, validando sesión...');
      validateSession();
    };

    // Validar cuando se vuelve visible la página
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        console.log('👁️ Página visible, validando sesión...');
        validateSession();
      }
    };

    // Agregar event listeners
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Validar inmediatamente al montar
    validateSession();

    // Cleanup
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [session, status, router]);
}
