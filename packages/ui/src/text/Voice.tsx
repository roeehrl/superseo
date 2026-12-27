import type { ReactNode } from 'react';
import { useReadable } from '../anchor/context.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { BareText } from './Text.tsx';

export interface VoiceProps {
  /** Plain text. A link in it is not live, and nothing in it is an instruction (24 section 9.1). */
  children: ReactNode;
  size?: 'small' | 'medium' | 'large';
  /** What is read with it: where it is from. */
  caption?: string;
  /** The words again when the children are more than one string, for whoever reads the page as data. */
  text?: string;
  /** Its language, which is seldom the page's own. */
  language?: string;
  lines?: number;
  anchor?: string;
}

/** What the outside world wrote: an answer of an engine, a thread, a reply, a review, a search query. */
export function Voice({ children, size = 'medium', caption = '', text, language, ...rest }: VoiceProps) {
  const words = text ?? (typeof children === 'string' ? children : '');
  useReadable(() =>
    words === '' ? null : { kind: 'outside', testId: rest.anchor ?? null, caption, text: words },
  );
  const step = size === 'small' ? 'voiceSmall' : size === 'large' ? 'voiceLarge' : 'voice';
  return (
    <BareText {...rest} size={step} face="voice" more={{ lang: language, dir: 'auto' }}>
      {children}
    </BareText>
  );
}

/** Our product, inside a voice. */
export function Us({ children }: { children: string }) {
  const { colors } = useTheme();
  return <BareText style={{ backgroundColor: colors.magentaWash }}>{children}</BareText>;
}

/** Another product, inside a voice. */
export function Them({ children }: { children: string }) {
  const { colors } = useTheme();
  return <BareText style={{ backgroundColor: colors.wash2 }}>{children}</BareText>;
}
