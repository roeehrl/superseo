import { taskKinds } from '@superseo/api-contract/manifest/task-kinds';

// A venue may accept a PR even when our connector cannot submit that kind of work.
const manual = taskKinds.filter(({ routes }) => routes.some((route) => route === 'by_hand'));
const only = manual.filter(({ routes }) => routes.length === 1);
const choices = manual.filter(({ routes }) => routes.length > 1);

export const routeGuidance = {
  title: 'Supported task routes and preparation',
  text: [
    'Use task.list preparation as dated evidence, never as approval. Only request a list PR for a verified draft_ok GitHub list, with a connected member fork. The draft fields must include list_action insert_entry, fork as owner/name, base_sha of the upstream commit, and files with path, before_sha, before_line and insertion. Do not create a duplicate draft. Request individual approval before release.',
    'Split automated preparation from the final action. For each venue choose a supported automated route when its rules, text tier, account permissions and the user allow it. Keep the normal release and approval checks. Never reclassify work to evade a restriction.',
    'Where by_hand is optional, prefer these alternatives when available: ' +
      choices
        .map(({ key, routes }) => `${key}=${routes.filter((route) => route !== 'by_hand').join('/')}`)
        .join(', ') +
      '.',
    'Only the final action is by hand for these kinds: ' +
      only.map(({ key }) => key).join(', ') +
      '. Do not promise automated submission. Prepare permitted evidence, checks, metadata or a brief independently. Never generate submission text for brief_only. Explain the exact remaining action and why in the task reason.',
    'Do not group different venue requirements under one human gate. A person approving a result is not a reason to have them do the preparatory work. Keep unrelated tasks moving.',
  ].join('\n'),
};
