"use client";

import { createContext, useContext } from "react";

export type TenantBrandingView = {
  displayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
};

// Mirrors the historical hardcoded INACAP look, used whenever no tenant
// branding is available (platform/superadmin views, unauthenticated pages,
// fetch failures).
export const DEFAULT_BRANDING: TenantBrandingView = {
  displayName: "Control de Fallas",
  logoUrl: null,
  primaryColor: "#b91c1c",
  accentColor: "#dc2626",
};

const BrandingContext = createContext<TenantBrandingView>(DEFAULT_BRANDING);

export function BrandingProvider({
  branding,
  children,
}: {
  branding: TenantBrandingView | null;
  children: React.ReactNode;
}) {
  return (
    <BrandingContext.Provider value={branding ?? DEFAULT_BRANDING}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): TenantBrandingView {
  return useContext(BrandingContext);
}
