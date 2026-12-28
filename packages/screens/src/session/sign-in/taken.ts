/**
 * What came in the address and may not stay there: in the history, in a bookmark or in what a person copies. It is
 * kept in the memory of the page.
 */
import { useEffect, useState } from 'react';

export function useTaken(given: string | null, forget: () => void): string | null {
  const [kept, setKept] = useState(given);
  useEffect(() => {
    if (given === null) return;
    setKept(given);
    forget();
  });
  return kept;
}
