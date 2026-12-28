/**
 * The page of a phone screen. On a phone the frame has the head, and what is in the page scrolls under it. The same
 * address at a wide width shows the same page in the frame of the desktop, under a head of its own (18b section 6).
 */
import { PageHead, PhoneBody, Stack } from '@superseo/ui';
import type { ReactNode } from 'react';
import { type PhoneHeadWords, useIsPhoneFrame, usePhoneHead } from './page-frame.tsx';

export interface PhonePageProps extends PhoneHeadWords {
  readonly title: string;
  /** Stands still under what scrolls: the one act of the screen, where a thumb is. */
  readonly foot?: ReactNode;
  readonly children: ReactNode;
}

export function PhonePage({ title, sub, trail, foot, children }: PhonePageProps) {
  const isInFrame = useIsPhoneFrame();
  usePhoneHead({ title, sub, trail });
  if (isInFrame) return <PhoneBody foot={foot}>{children}</PhoneBody>;
  return (
    <Stack gap={16}>
      <PageHead title={title} sub={sub} actions={trail} />
      {children}
      {foot}
    </Stack>
  );
}
