/** The texts of the sequences and of the drafts, as the screens show them. */

export const optOutLine = 'If this is not for you, use this line, and I will not write again.';

interface Reader {
  readonly name: string;
  readonly person: string;
  readonly why: string;
}

const firstName = (person: string): string => person.split(' ')[0] || 'there';

const first =
  'MrFix reviews a plan set before it goes out and returns findings that a reviewer accepts or returns. It is built for studios of 3 to 20.\n\nHow do you check a set today before it is submitted?';
const second =
  'One concrete thing, in case it helps: we wrote a short guide to QA on a plan set. It is one page, with no sign-up.\n\nDoes a check like that happen in your office before a submission, or after the first return?';
const third =
  'This is the last one from me. If a check before submission is on your list this spring, I can run a review on one of your own sets while you watch.';

export const emails = {
  subject: 'Checking a plan set before it goes to the municipality',
  first,
  second,
  third,
  press:
    'You wrote about applications that were returned for drawing errors. I make a tool that looks for them. Would the numbers of one studio be of use to you?',
  lineOf: (why: string): string => `I read this on your site: ${why.charAt(0).toLowerCase()}${why.slice(1)}`,
  whole(position: number, reader: Reader): string {
    const said = [`${emails.lineOf(reader.why)}\n\n${first}`, second, third][position - 1] ?? first;
    return `Hi ${firstName(reader.person)},\n\n${said}\n\nDana Reyes, Codonic`;
  },
} as const;
