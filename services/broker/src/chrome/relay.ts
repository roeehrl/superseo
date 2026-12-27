/**
 * The first process of a session's jail. The jail has no network at all, not even that of the machine, so the
 * browser talks to a port of the jail's own, and this hands each connection to the one socket that was laid into
 * the jail: that of the session's proxy (24 section 10, "Sessions kept apart").
 */

/** The port inside. Every jail has all ports for itself. */
export const relayPort = 3128;

/** It is sent into the jail as its text, so it uses nothing of this file and imports nothing. */
export function relay(port: string, socket: string, program: string, ...given: string[]): void {
  const net = process.getBuiltinModule('node:net');
  const { spawn } = process.getBuiltinModule('node:child_process');
  const server = net.createServer((client) => {
    const proxy = net.connect(socket);
    client.on('error', () => proxy.destroy());
    proxy.on('error', () => client.destroy());
    client.on('close', () => proxy.destroy());
    proxy.on('close', () => client.destroy());
    client.pipe(proxy).pipe(client);
  });
  server.listen(Number(port), '127.0.0.1', () => {
    // The two pipes that the browser is driven through are those of this process.
    const browser = spawn(program, given, { stdio: ['ignore', 'ignore', 'ignore', 3, 4] });
    browser.once('error', () => process.exit(1));
    browser.once('exit', (code) => process.exit(code ?? 1));
  });
  server.once('error', () => process.exit(1));
}

/** The command that starts it. `node` is the program that runs the broker itself. */
export const relayCommand = (node: string, socket: string, program: string, given: readonly string[]) => [
  ...[node, '--max-old-space-size=32', '-e', `(${relay})(...process.argv.slice(1))`, '--'],
  ...[String(relayPort), socket, program, ...given],
];
