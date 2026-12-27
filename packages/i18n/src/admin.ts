/** The words of the screens of the admin app. Only that app imports it. */
import { adminFiles } from './catalog/admin.generated.ts';
import { createWordLoader } from './screen-files.ts';

export const adminWords = createWordLoader(adminFiles);
