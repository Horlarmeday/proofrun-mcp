import { spawnSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { ProjectRunner, RunOptions, StepResult, runSucceeded } from '../core/project-runner';
import { Sandbox } from '../core/sandbox';
import { Logger } from '../utils/logger';
import { itWith } from './support/docker';

const PROBE = `
const fs = require('node:fs');
const installing = process.argv[2] === 'install';
const finish = online => {
  const isolated = !fs.existsSync('.env') && fs.readFileSync('src/value.txt', 'utf8') === 'original';
  if (installing) fs.writeFileSync('installed.txt', 'yes');
  process.exit(online === installing && isolated && fs.existsSync('installed.txt') ? 0 : 1);
};
const socket = require('node:net').connect({ host: 'registry.npmjs.org', port: 443, timeout: 8000 });
socket.on('connect', () => finish(true));
socket.on('error', () => finish(false));
socket.on('timeout', () => finish(false));
`;

describe('ProjectRunner', () => {
  const runner = new ProjectRunner(new Sandbox(3), new Logger('error'), path.join(os.tmpdir(), 'proofrun-no-workspace'));
  let root: string;

  const run = async (files: Record<string, string>, options?: RunOptions) => {
    for (const [name, content] of Object.entries(files)) await fs.outputFile(path.join(root, name), content);
    return runner.wait(await runner.start(root, options), 90000);
  };
  const volumes = (runId: string) =>
    spawnSync('docker', ['volume', 'ls', '-q', '--filter', `name=${runId}`], { encoding: 'utf8' }).stdout.trim();

  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofrun-project-')); });
  afterEach(() => fs.remove(root));

  itWith('javascript')('is online only while installing, withholds secrets and leaves the folder alone', async () => {
    const files = {
      'package.json': JSON.stringify({ scripts: { postinstall: 'node probe.js install', test: 'node probe.js test' } }),
      'probe.js': PROBE,
      'src/value.txt': 'original',
      '.env': 'SECRET=1'
    };
    const result = await run(files);
    expect(result.steps.map(step => [step.name, step.status])).toEqual([['install', 'passed'], ['test', 'passed']]);
    expect(result).toMatchObject({ status: 'finished', withheldFiles: ['.env'], tests: null });
    expect((await fs.readdir(root)).sort()).toEqual(['.env', 'package.json', 'probe.js', 'src']);
    expect(volumes(result.runId)).toBe('');
  }, 100000);

  itWith('javascript')('skips later steps when install fails', async () => {
    const result = await run({
      'package.json': JSON.stringify({ scripts: { preinstall: 'echo broken-install && exit 3', test: 'node -e 1' } })
    });
    expect(result.steps.map(step => [step.name, step.status])).toEqual([['install', 'failed'], ['test', 'skipped']]);
    expect(result.steps[0].output).toContain('broken-install');
    expect(volumes(result.runId)).toBe('');
  }, 100000);

  itWith('javascript')('turns the network on for the build only when asked, and explains network failures', async () => {
    const lookup = "node -e \"require('node:dns').lookup('registry.npmjs.org', e => { if (e) { console.error(e.code); process.exit(1); } })\"";
    const files = { 'package.json': JSON.stringify({ scripts: { build: lookup, test: lookup } }) };
    const summary = ({ steps }: { steps: StepResult[] }) => steps.map(step => [step.name, step.status]);

    const offline = await run(files);
    expect(summary(offline)).toEqual([['install', 'passed'], ['build', 'failed'], ['test', 'failed']]);
    expect(offline.steps[1].note).toContain('allowBuildNetwork');

    const online = await run(files, { allowBuildNetwork: true });
    expect(summary(online)).toEqual([['install', 'passed'], ['build', 'passed'], ['test', 'failed']]);
    expect(online.steps[1].note).toBeUndefined();
    expect(online.steps[2].note).toContain('always off');
  }, 100000);

  itWith('javascript')('gives placeholder variables to every step except install', async () => {
    const expectValue = (value: string) =>
      `node -e "process.exit(String(process.env.DATABASE_URL) === '${value}' ? 0 : 1)"`;
    const result = await run({
      'package.json': JSON.stringify({
        scripts: { postinstall: expectValue('undefined'), build: expectValue('fake=1 a'), test: expectValue('fake=1 a') }
      })
    }, { env: { DATABASE_URL: 'fake=1 a' } });
    expect(result.steps.map(step => [step.name, step.status])).toEqual([
      ['install', 'passed'], ['build', 'passed'], ['test', 'passed']
    ]);
    expect(result.placeholderEnv).toEqual(['DATABASE_URL']);
  }, 100000);

  itWith('javascript')('rejects variables that would change the sandbox', async () => {
    const files = { 'package.json': '{}' };
    await expect(run(files, { env: { HOME: '/x' } })).rejects.toThrow('HOME is set by the sandbox');
    await expect(run(files, { env: { PATH: '/x' } })).rejects.toThrow('PATH is set by the sandbox');
    await expect(run(files, { env: { 'A-B': '1' } })).rejects.toThrow('Invalid environment variable name');
  });

  itWith('go')('reports each Go test', async () => {
    const result = await run({
      'go.mod': 'module example\n\ngo 1.25\n',
      'a.go': 'package example\n\nfunc Add(a, b int) int { return a + b }\n',
      'a_test.go': 'package example\n\nimport "testing"\n\nfunc TestAdd(t *testing.T) {\n\tif Add(1, 2) != 3 {\n\t\tt.Fatal()\n\t}\n}\n\nfunc TestWrong(t *testing.T) { t.Fatal("bad value") }\n'
    });
    expect(result.steps.map(step => step.status)).toEqual(['passed', 'passed', 'passed', 'failed']);
    expect(result.tests?.map(test => [test.name, test.status])).toEqual([['TestAdd', 'passed'], ['TestWrong', 'failed']]);
    expect(result.tests?.[1].message).toContain('bad value');
  }, 100000);

  itWith('javascript')('cancels a run and leaves a finished one unchanged', async () => {
    await fs.outputFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'sleep 60', test: 'exit 0' } }));
    const runId = await runner.start(root);
    while (runner.get(runId).steps.length === 0) await runner.wait(runId, 100);
    expect((await runner.wait(runId, 90000, { signal: AbortSignal.abort() })).status).toBe('running');

    runner.cancel(runId);
    const result = await runner.wait(runId, 10000);
    expect(result.status).toBe('cancelled');
    expect(runSucceeded(result)).toBe(false);
    expect(result.steps.map(step => [step.name, step.status])).toEqual([
      ['install', 'passed'], ['build', 'skipped'], ['test', 'skipped']
    ]);
    expect(volumes(runId)).toBe('');

    const finished = await run({ 'package.json': JSON.stringify({ scripts: { test: 'exit 0' } }) });
    runner.cancel(finished.runId);
    expect((await runner.wait(finished.runId, 1000)).status).toBe('finished');
  }, 100000);

  it('rejects unusable paths and unknown runs', async () => {
    await expect(runner.start('relative/path')).rejects.toThrow('must be absolute');
    await expect(runner.start(path.join(root, 'missing'))).rejects.toThrow('does not exist');
    await expect(runner.start(root)).rejects.toThrow('No supported project');
    expect(() => runner.cancel('missing')).toThrow('Project run not found');
    await expect(runner.wait('missing', 1)).rejects.toThrow('Project run not found');
  });
});
