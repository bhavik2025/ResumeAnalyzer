'use client';

import { useEffect } from 'react';
import { configureAmplify } from '@/lib/amplify';

export function AmplifyProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    configureAmplify();
  }, []);

  // Also configure synchronously for SSR/hydration safety
  configureAmplify();

  return <>{children}</>;
}
