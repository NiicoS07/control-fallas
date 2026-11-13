"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
const Context = createContext<{ label: string | null; setLabel: (label: string | null) => void } | null>(null);
export function BreadcrumbsProvider({ children }: { children: React.ReactNode }) {
  const [label, setState] = useState<string | null>(null);
  const setLabel = useCallback((value: string | null) => setState(value), []);
  const value = useMemo(() => ({ label, setLabel }), [label, setLabel]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useBreadcrumbLabel() { return useContext(Context)?.label ?? null; }
export function useEtiquetaBreadcrumb(label: string | null) {
  const context = useContext(Context);
  useEffect(() => { context?.setLabel(label); return () => context?.setLabel(null); }, [context, label]);
}
