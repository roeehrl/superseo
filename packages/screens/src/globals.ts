/**
 * What has to be in place before anything else runs. The entry of each app imports this first.
 *
 * Zod writes its parsers as code when it may, and tries that out once. The page's rules allow no code made at
 * run time (chapter 24 section 3), and a browser reports the try as a violation although it was caught, so
 * Zod is told not to. A phone's engine cannot make code at run time either.
 */
import '#platform/globals.ts';
import { config } from 'zod';

config({ jitless: true });
