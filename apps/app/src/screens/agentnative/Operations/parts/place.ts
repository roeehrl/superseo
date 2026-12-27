import { screenName } from '@superseo/i18n';
import { addressOf, type ScreenName, screenOf, useEngine, useWords } from '@superseo/screens/define';

/** Where a line shows: a page of the app, or words for the places that are none. */
export interface Place {
  /** The screen that the registry names, also where it needs a record. */
  readonly label: string;
  /** Its address, or that of the page it is opened from. */
  readonly href: string | null;
  /** The page it is opened from, for no line of the registry names a record. Null where it opens by itself. */
  readonly via: string | null;
}

export function usePlaceOf(): (name: string) => Place {
  const { app } = useEngine();
  const { t, locale } = useWords();
  return (name) => {
    const screen = screenOf(app, name);
    // The API itself serves the page that approves a login, and the agent bar is on every page.
    if (screen === undefined)
      return {
        label: name === 'OAuthApprove' ? t('screen.OAuthApprove') : t('operations.never.in_page'),
        href: null,
        via: null,
      };
    let opens: typeof screen | undefined = screen;
    while (opens?.params.some(({ required }) => required === true))
      opens = opens.parent === null ? undefined : screenOf(app, opens.parent);
    const nameOf = (one: typeof screen) => screenName(locale, one.name as ScreenName);
    return {
      label: nameOf(screen),
      href: opens === undefined ? null : addressOf(opens),
      via: opens === undefined || opens === screen ? null : nameOf(opens),
    };
  };
}
