import { spawn } from 'child_process';

const DEFAULT_MAX_OUTPUT = 1024 * 1024;
const TAIL_LENGTH = 4096;

export interface ProcessOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export class ToolNotInstalledError extends Error {
  constructor(command: string) {
    super(`'${command}' is not installed or not on PATH`);
    this.name = 'ToolNotInstalledError';
  }
}

class BoundedOutput {
  private head = '';
  private tail = '';
  private truncated = false;

  constructor(private limit: number) {}

  append(chunk: string): void {
    const room = this.limit - this.head.length;
    this.head += chunk.slice(0, room);
    const rest = chunk.slice(room);
    if (!rest) return;
    const combined = this.tail + rest;
    this.truncated ||= combined.length > TAIL_LENGTH;
    this.tail = combined.slice(-TAIL_LENGTH);
  }

  toString(): string {
    return this.head + (this.truncated ? '\n[output truncated]\n' : '') + this.tail;
  }
}

export function runProcess(
  command: string,
  args: string[],
  options: { timeout: number; input?: string; maxOutput?: number }
): Promise<ProcessOutcome> {
  return new Promise((resolve, reject) => {
    // ! detached, so that Ctrl-C reaches only the server, which still needs its docker commands to clean up
    const child = spawn(command, args, { stdio: 'pipe', env: process.env, detached: true });
    const limit = options.maxOutput ?? DEFAULT_MAX_OUTPUT;
    const stdout = new BoundedOutput(limit);
    const stderr = new BoundedOutput(limit);
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeout);

    child.stdout.setEncoding('utf8').on('data', chunk => stdout.append(chunk));
    child.stderr.setEncoding('utf8').on('data', chunk => stderr.append(chunk));

    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new ToolNotInstalledError(command) : error);
    });
    child.on('close', exitCode => {
      clearTimeout(timer);
      resolve({ exitCode, stdout: stdout.toString(), stderr: stderr.toString(), timedOut });
    });

    // ! a child that exits without reading stdin raises EPIPE, which its exit code already covers
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}
