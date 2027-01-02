import { ChildProcessWithoutNullStreams, spawn, spawnSync } from 'child_process';
import os from 'os';
import path from 'path';

const SERVER = path.resolve('src/server.ts');

const lines = (args: string[]) =>
  spawnSync('docker', args, { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);

export const containersOf = (owner: string) => lines(['ps', '-aq', '--filter', `label=proofrun.owner=${owner}`]);
export const volumesOf = (owner: string) => lines(['volume', 'ls', '-q', '--filter', `label=proofrun.owner=${owner}`]);

export async function until(condition: () => boolean, limitMs = 20000): Promise<void> {
  const deadline = Date.now() + limitMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('The condition was not met in time');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

export class ServerProcess {
  readonly child: ChildProcessWithoutNullStreams;
  readonly owner: string;
  readonly exited: Promise<number | null>;
  readonly progress: Array<{ progressToken: string; progress: number; total: number; message: string }> = [];
  private nextId = 0;
  private buffer = '';
  private pending = new Map<number, (message: any) => void>();

  constructor(workspace: string) {
    // ! detached, so that a test can send a signal to the whole process group, as Ctrl-C does
    this.child = spawn(process.execPath, ['--import', 'tsx', SERVER], {
      env: { ...process.env, MCP_WORKSPACE: workspace }, stdio: 'pipe', detached: true
    });
    this.owner = `${this.child.pid}@${os.hostname()}`;
    this.exited = new Promise(resolve => this.child.on('exit', resolve));
    this.child.stderr.resume();
    this.child.stdin.on('error', () => undefined);
    this.child.stdout.on('data', chunk => this.read(String(chunk)));
    this.send('initialize', {
      protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0.0' }
    });
  }

  private read(chunk: string): void {
    const parts = (this.buffer + chunk).split('\n');
    this.buffer = parts.pop() ?? '';
    for (const message of parts.map(part => JSON.parse(part))) {
      if (message.method === 'notifications/progress') this.progress.push(message.params);
      else this.pending.get(message.id)?.(message);
    }
  }

  send(method: string, params: object): { id: number; response: Promise<any> } {
    const id = ++this.nextId;
    const response = new Promise<any>(resolve => this.pending.set(id, resolve));
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return { id, response };
  }

  call(name: string, args: object, progressToken?: string) {
    const { id, response } = this.send('tools/call', {
      name, arguments: args, ...(progressToken && { _meta: { progressToken } })
    });
    return { id, result: response.then(message => message.result) };
  }

  cancelRequest(requestId: number): void {
    this.child.stdin.write(JSON.stringify({
      jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId, reason: 'test' }
    }) + '\n');
  }
}
