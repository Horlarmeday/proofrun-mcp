import { ChildProcessWithoutNullStreams, spawn, spawnSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

const SERVER = path.resolve('src/server.ts');
const NODE_ARGS = ['--import', 'tsx'];

describe('MCP server over stdio', () => {
  let child: ChildProcessWithoutNullStreams;
  let workspace: string;
  let nextId = 0;
  let buffer = '';
  const strayLines: string[] = [];
  const pending = new Map<number, (message: any) => void>();

  const request = (method: string, params: object = {}): Promise<any> => new Promise(resolve => {
    const id = ++nextId;
    pending.set(id, resolve);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name: string, args: object) => {
    const { result } = await request('tools/call', { name, arguments: args });
    return { isError: result.isError, body: JSON.parse(result.content[0].text) };
  };

  beforeAll(async () => {
    workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-server-test-'));
    const link = path.join(workspace, 'proofrun-mcp.ts');
    await fs.symlink(SERVER, link);
    child = spawn(process.execPath, [...NODE_ARGS, link], {
      env: { ...process.env, MCP_WORKSPACE: path.join(workspace, 'runs'), MCP_LOG_LEVEL: 'debug' },
      stdio: 'pipe'
    });
    child.stderr.resume();
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        try {
          const message = JSON.parse(line);
          pending.get(message.id)?.(message);
        } catch {
          strayLines.push(line);
        }
      }
    });
    const { result } = await request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'test', version: '1.0.0' }
    });
    expect(result.serverInfo.name).toBe('proofrun-mcp');
  }, 20000);

  afterAll(async () => {
    child.kill();
    await fs.remove(workspace);
  });

  it('runs tests, reports failures and records metrics', async () => {
    const { body: submission } = await call('submit_code', {
      files: [{ path: 'subtract.js', content: 'module.exports = (a, b) => a - b;', language: 'javascript' }]
    });
    const testCase = (expected: number) => ({
      name: `expects ${expected}`,
      language: 'javascript',
      testCode: `require('node:assert').equal(require('./subtract')(3, 1), ${expected})`
    });
    const { body } = await call('run_tests', {
      submissionId: submission.submissionId,
      testCases: [testCase(2), testCase(4)]
    });
    expect(body.success).toBe(false);
    expect(body.summary).toEqual({ total: 2, passed: 1, failed: 1 });

    const { body: results } = await call('get_results', { submissionId: submission.submissionId });
    expect(results.results).toHaveLength(2);
    expect(results.metrics.successRate).toBe(0.5);
  });

  it('reports tool failures as errors', async () => {
    expect(await call('submit_code', {
      files: [{ path: '../../escaped.txt', content: 'x', language: 'text' }]
    })).toMatchObject({ isError: true, body: { success: false, error: expect.stringContaining('must stay inside') } });
    expect(await call('get_results', { submissionId: 'missing' })).toMatchObject({ isError: true });
    expect((await request('tools/call', { name: 'nope', arguments: {} })).error.code).toBe(-32601);
  });

  it('serves every prompt it lists', async () => {
    const { result } = await request('prompts/list');
    expect(result.prompts.length).toBeGreaterThan(0);
    for (const prompt of result.prompts) {
      const response = await request('prompts/get', { name: prompt.name, arguments: { code: 'let marker;' } });
      expect(response.result.messages[0].content.text).toContain('let marker;');
    }
    expect((await request('prompts/get', { name: 'code_review', arguments: {} })).error.code).toBe(-32602);
  });

  it('does not score requirements it cannot verify', async () => {
    const { body } = await call('evaluate_fullstack_project', {
      files: [{ path: 'backend/server.js', content: 'broken {{{', language: 'javascript' }],
      prd: '# Shop\n## Backend\n- GET /api/orders must return orders'
    });
    expect(body.requirementSummary).toEqual({ total: 1, verified: 0, failed: 0, notVerified: 1 });
    expect(body.syntax.problems).toHaveLength(1);
  });

  it('writes only protocol messages to stdout', () => {
    expect(strayLines).toEqual([]);
  });

  it('refuses to start when a container sandbox is requested', () => {
    const { status, stderr } = spawnSync(process.execPath, [...NODE_ARGS, SERVER], {
      env: { ...process.env, MCP_ENABLE_DOCKER: 'true' },
      input: '',
      encoding: 'utf8',
      timeout: 15000
    });
    expect(status).toBe(1);
    expect(stderr).toContain('not supported yet');
  }, 20000);
});
