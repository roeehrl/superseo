/**
 * The machine's own list of sites (24 section 11, "The local limit"). A person writes it, here and nowhere else. A
 * session for a site outside it is refused, whoever signed the pass. The program only reads it.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const hostName = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

export interface Sites {
  readonly hosts: readonly string[];
  /** The numbers of the lines that name no site. They open nothing. */
  readonly wrong: readonly number[];
}

/** One host in a line: `forum.example`, or `*.forum.example` with all below it. What follows a # is a remark. */
export function readSites(text: string): Sites {
  const hosts: string[] = [];
  const wrong: number[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const host = line.replace(/#.*/, '').trim().toLowerCase().replace(/\.$/, '');
    if (host === '') continue;
    if (hostName.test(host)) hosts.push(host);
    else wrong.push(index + 1);
  }
  return { hosts: [...new Set(hosts)], wrong };
}

/** Read at every pass, so that a line counts as soon as the file is saved. No file is an empty list. */
export function sitesIn(folder: string): Sites {
  try {
    return readSites(readFileSync(join(folder, 'sites.txt'), 'utf8'));
  } catch {
    return { hosts: [], wrong: [] };
  }
}
