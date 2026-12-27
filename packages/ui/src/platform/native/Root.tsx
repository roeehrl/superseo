import type { ReactNode } from 'react';
import type { RootProps } from '../web/Root.tsx';

/** A phone has its direction from the system, and draws no ring of the browser. */
export function Root({ children }: RootProps): ReactNode {
  return children;
}
