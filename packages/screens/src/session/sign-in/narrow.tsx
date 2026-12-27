/** A page of one question: a column of the width of a card, beside nothing. */
import { MainAside, Stack } from '@superseo/ui';
import type { ReactNode } from 'react';
import { CodingAgent } from './form.tsx';

export const Narrow = ({ children }: { children: ReactNode }) => (
  <MainAside width="wide" aside={<CodingAgent />}>
    <Stack>{children}</Stack>
  </MainAside>
);
