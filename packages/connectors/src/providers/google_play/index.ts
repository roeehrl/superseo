/**
 * Google Play: the listing, the reviews, the monthly files and the vitals of a customer's apps, through a
 * service account that they invite into Play Console. Chapter 04 section 3, chapter 11 sections 4.1 to 4.5.
 *
 * The account should be one of its own: Google keeps one open edit for each account, so a release script that
 * uses the same one and this connector would end each other's.
 *
 * On screen only, and read by `collect.console_screen`: clicks on Install, benchmarks and the results of
 * experiments. Google sends no notice of a review or a changed listing, so everything here is asked for.
 */
import { defineConnector } from '../../core/adapter.ts';
import { tokenHost } from '../google/sign-in.ts';
import {
  authorize,
  createConnect,
  provider,
  publicFields,
  publisherHost,
  readError,
  reportingHost,
  storageHost,
} from './account.ts';
import { apps, check, readApps } from './apps.ts';
import { change_listing, listing } from './listing.ts';
import { ratings, report_files, review_file, store_performance } from './reports.ts';
import { reply_to_review, review, reviews } from './reviews.ts';
import { vitals } from './vitals.ts';

export default defineConnector({
  provider,
  hosts: [publisherHost, reportingHost, storageHost, tokenHost],
  capabilities: [
    'listing.read',
    'reviews.read',
    'reports.read',
    'vitals.read',
    'listing.write',
    'reviews.reply',
  ],
  resources: { arg: 'package_name', none: ['apps'] },
  // Google allows 3,000 a minute in the customer's own project, which other programs of theirs use too.
  // https://developers.google.com/android-publisher/quotas
  // Those of the reviews are counted for each app and not for a connection: see ./reviews.ts.
  limits: [{ name: 'calls', scope: 'connection', amount: 600, per_ms: 60_000, burst: 10 }],
  public_fields: publicFields,
  connect: createConnect(readApps),
  authorize,
  readError,
  check,
  reads: { apps, listing, reviews, review, report_files, store_performance, ratings, review_file, vitals },
  writes: { reply_to_review, change_listing },
});
