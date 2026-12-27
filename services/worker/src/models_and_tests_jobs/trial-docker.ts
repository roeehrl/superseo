/**
 * The machine of the trials over a Docker engine. Chapter 10 section 5.6.
 *
 * Each trial has a network of its own with no way out, and on it the container and the gateway. The container holds no
 * file of a project, no mount and no credential: in place of the agent's key it has a word that is good at the gateway
 * alone and for this trial. It runs as nobody in particular, with no capability, on memory that is gone with it.
 */
import { randomBytes } from 'node:crypto';
import type { Clock } from '@superseo/api-contract/primitives';
import { at, createDocker, type Docker, DockerError } from './docker.ts';
import {
  type Gateway,
  type GatewayDeps,
  type ModelSide,
  openGateway,
  type Protocol,
} from './trial-gateway.ts';
import type { TrialEnd, TrialEnding, TrialMachine, TrialWork } from './trial-machine.ts';
import { cut } from './trial-text.ts';

const minute = 60_000;
export const trialLimits = {
  install_ms: 10 * minute,
  agent_ms: 30 * minute,
  check_ms: 5 * minute,
} as const;
const mostOutput = 200_000;

/** The registries that a trial may install from. */
export const packageRegistries: readonly string[] = [
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'rubygems.org',
  'packagist.org',
  'repo.maven.apache.org',
  'repo1.maven.org',
  'api.nuget.org',
  'deb.debian.org',
  'security.debian.org',
  'archive.ubuntu.com',
  'security.ubuntu.com',
  'dl-cdn.alpinelinux.org',
  'formulae.brew.sh',
  'jsr.io',
];

interface Provider {
  readonly protocol: Protocol;
  readonly origin: string;
  /** What tells its agent to ask the gateway in place of the provider. */
  readonly pointedAt: (base: string) => {
    readonly env?: Readonly<Record<string, string>>;
    readonly file: { readonly path: string; readonly text: string };
  };
}
/**
 * Whose agents can be tried: by `key_of` of an agent. An agent that cannot be sent to another address would need the
 * real key in its container, and is not run.
 */
const providers: Readonly<Record<string, Provider>> = {
  anthropic: {
    protocol: 'anthropic',
    origin: 'https://api.anthropic.com',
    // code.claude.com/docs/en/env-vars
    pointedAt: (base) => ({
      env: { ANTHROPIC_BASE_URL: base, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' },
      // Before it reads a page it asks its provider about the site, which is not open here.
      file: { path: '.claude/settings.json', text: '{"skipWebFetchPreflight":true}' },
    }),
  },
  openai: {
    protocol: 'openai',
    origin: 'https://api.openai.com',
    // `openai_base_url` in the configuration of the user: learn.chatgpt.com/docs/config-file/config-advanced
    pointedAt: (base) => ({
      file: { path: '.codex/config.toml', text: `openai_base_url = ${JSON.stringify(`${base}/v1`)}\n` },
    }),
  },
};

export interface DockerTrialsOptions extends GatewayDeps {
  readonly clock: Clock;
  readonly docker: Docker | string;
  /**
   * The name of the container that this program runs in, which joins the network of each trial. Null where it runs on
   * the engine's own host, and is reached at the near end of the network.
   */
  readonly container: string | null;
  /** The keys of the agents, by whose they are in lower case: `anthropic`, `openai`. They are of the trials alone. */
  readonly keys: Readonly<Record<string, string>>;
  /** Where a provider is asked, for a test. */
  readonly origins?: Readonly<Record<string, string>>;
}

const hostsIn = (text: string): string[] =>
  [...text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(([, host = '']) => host.toLowerCase());

const home = '/trial';
const path = ['.local/bin', '.npm-global/bin', 'go/bin', '.cargo/bin', '.bun/bin', '.deno/bin']
  .map((folder) => `${home}/${folder}`)
  .concat(
    '/usr/local/sbin:/usr/local/bin:/usr/local/go/bin:/usr/local/cargo/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  )
  .join(':');

export function createDockerTrials(options: DockerTrialsOptions): TrialMachine {
  const { clock, keys, container: own, origins = {} } = options;
  const docker = typeof options.docker === 'string' ? createDocker(options.docker) : options.docker;

  const gone = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof DockerError) || error.status !== 404) throw error;
    }
  };
  /** Takes away the container and the network of a trial, whatever of them is there. */
  async function clear(name: string): Promise<void> {
    await gone(() => docker.call('DELETE', `/containers/${name}?force=true&v=true`));
    if (own !== null) {
      await gone(() =>
        docker.call('POST', `/networks/${name}/disconnect`, { Container: own, Force: true }),
      ).catch((error: unknown) => {
        // It never joined, which some versions of the engine call an error of their own.
        if (!(error instanceof DockerError)) throw error;
      });
    }
    await gone(() => docker.call('DELETE', `/networks/${name}`));
  }

  /** Makes the network, and answers the address on it at which this program is reached. */
  async function join(name: string): Promise<string> {
    await docker.call('POST', '/networks/create', {
      Name: name,
      Driver: 'bridge',
      Internal: true,
      // The engine's own host has no address on it either, except where that is where this program runs.
      ...(own === null ? {} : { Options: { 'com.docker.network.bridge.gateway_mode_ipv4': 'isolated' } }),
      Labels: { 'superseo.trial': name },
    });
    if (own !== null) await docker.call('POST', `/networks/${name}/connect`, { Container: own });
    const network = await docker.call('GET', `/networks/${name}`);
    if (own === null) {
      const configs = at(network, 'IPAM', 'Config');
      const near = Array.isArray(configs)
        ? configs.map((one) => at(one, 'Gateway')).find(Boolean)
        : undefined;
      if (typeof near !== 'string') throw new Error('The network of the trial has no near end');
      return near;
    }
    const id = String(at(await docker.call('GET', `/containers/${own}/json`), 'Id'));
    const address = at(network, 'Containers', id, 'IPv4Address');
    if (typeof address !== 'string') throw new Error(`${own} did not join the network of the trial`);
    return address.replace(/\/\d+$/, '');
  }

  async function ready(image: string, signal: AbortSignal): Promise<void> {
    try {
      await docker.pull(image, signal);
    } catch (error) {
      if (signal.aborted) throw error;
      // The registry is away, and an image of an earlier trial is as clean.
      await docker.call('GET', `/images/${image}/json`).catch(() => {
        throw error;
      });
    }
  }

  async function run(work: TrialWork, signal: AbortSignal): Promise<TrialEnd> {
    const { agent, trial_id, check_command } = work;
    const name = `superseo-trial-${trial_id}`;
    const began = clock.now().getTime();
    let output = '';
    const print = (text: string) => {
      output = `${output}${text}`.slice(-2 * mostOutput);
    };
    let gateway: Gateway | null = null;
    const end = (how: TrialEnding): TrialEnd => ({
      ...how,
      cost_micros: gateway?.spent() ?? 0,
      model: gateway?.model() ?? null,
      duration_ms: clock.now().getTime() - began,
      steps: gateway?.steps() ?? [],
      requests: gateway?.requests() ?? [],
      output: cut(output, mostOutput, 'end'),
    });

    const whose = agent.key_of.toLowerCase();
    const provider = providers[whose];
    const key = keys[whose];
    if (provider === undefined) {
      const why = `${agent.name} cannot be sent to the gateway that keeps its key, so it is not run.`;
      return end({ how: 'not_run', why });
    }
    if (key === undefined || key === '') {
      return end({ how: 'not_run', why: `The platform has no key of ${agent.key_of} for trials.` });
    }

    const word = randomBytes(24).toString('base64url');
    const stop = new AbortController();
    const any = AbortSignal.any([signal, stop.signal]);
    let limit: 'too_dear' | 'too_long' | null = null;
    const reach = (which: 'too_dear' | 'too_long') => {
      limit ??= which;
      stop.abort(new Error(which));
    };
    /** Runs a command, and gives up on it after a time. */
    async function within(
      ms: number,
      argv: readonly string[],
      env: Readonly<Record<string, string>>,
      show: (text: string) => void,
    ): Promise<number | 'too_long'> {
      const timer = new AbortController();
      let isLate = false;
      const late = new AbortController();
      clock.wait(ms, timer.signal).then(
        () => {
          isLate = true;
          late.abort(new Error('It took too long'));
        },
        () => undefined,
      );
      try {
        return await docker.exec(name, { argv, env }, show, AbortSignal.any([any, late.signal]));
      } catch (error) {
        if (isLate && !any.aborted) return 'too_long';
        throw error;
      } finally {
        timer.abort(new Error('It is over'));
      }
    }

    const attempt = async (): Promise<TrialEnding> => {
      await clear(name);
      await ready(agent.image, any);
      const address = await join(name);
      const model: ModelSide = {
        protocol: provider.protocol,
        origin: origins[whose] ?? provider.origin,
        key,
      };
      const open = [...work.hosts, ...packageRegistries];
      gateway = await openGateway(options, address, {
        word,
        hosts: [...open, ...hostsIn(agent.install)],
        model,
        most_micros: work.most_micros,
        costOf: work.costOf,
        spending: work.spending,
        tooDear: () => reach('too_dear'),
      });
      const origin = `http://${address}:${gateway.port}`;
      const proxy = `http://trial:${word}@${address}:${gateway.port}`;
      const { env = {}, file } = provider.pointedAt(`${origin}/model`);
      const surroundings: Record<string, string> = {
        HOME: home,
        PATH: path,
        CI: 'true',
        NPM_CONFIG_PREFIX: `${home}/.npm-global`,
        HTTP_PROXY: proxy,
        HTTPS_PROXY: proxy,
        http_proxy: proxy,
        https_proxy: proxy,
        NO_PROXY: `${address},localhost,127.0.0.1`,
        no_proxy: `${address},localhost,127.0.0.1`,
      };
      await docker.call(
        'POST',
        `/containers/create?name=${name}`,
        {
          Image: agent.image,
          Entrypoint: ['sleep'],
          Cmd: [
            String(Math.ceil((trialLimits.install_ms + trialLimits.agent_ms + trialLimits.check_ms) / 500)),
          ],
          User: '1000:1000',
          WorkingDir: `${home}/work`,
          Env: Object.entries(surroundings).map(([one, value]) => `${one}=${value}`),
          Labels: { 'superseo.trial': name },
          HostConfig: {
            NetworkMode: name,
            // No name is asked of the outside: that is a way out as well.
            Dns: ['127.0.0.1'],
            CapDrop: ['ALL'],
            SecurityOpt: ['no-new-privileges'],
            Init: true,
            Memory: 4 * 1024 ** 3,
            MemorySwap: 4 * 1024 ** 3,
            NanoCpus: 2_000_000_000,
            PidsLimit: 1024,
            Tmpfs: {
              [home]: 'rw,exec,uid=1000,gid=1000,mode=0755,size=2g',
              [`${home}/work`]: 'rw,exec,uid=1000,gid=1000,mode=0755,size=1g',
              '/tmp': 'rw,exec,mode=1777,size=1g',
            },
          },
        },
        any,
      );
      await docker.call('POST', `/containers/${name}/start`, undefined, any);

      const put = 'mkdir -p "$(dirname "$HOME/$FILE")" && printf %s "$TEXT" > "$HOME/$FILE"';
      const written = await within(minute, ['sh', '-c', put], { FILE: file.path, TEXT: file.text }, print);
      if (written !== 0) return { how: 'not_run', why: `${agent.name} could not be set up.` };
      if (agent.install !== '') {
        const code = await within(trialLimits.install_ms, ['sh', '-c', agent.install], {}, print);
        if (code !== 0) return { how: 'not_run', why: `${agent.name} could not be installed.` };
      }
      // From here it is the trial: only what the design opens to it.
      gateway.setHosts(open);
      output = '';
      const argv = agent.command.map((one) =>
        one === '{instruction}' ? work.instruction : one.replaceAll('{model}', work.model),
      );
      const code = await within(trialLimits.agent_ms, argv, { ...env, [agent.key_variable]: word }, print);
      if (code === 'too_long') return { how: 'too_long' };
      if (gateway.spent() === 0 && gateway.steps().length === 0) {
        const last = cut(output.trim().split('\n').at(-1) ?? '', 300);
        const why = `${agent.name} ended with ${code} before it asked its model anything${last === '' ? '.' : `: ${last}`}`;
        return { how: 'not_run', why };
      }
      if (check_command === null) return { how: 'done', check: null };
      let said = '';
      const checked = await within(trialLimits.check_ms, ['sh', '-c', check_command], {}, (text) => {
        said = `${said}${text}`.slice(-20_000);
      });
      return { how: 'done', check: { passed: checked === 0, output: cut(said, 10_000, 'end') } };
    };
    let how: TrialEnding;
    try {
      how = await attempt();
    } catch (error) {
      if (limit !== null) how = { how: limit };
      else if (signal.aborted) how = { how: 'interrupted' };
      else throw error;
    } finally {
      try {
        // The compiler does not see that `attempt` has set it.
        await (gateway as Gateway | null)?.close();
      } finally {
        await clear(name);
      }
    }
    // Only now is every call counted, the ones that were broken off as well.
    return end(how);
  }
  return { run };
}
