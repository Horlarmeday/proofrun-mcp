import { randomUUID } from 'crypto';
import { ProcessOutcome, ToolNotInstalledError, runProcess } from '../utils/process.js';
import { ContainerImage } from './languages.js';
import { OWNER_LABEL, ownerId } from './owner.js';

const MEMORY_LIMIT = '1g';
const CPU_LIMIT = '2';
const PROCESS_LIMIT = '256';
const SCRATCH_OPTIONS = 'rw,exec,nosuid,nodev,mode=1777,size=512m';
const DOCKER_TIMEOUT_MS = 15000;
const STARTUP_ALLOWANCE_MS = 30000;
const REMOVE_RETRY_MS = 200;
const UNPRIVILEGED_ID = 65534;

export type SandboxPhase = 'compile' | 'run';
export type SandboxStatus = 'exit' | 'timeout' | 'out_of_memory' | 'killed';

export interface SandboxJob {
  image: ContainerImage;
  language: string;
  fileName?: string;
  code?: string;
  compile?: string[];
  run: string[];
  compileTimeout: number;
  runTimeout: number;
  sourceDir?: string;
  volume?: { name: string; path: string };
  workdir?: string;
  env?: Record<string, string>;
  network?: boolean;
  memory?: string;
  maxOutput?: number;
  signal?: AbortSignal;
}

export interface SandboxOutcome {
  phase: SandboxPhase;
  status: SandboxStatus;
  exitCode: number;
  stdout: string;
  stderr: string;
  executionTime: number;
}

const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;
const limited = (command: string[], timeoutMs: number) =>
  `timeout -s KILL ${Math.max(1, Math.ceil(timeoutMs / 1000))} ${command.map(quote).join(' ')} </dev/null`;

function buildScript(job: SandboxJob, marker: string): string {
  return `
now() { read -r up _ </proc/uptime; echo "\${up%.*}\${up#*.}"; }
finish() { printf '\\n%s:%s:%s:%s\\n' '${marker}' "$phase" "$1" "$(( ($(now) - started) * 10 ))" >&2; exit "$2"; }
killed() {
  if grep -qs '^oom_kill [1-9]' /sys/fs/cgroup/memory.events; then finish out_of_memory 137; fi
  if [ "$(( ($(now) - started) * 10 ))" -ge "$limit" ]; then finish timeout 137; fi
  finish killed 137
}
set -e
${job.sourceDir && !job.volume ? 'cp -R /src/. .' : ''}
${job.fileName ? `cat >${quote(job.fileName)}` : ''}
started=$(now)
set +e
${job.compile ? `phase=compile
limit=${job.compileTimeout}
${limited(job.compile, job.compileTimeout)}
code=$?
if [ "$code" -eq 137 ]; then killed; fi
if [ "$code" -ne 0 ]; then finish exit "$code"; fi
started=$(now)` : ''}
phase=run
limit=${job.runTimeout}
${limited(job.run, job.runTimeout)}
code=$?
if [ "$code" -eq 137 ]; then killed; fi
finish exit "$code"
`;
}

export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Cancelled');
}

const mountField = (key: string, value: string) => `"${key}=${value.replaceAll('"', '""')}"`;

function userIds(): string {
  const uid = process.getuid?.() || UNPRIVILEGED_ID;
  const gid = process.getgid?.() || UNPRIVILEGED_ID;
  return `${uid}:${gid}`;
}

export class Sandbox {
  private running = 0;
  private waiting: Array<() => void> = [];
  private availableImages = new Set<string>();

  constructor(private maxConcurrent: number) {}

  async run(job: SandboxJob): Promise<SandboxOutcome> {
    await this.requireImage(job.image, job.language);
    await this.acquire(job.signal);
    try {
      throwIfCancelled(job.signal);
      return await this.runContainer(job);
    } finally {
      this.release();
    }
  }

  private async runContainer(job: SandboxJob): Promise<SandboxOutcome> {
    const marker = randomUUID();
    const name = `proofrun-${marker}`;
    const memory = job.memory ?? MEMORY_LIMIT;
    const work = job.volume
      ? ['--mount', `type=volume,src=${job.volume.name},dst=${job.volume.path}`]
      : ['--tmpfs', `/work:${SCRATCH_OPTIONS}`];
    const args = [
      'run', '--rm', '--interactive', '--init', '--pull', 'never',
      '--name', name,
      '--label', 'proofrun=sandbox',
      '--label', `${OWNER_LABEL}=${ownerId}`,
      '--network', job.network ? 'bridge' : 'none',
      '--read-only',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges',
      '--user', userIds(),
      '--memory', memory, '--memory-swap', memory,
      '--cpus', CPU_LIMIT,
      '--pids-limit', PROCESS_LIMIT,
      ...work,
      '--tmpfs', `/tmp:${SCRATCH_OPTIONS}`,
      '--workdir', job.workdir ?? '/work',
      ...Object.entries({ HOME: '/tmp', ...job.env }).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
      '--entrypoint', 'sh',
      ...(job.sourceDir ? ['--mount', `type=bind,${mountField('src', job.sourceDir)},dst=/src,readonly`] : []),
      job.image.name,
      '-c', buildScript(job, marker)
    ];
    const compileTimeout = job.compile ? job.compileTimeout : 0;
    const outcome = await this.removeWhenCancelled(
      name,
      docker(args, compileTimeout + job.runTimeout + STARTUP_ALLOWANCE_MS, job.code, job.maxOutput),
      job.signal
    );

    const markerStart = outcome.stderr.lastIndexOf(`\n${marker}:`);
    if (markerStart === -1) {
      await docker(['rm', '--force', name]);
      throw new Error(outcome.timedOut
        ? 'The container did not finish in time and was removed'
        : `The container could not run: ${outcome.stderr.trim() || `exit code ${outcome.exitCode}`}`);
    }
    const [phase, status, elapsed] = outcome.stderr.slice(markerStart + marker.length + 2).split('\n', 1)[0].split(':');
    return {
      phase: phase as SandboxPhase,
      status: status as SandboxStatus,
      exitCode: outcome.exitCode ?? 1,
      stdout: outcome.stdout,
      stderr: outcome.stderr.slice(0, markerStart),
      executionTime: Number(elapsed)
    };
  }

  private async removeWhenCancelled<T>(name: string, running: Promise<T>, signal?: AbortSignal): Promise<T> {
    let settled = false;
    let removal = Promise.resolve();
    const remove = async () => {
      // ! the container may not exist yet when the cancel arrives, so one attempt is not enough
      while (!settled) {
        await docker(['rm', '--force', name]).catch(() => undefined);
        if (!settled) await new Promise(resolve => setTimeout(resolve, REMOVE_RETRY_MS));
      }
    };
    const onAbort = () => { removal = remove(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await running;
    } finally {
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      await removal;
      throwIfCancelled(signal);
    }
  }

  async requireImage(image: ContainerImage, language: string): Promise<void> {
    if (this.availableImages.has(image.name)) return;
    if (!await imageExists(image.name)) {
      throw new Error(`The container image for ${language} is not installed. Run 'proofrun-mcp setup ${language}' in a terminal, then try again.`);
    }
    this.availableImages.add(image.name);
  }

  private async acquire(signal?: AbortSignal): Promise<void> {
    throwIfCancelled(signal);
    if (this.running < this.maxConcurrent) {
      this.running += 1;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        this.waiting = this.waiting.filter(entry => entry !== start);
        reject(new Error('Cancelled'));
      };
      const start = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      this.waiting.push(start);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running -= 1;
  }
}

export async function docker(
  args: string[],
  timeout = DOCKER_TIMEOUT_MS,
  input?: string,
  maxOutput?: number
): Promise<ProcessOutcome> {
  try {
    return await runProcess('docker', args, { timeout, input, maxOutput });
  } catch (error) {
    if (error instanceof ToolNotInstalledError) {
      throw new Error('Docker is required to run code, and the docker command was not found. Install Docker, then try again.');
    }
    throw error;
  }
}

export async function imageExists(name: string): Promise<boolean> {
  const outcome = await docker(['image', 'inspect', '--format', '{{.Id}}', name]);
  if (outcome.exitCode === 0) return true;
  if (/no such image/i.test(outcome.stderr)) return false;
  throw new Error(`Docker is not responding: ${outcome.stderr.trim() || 'timed out'}`);
}
