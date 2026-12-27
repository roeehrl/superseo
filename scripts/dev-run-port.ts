/**
 * Loaded before a program by dev-run.sh. In its container every program listens on 8080, and that number is
 * fixed in the program. Here several run on one machine, so this one opens the port of SUPERSEO_DEV_PORT
 * instead. The variable is taken away again: a program refuses to start with a variable it does not know.
 */
import { Server } from 'node:net';

const inContainer = 8080;
const wanted = Number(process.env.SUPERSEO_DEV_PORT);
delete process.env.SUPERSEO_DEV_PORT;

type Listen = (this: Server, ...args: unknown[]) => Server;
const listen = Server.prototype.listen as Listen;

function here(first: unknown): unknown {
  if (first === inContainer) return wanted;
  if (typeof first === 'object' && first !== null && 'port' in first && first.port === inContainer) {
    return { ...first, port: wanted };
  }
  return first;
}

if (Number.isInteger(wanted) && wanted > 0 && wanted !== inContainer) {
  const moved: Listen = function (first, ...rest) {
    return listen.call(this, here(first), ...rest);
  };
  Server.prototype.listen = moved as typeof Server.prototype.listen;
}
