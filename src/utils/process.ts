import { spawn } from 'child_process';

const INHERITED_ENV = [
  'PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL',
  'SystemRoot', 'PATHEXT', 'COMSPEC', 'APPDATA', 'LOCALAPPDATA',
  'JAVA_HOME', 'GOROOT', 'GOPATH', 'GOCACHE', 'CARGO_HOME', 'RUSTUP_HOME'
];

export interface ProcessOutcome {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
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

export function childEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    INHERITED_ENV.filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]])
  );
}

export function runProcess(
  command: string,
  args: string[],
  options: { timeout: number; cwd?: string; input?: string }
): Promise<ProcessOutcome> {
  return new Promise((resolve, reject) => {
    const ownsProcessGroup = process.platform !== 'win32';
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: childEnvironment(),
      stdio: 'pipe',
      detached: ownsProcessGroup
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      if (ownsProcessGroup && child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch {
          // ! the group may already have exited, so fall back to the child itself
        }
      }
      child.kill('SIGKILL');
    }, options.timeout);

    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });

    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(error.code === 'ENOENT' ? new ToolNotInstalledError(command) : error);
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      if (stderr.includes('Unable to locate a Java Runtime')) {
        reject(new ToolNotInstalledError(command));
        return;
      }
      resolve({ exitCode, signal, stdout, stderr, timedOut });
    });

    // ! a child that exits without reading stdin raises EPIPE, which its exit code already covers
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}
