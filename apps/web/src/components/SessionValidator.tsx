'use client';

import { useSessionValidation } from '@/hooks/useSessionValidation';

export function SessionValidator() {
  useSessionValidation();
  return null;
}
