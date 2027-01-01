import { randomUUID } from 'crypto';
import { ProcessOutcome, ToolNotInstalledError, runProcess } from '../utils/process.js';
import { ContainerImage } from './languages.js';

const MEMORY_LIMIT = '1g';
const CPU_LIMIT = '2';
const PROCESS_LIMIT = '256';
const SCRATCH_SIZE = '512m';
const DOCKER_TIMEOUT_MS = 15000;
const STARTUP_ALLOWANCE_MS = 30000;
const UNPRIVILEGED_ID = 65534;

export type SandboxStatus = 'exit' | 'compile_failed' | 'timeout' | 'out_of_memory' | 'killed';

export interface SandboxJob {
  image: ContainerImage;
  language: string;
  fileName: string;
  code: string;
  compile?: string[];
  run: string[];
  compileTimeout: number;
  runTimeout: number;
  sourceDir?: string;
}

export interface SandboxOutcome {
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
finish() { printf '\\n%s:%s:%s\\n' '${marker}' "$1" "$(( ($(now) - started) * 10 ))" >&2; exit "$2"; }
killed() {
  if grep -qs '^oom_kill [1-9]' /sys/fs/cgroup/memory.events; then finish out_of_memory 137; fi
  if [ "$(( ($(now) - started) * 10 ))" -ge ${job.runTimeout} ]; then finish timeout 137; fi
  finish killed 137
}
set -e
${job.sourceDir ? 'cp -R /src/. .' : ''}
cat >${quote(job.fileName)}
started=$(now)
set +e
${job.compile ? `${limited(job.compile, job.compileTimeout)} || finish compile_failed 1\nstarted=$(now)` : ''}
${limited(job.run, job.runTimeout)}
code=$?
if [ "$code" -eq 137 ]; then killed; fi
finish exit "$code"
`;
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
    await this.acquire();
    try {
      return await this.runContainer(job);
    } finally {
      this.release();
    }
  }

  private async runContainer(job: SandboxJob): Promise<SandboxOutcome> {
    const marker = randomUUID();
    const name = `proofrun-${marker}`;
    const args = [
      'run', '--rm', '--interactive', '--init', '--pull', 'never',
      '--name', name,
      '--label', 'proofrun=sandbox',
      '--network', 'none',
      '--read-only',
      '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges',
      '--user', userIds(),
      '--memory', MEMORY_LIMIT, '--memory-swap', MEMORY_LIMIT,
      '--cpus', CPU_LIMIT,
      '--pids-limit', PROCESS_LIMIT,
      '--tmpfs', `/work:rw,exec,nosuid,nodev,mode=1777,size=${SCRATCH_SIZE}`,
      '--tmpfs', `/tmp:rw,exec,nosuid,nodev,mode=1777,size=${SCRATCH_SIZE}`,
      '--workdir', '/work',
      '--env', 'HOME=/tmp',
      '--entrypoint', 'sh',
      ...(job.sourceDir ? ['--mount', `type=bind,${mountField('src', job.sourceDir)},dst=/src,readonly`] : []),
      job.image.name,
      '-c', buildScript(job, marker)
    ];
    const compileTimeout = job.compile ? job.compileTimeout : 0;
    const outcome = await docker(args, compileTimeout + job.runTimeout + STARTUP_ALLOWANCE_MS, job.code);

    const markerStart = outcome.stderr.lastIndexOf(`\n${marker}:`);
    if (markerStart === -1) {
      await docker(['rm', '--force', name], DOCKER_TIMEOUT_MS);
      throw new Error(outcome.timedOut
        ? 'The container did not finish in time and was removed'
        : `The container could not run: ${outcome.stderr.trim() || `exit code ${outcome.exitCode}`}`);
    }
    const [status, elapsed] = outcome.stderr.slice(markerStart + marker.length + 2).split('\n', 1)[0].split(':');
    return {
      status: status as SandboxStatus,
      exitCode: outcome.exitCode ?? 1,
      stdout: outcome.stdout,
      stderr: outcome.stderr.slice(0, markerStart),
      executionTime: Number(elapsed)
    };
  }

  private async requireImage(image: ContainerImage, language: string): Promise<void> {
    if (this.availableImages.has(image.name)) return;
    if (!await imageExists(image.name)) {
      throw new Error(`The container image for ${language} is not installed. Run 'proofrun-mcp setup ${language}' in a terminal, then try again.`);
    }
    this.availableImages.add(image.name);
  }

  private async acquire(): Promise<void> {
    if (this.running < this.maxConcurrent) {
      this.running += 1;
      return;
    }
    await new Promise<void>(resolve => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running -= 1;
  }
}

async function docker(args: string[], timeout: number, input?: string): Promise<ProcessOutcome> {
  try {
    return await runProcess('docker', args, { timeout, input });
  } catch (error) {
    if (error instanceof ToolNotInstalledError) {
      throw new Error('Docker is required to run code, and the docker command was not found. Install Docker, then try again.');
    }
    throw error;
  }
}

export async function imageExists(name: string): Promise<boolean> {
  const outcome = await docker(['image', 'inspect', '--format', '{{.Id}}', name], DOCKER_TIMEOUT_MS);
  if (outcome.exitCode === 0) return true;
  if (/no such image/i.test(outcome.stderr)) return false;
  throw new Error(`Docker is not responding: ${outcome.stderr.trim() || 'timed out'}`);
}
