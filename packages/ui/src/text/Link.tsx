import { useAnchor } from '../anchor/context.tsx';
import { plainText, readThrough } from '../anchor/plain.ts';
import { linkProps, useFollow } from '../press/navigate.tsx';
import type { PressProps } from '../press/Press.tsx';
import { useTheme } from '../theme/ThemeProvider.tsx';
import { toneColor } from '../theme/tone.ts';
import { touchTarget } from '../tokens/space.ts';
import { BareText, type TextProps, useInsideText } from './Text.tsx';

export interface LinkProps extends Pick<PressProps, 'href' | 'onPress' | 'anchor' | 'call'> {
  children: TextProps['children'];
  size?: TextProps['size'];
  weight?: TextProps['weight'];
  face?: TextProps['face'];
  lines?: TextProps['lines'];
  /** Takes the colour of the text around it, as in a note. */
  quiet?: boolean;
  /** Language tag of the link text when it differs from the page's. */
  lang?: string;
}

/** A link in a sentence or on its own. A button is a `Button`, also when it is a link. */
export function Link({ children, href, onPress, anchor, call, quiet = false, lang, ...rest }: LinkProps) {
  const { colors, steps, width } = useTheme();
  // On its own a link is a control, and a finger has to hit it. Inside running text it is as high as its line.
  const alone = !useInsideText();
  const more = Math.max(0, Math.ceil((touchTarget - steps[rest.size ?? 'body'].lineHeight) / 2));
  const follow = useFollow(href, onPress);
  const { ref } = useAnchor({ anchor, label: plainText(children), kind: 'link', call });
  return (
    <BareText
      {...rest}
      drawn={ref}
      {...(anchor === undefined ? {} : { anchor })}
      style={{
        textDecorationLine: 'underline',
        textDecorationColor: quiet ? undefined : colors.line2,
        ...(quiet ? {} : { color: toneColor(colors, 'sea') }),
        ...(alone && width === 'phone'
          ? { minWidth: touchTarget, paddingVertical: more, marginVertical: -more }
          : {}),
      }}
      press={follow}
      more={{ ...(href === undefined ? {} : linkProps(href)), ...(lang === undefined ? {} : { lang }) }}
    >
      {children}
    </BareText>
  );
}
readThrough(Link);
