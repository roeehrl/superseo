/** What stands under a number, and what stands in its place when there is none. Chapter 18a section 5. */
import { gapWord, type NumberGap, withheldWord } from '@superseo/i18n';
import { Gap, SurveyMark } from '@superseo/ui/charts';
import { addressOf } from '../define/address.ts';
import { screenOf } from '../define/app.ts';
import { useEngine } from '../define/engine.ts';
import { useFrameWords } from '../shell/words.ts';

export interface SourceMarkProps {
  /** The sources, each with the last day that it covers. */
  readonly from: readonly { readonly source: string; readonly through: string | null }[];
  /** What kind of value it is, such as "sample of 56 prompts". */
  readonly note?: string | undefined;
  /** The value, for the page that says where it comes from. */
  readonly lineage?: Readonly<Record<string, string>> | undefined;
  readonly anchor?: string | undefined;
}

export function SourceMark({ from, note, lineage, anchor }: SourceMarkProps) {
  const { app, words } = useEngine();
  const { t } = useFrameWords();
  const screen = lineage === undefined ? undefined : screenOf(app, 'NumberLineage');
  return (
    <SurveyMark
      from={from.map(({ source, through }) => ({
        source,
        ...(through === null ? {} : { date: t('records.through', { date: words.format.day(through) }) }),
      }))}
      {...(note === undefined ? {} : { note })}
      {...(screen === undefined
        ? {}
        : { href: addressOf(screen, lineage), opens: t('records.open_lineage') })}
      {...(anchor === undefined ? {} : { anchor })}
    />
  );
}

export type NumberGone =
  | { readonly gap: NumberGap; readonly why?: string | undefined; readonly connection?: boolean | undefined }
  /** The source withholds it because it is small. */
  | { readonly under: number };

/** Never 0 and never an estimate. Where a person can close the gap it leads to `Connections`. */
export function MissingNumber({ gone, anchor }: { gone: NumberGone; anchor?: string | undefined }) {
  const { app } = useEngine();
  const { t, locale } = useFrameWords();
  const place = anchor === undefined ? {} : { anchor };
  if ('under' in gone)
    return <Gap says={withheldWord(locale, gone.under)} why={t('records.withheld')} {...place} />;
  const screen = gone.connection === true ? screenOf(app, 'Connections') : undefined;
  return (
    <Gap
      says={gapWord(locale, gone.gap)}
      {...(gone.why === undefined ? {} : { why: gone.why })}
      {...(screen === undefined
        ? {}
        : { close: { label: t('records.open_connections'), href: addressOf(screen) } })}
      {...place}
    />
  );
}
