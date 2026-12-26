/** What stands where a part does not: it says so when it is used, and not before. */
import type { PortName, Ports } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

/** Nobody has built it. The server answers 501, as for an operation that nobody has built. */
export class UnbuiltPartError extends Error {
  readonly part: string;

  constructor(part: string) {
    super(`${part} is unbuilt`);
    this.name = 'UnbuiltPartError';
    this.part = part;
  }
}

/** A port whose every use throws. Looking whether it is a promise, or printing it, is no use. */
function throwing<Name extends PortName>(fault: () => Error): Ports<Trx>[Name] {
  return new Proxy({} as Ports<Trx>[Name] & object, {
    get(_, member) {
      if (typeof member === 'symbol' || member === 'then' || member === 'toJSON') return undefined;
      throw fault();
    },
  });
}

/** For a server of the release `development`: it starts without the parts that nobody has built. */
export const unbuiltPort = <Name extends PortName>(name: Name, file: string): Ports<Trx>[Name] =>
  throwing(() => new UnbuiltPartError(`The port ${name} (${file})`));

/** The admin server has no way to open a credential, so no call to a provider is made from it. */
export const notOnAdmin = <Name extends PortName>(name: Name): Ports<Trx>[Name] =>
  throwing(() => new Error(`The admin server has no ${name}: a job of the worker makes the call`));
