/** Return addresses, and the address that names this server as the resource of a token. */

const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?((?:[/?].*)?)$/;

/** HTTPS, or HTTP to the person's own machine. No fragment, no name and password, no odd character. */
export function isReturnAddress(value: string): boolean {
  if (value.length > 2000 || !/^[\x21-\x7e]+$/.test(value) || /[#\\]/.test(value)) return false;
  const url = URL.parse(value);
  if (url === null || url.username !== '' || url.password !== '') return false;
  return url.protocol === 'https:' ? value.startsWith('https://') : isLocal(value);
}

export const isLocal = (value: string): boolean => local.test(value) && URL.canParse(value);

/** Character for character. On the person's own machine any port is the same address (RFC 8252 section 7.3). */
export function sameAddress(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  const left = local.exec(registered);
  const right = local.exec(asked);
  return left !== null && right !== null && left[1] === right[1] && left[2] === right[2];
}

export function withAnswer(address: string, answer: Readonly<Record<string, string | null>>): string {
  const url = new URL(address);
  for (const [name, value] of Object.entries(answer)) {
    if (value !== null) url.searchParams.append(name, value);
  }
  return url.href;
}

/** The address of the MCP endpoint is the name of the resource (RFC 8707). */
export const resourceOf = (apiOrigin: string): string => `${apiOrigin}/mcp`;

/** The same server with the tools for a public directory, on the main server. A token is good at both. */
export const directoryPath = '/mcp/directory';

/** Whether a client means this server. It may name the endpoint, or the host alone. */
export function isThisServer(apiOrigin: string, asked: string): boolean {
  const url = URL.parse(asked);
  return (
    url !== null &&
    url.origin === apiOrigin &&
    url.search === '' &&
    !asked.includes('#') &&
    ['/', '/mcp', '/mcp/', directoryPath].includes(url.pathname)
  );
}
