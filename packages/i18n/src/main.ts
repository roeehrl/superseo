/** The words of the screens of the main app. Only that app imports it. */
import { mainFiles } from './catalog/main.generated.ts';
import { createWordLoader } from './screen-files.ts';

export const mainWords = createWordLoader(mainFiles);
