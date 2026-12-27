/**
 * What the build depends on is named exactly (chapter 24, chapter 26 section 13): an action by its commit, an image by
 * its digest. And each workflow begins with no right at all.
 *
 *   node scripts/ci/pins.ts
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { finish, root } from './common.ts';

export function actionProblems(file: string, text: string): string[] {
  return [...text.matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/gm)].flatMap(([, name = '', rest = '']) => {
    if (name.startsWith('./')) return [];
    if (!/^[\w.-]+(?:\/[\w.-]+)+@[0-9a-f]{40}$/.test(name))
      return [`${file}: ${name} is not named by its commit`];
    return /^\s+# v\d+(?:\.\d+)*$/.test(rest)
      ? []
      : [`${file}: ${name} does not say which version that is, as "# v1.2.3"`];
  });
}

export function workflowProblems(file: string, text: string): string[] {
  const problems = actionProblems(file, text);
  if (!/^permissions: \{\}$/m.test(text)) problems.push(`${file} does not begin with "permissions: {}"`);
  if (/\bsecrets:\s*inherit\b/.test(text))
    problems.push(`${file} hands all the secrets on. Name those that are needed`);
  if (/\bpull_request_target\b/.test(text)) problems.push(`${file} runs a stranger's change with our rights`);
  for (const [, body = ''] of text.matchAll(/uses: actions\/checkout@.*\n((?:[ ]{8,}.*\n)*)/g)) {
    if (!body.includes('persist-credentials: false')) {
      problems.push(
        `${file} has a checkout that leaves its token in the folder. Add persist-credentials: false`,
      );
    }
  }
  for (const [, body = ''] of text.matchAll(/uses: docker\/setup-qemu-action@.*\n((?:[ ]{8,}.*\n)*)/g)) {
    const match = /^\s+image:\s*(\S+)/m.exec(body);
    if (!match || !/@sha256:[0-9a-f]{64}$/.test(match[1] ?? '')) {
      problems.push(`${file} has setup-qemu-action without an image pinned by @sha256:...`);
    }
  }
  for (const [, body = ''] of text.matchAll(/uses: docker\/setup-buildx-action@.*\n((?:[ ]{8,}.*\n)*)/g)) {
    const match = /driver-opts:.*\bimage=(\S+)/m.exec(body);
    if (!match || !/@sha256:[0-9a-f]{64}$/.test(match[1] ?? '')) {
      problems.push(`${file} has setup-buildx-action without driver-opts image= pinned by @sha256:...`);
    }
  }
  return problems;
}

/** An image of a Dockerfile or a Compose file. Ours are named by a variable that holds the digest. */
export function imageProblems(file: string, text: string): string[] {
  const isDocker = /Dockerfile/.test(file);
  const args = new Map(
    [...text.matchAll(/^ARG (\w+)=(\S+)/gm)].map(([, name = '', value = '']) => [name, value]),
  );
  const stages = new Set([...text.matchAll(/^FROM .* AS (\S+)/gim)].map(([, name = '']) => name));
  const names = isDocker
    ? [
        ...[...text.matchAll(/^#\s*syntax=(\S+)/gm)].map(([, name = '']) => name),
        ...[...text.matchAll(/^FROM (?:--\S+ )*(\S+)/gm)].map(([, name = '']) =>
          name.replace(/^\$\{?(\w+)\}?$/, (_, arg) => args.get(arg) ?? ''),
        ),
      ]
    : [...text.matchAll(/^\s*image:\s*(\S+)/gm)].map(([, name = '']) => name);
  return names
    .filter(
      (name) =>
        !stages.has(name) && !/@sha256:[0-9a-f]{64}$/.test(name) && !/@\$\{\w+_DIGEST\b[^}]*\}$/.test(name),
    )
    .map((name) => `${file}: the image ${name || 'without a name'} is not named by its digest`);
}

if (import.meta.main) {
  const read = (path: string) => readFileSync(`${root}${path}`, 'utf8');
  const find = (pattern: string) => globSync(pattern, { cwd: root }).sort();
  const workflows = find('.github/workflows/*.{yml,yaml}');
  const actions = find('scripts/ci/*/action.yml');
  const images = [
    ...find('infra/images/*/Dockerfile'),
    ...find('services/*/Dockerfile'),
    ...find('infra/*.yml'),
    ...find('infra/runner/*.yml'),
    ...find('infra/test/*.yml'),
  ].filter((path) => existsSync(`${root}${path}`));
  finish(
    [
      ...workflows.flatMap((path) => workflowProblems(path, read(path))),
      ...actions.flatMap((path) => actionProblems(path, read(path))),
      ...images.flatMap((path) => imageProblems(path, read(path))),
    ],
    `${workflows.length} workflows, ${actions.length} action and ${images.length} files with images name all they use exactly.`,
  );
}
