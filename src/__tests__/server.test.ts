import { ChildProcessWithoutNullStreams, spawn, spawnSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { getLanguage } from '../core/languages';

const SERVER = path.resolve('src/server.ts');
const NODE_ARGS = ['--import', 'tsx'];

const nodeImage = getLanguage('javascript').image.name;
const dockerIt = spawnSync('docker', ['image', 'inspect', nodeImage]).status === 0 ? it : it.skip;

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
    const text: string = result.content[0].text;
    if (result.isError) return { isError: true, text };
    expect(JSON.parse(text)).toEqual(result.structuredContent);
    return { isError: false, body: result.structuredContent };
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

  dockerIt('runs tests, reports failures and records metrics', async () => {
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
  }, 20000);

  it('reports tool failures as errors', async () => {
    expect(await call('submit_code', {
      files: [{ path: '../../escaped.txt', content: 'x' }]
    })).toEqual({ isError: true, text: expect.stringContaining('must stay inside') });
    expect(await call('get_results', { submissionId: 'missing' }))
      .toEqual({ isError: true, text: expect.stringContaining('Submission not found') });
  });

  it.each([
    ['submit_code', {}],
    ['submit_code', { files: [{ path: 7, content: 'x' }] }],
    ['run_tests', { submissionId: 'x', testCases: [] }],
    ['run_tests', { submissionId: 'x', testCases: [{ name: 'a', testCode: '', language: 'python', timeout: -1 }] }],
    ['validate_code', { code: 'x' }]
  ])('rejects invalid arguments for %s', async (name, args) => {
    expect(await call(name, args)).toEqual({ isError: true, text: expect.stringMatching(/invalid/i) });
  });

  it('describes the inputs and outputs of every tool', async () => {
    const { result } = await request('tools/list');
    expect(result.tools).toHaveLength(9);
    for (const tool of result.tools) {
      expect(tool.inputSchema.required.length).toBeGreaterThan(0);
      expect(tool.outputSchema.type).toBe('object');
    }
  });

  it('serves every prompt it lists', async () => {
    const { result } = await request('prompts/list');
    expect(result.prompts.length).toBeGreaterThan(0);
    for (const prompt of result.prompts) {
      const response = await request('prompts/get', { name: prompt.name, arguments: { code: 'let marker;', path: '/project', prd: 'let marker;' } });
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

  const goImage = getLanguage('go').image.name;
  (spawnSync('docker', ['image', 'inspect', goImage]).status === 0 ? it : it.skip)('verifies requirements against a real project run', async () => {
    const project = path.join(workspace, 'project');
    await fs.outputFile(path.join(project, 'go.mod'), 'module example\n\ngo 1.25\n');
    await fs.outputFile(path.join(project, 'a_test.go'), [
      'package example', 'import "testing"',
      'func TestSaved(t *testing.T) {}', 'func TestLogged(t *testing.T) { t.Fatal("not logged") }'
    ].join('\n'));
    const prd = '# Shop\n## Backend\n- Orders must be saved\n- Refunds must be logged\n- Totals must be rounded';

    const { body: { runId } } = await call('run_project', { path: project });
    const { body: run } = await call('get_project_run', { runId, includeTests: true });
    expect(run.tests.all.map((test: { name: string }) => test.name)).toEqual(['TestSaved', 'TestLogged']);

    const { body: listed } = await call('verify_requirements', { prd, runIds: [runId] });
    expect(listed.requirementSummary).toEqual({ total: 3, verified: 0, failed: 0, notVerified: 3 });
    const [saved, logged] = listed.requirements;
    const { body: report } = await call('verify_requirements', {
      prd,
      runIds: [runId],
      evidence: [
        { requirementId: saved.id, tests: [{ name: 'TestSaved' }] },
        { requirementId: logged.id, tests: [{ name: 'TestLogged' }] }
      ]
    });
    expect(report.requirements.map((r: { status: string }) => r.status)).toEqual(['verified', 'failed', 'not_verified']);
  }, 90000);

  it('writes only protocol messages to stdout', () => {
    expect(strayLines).toEqual([]);
  });

  it.each([
    [['bogus'], {}, 'Unknown command: bogus'],
    [['setup', 'cobol'], {}, 'Unsupported language: cobol'],
    [[], { MCP_TIMEOUT: 'soon' }, 'MCP_TIMEOUT must be']
  ])('exits with a clear message for %j %j', (args, env, message) => {
    const { status, stderr } = spawnSync(process.execPath, [...NODE_ARGS, SERVER, ...args], {
      env: { ...process.env, ...env },
      input: '',
      encoding: 'utf8',
      timeout: 15000
    });
    expect(status).toBe(1);
    expect(stderr).toContain(message);
  }, 20000);
});
