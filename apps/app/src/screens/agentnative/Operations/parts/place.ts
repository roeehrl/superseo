import { screenName } from '@superseo/i18n';
import { addressOf, type ScreenName, screenOf, useEngine, useWords } from '@superseo/screens/define';

/** Where a line shows: a page of the app, or words for the places that are none. */
export interface Place {
  readonly label: string;
  readonly href: string | null;
}

/** One that needs a record is reached from the list it is in, for no line of the registry names a record. */
export function usePlaceOf(): (name: string) => Place {
  const { app } = useEngine();
  const { t, locale } = useWords();
  return (name) => {
    let screen = screenOf(app, name);
    while (screen?.params.some(({ required }) => required === true)) {
      screen = screen.parent === null ? undefined : screenOf(app, screen.parent);
    }
    if (screen !== undefined)
      return { label: screenName(locale, screen.name as ScreenName), href: addressOf(screen) };
    // The API itself serves the page that approves a login, and the agent bar is on every page.
    return {
      label: name === 'OAuthApprove' ? t('screen.OAuthApprove') : t('operations.never.in_page'),
      href: null,
    };
  };
}
