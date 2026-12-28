/** Chapter 18b section 6.8. */
import { screenWords } from '../../../../screen-files.ts';

export default screenWords('PhoneNotifications', {
  'title.stops': { one: 'One stop is live.', other: '{count} stops are live.' },
  'title.asks': { one: 'One notice needs you.', other: '{count} notices need you.' },
  'title.quiet': 'Nothing has stopped.',
  'new': { one: '{count} new', other: '{count} new' },
  'new.none': 'All read',
  'one.title': 'The notice you opened',
  'one.gone': 'This notice is not yours, or it is gone. Your notices are below.',
  stops: 'Stopped, and nobody has acted',
  'stops.about': 'It comes through at any hour',
  rest: 'Newest first',
  'rest.all': 'All of your notices',
  none: 'You have no notice. When something stops or needs you, it is here and in your email.',
  'none.rest': 'You have no other notice.',
  on_computer: 'The repair is done on a computer.',
  open: 'Open',
  settings: 'Notification settings',
  read_about: 'Reading is not acting: a stop goes on reminding you until somebody acts or leaves it.',
  'push.title': 'Push on this device',
  'push.on': 'On',
  'push.off': 'Off',
  'push.last': 'Last delivered {at}',
  'push.never': 'None was delivered yet',
  'push.allow': 'Allow push',
  'push.not_asked': 'This device was not asked yet. It asks for its own permission first.',
  'push.refused':
    'This device refuses push. To allow it, open its settings, find SuperSEO and turn notifications on. A stop still comes by email.',
  'push.impossible':
    'This browser takes no push here. The phone app does, and a stop comes by email in any case.',
  'push.failed':
    'The push service of this device gave no address, so nothing was turned on. Try again. A stop still comes by email.',
  'push.stop': 'A stop is pushed at once, also in quiet hours.',
  'push.needs_you': 'What needs you is pushed at once, outside quiet hours.',
  'push.fyi': 'What is for your information is never pushed.',
  'push.settings': 'Choose what tells you what',
});
