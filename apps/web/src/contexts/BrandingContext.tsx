"use client";

import { createContext, useContext } from "react";
import { DEFAULT_BRANDING, type TenantBrandingView } from "@/lib/branding/defaults";

export type { TenantBrandingView };
export { DEFAULT_BRANDING };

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
