import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { itWith } from './support/docker';
import { ServerProcess, containersOf, until, volumesOf } from './support/server-process';

describe('Cancelling and cleaning up', () => {
  const servers: ServerProcess[] = [];
  let root: string;
  let workspace: string;

  const startServer = () => {
    const server = new ServerProcess(workspace);
    servers.push(server);
    return server;
  };
  const project = async (name: string, test: string) => {
    const folder = path.join(root, name);
    await fs.outputFile(path.join(folder, 'package.json'), JSON.stringify({ scripts: { test } }));
    return folder;
  };
  const submit = async (server: ServerProcess) => (await server.call('submit_code', {
    files: [{ path: 'a.js', content: '1' }]
  }).result).structuredContent.submissionId;
  const folders = () => fs.existsSync(workspace) ? fs.readdirSync(workspace) : [];
  const startSlowRun = async (server: ServerProcess, token = 'slow') => {
    const request = server.call('run_project', { path: await project('slow', 'sleep 60') }, token);
    await until(() => server.progress.some(({ message }) => /^Running npm.* test$/.test(message)));
    await until(() => containersOf(server.owner).length > 0);
    return request;
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofrun-lifecycle-'));
    workspace = path.join(root, 'workspace');
  });
  afterEach(async () => {
    for (const server of servers.splice(0)) {
      server.child.kill();
      await server.exited;
    }
    await fs.remove(root);
  });

  itWith('javascript')('cancels the run when the run_project request is cancelled', async () => {
    const server = startServer();
    const { id } = await startSlowRun(server);
    expect(volumesOf(server.owner)).toHaveLength(1);
    server.cancelRequest(id);
    await until(() => containersOf(server.owner).length + volumesOf(server.owner).length === 0, 8000);
  }, 60000);

  itWith('javascript')('keeps the run when only get_project_run is cancelled, and stops it with cancel_project_run', async () => {
    const server = startServer();
    await startSlowRun(server);
    const runId = volumesOf(server.owner)[0].replace('proofrun-', '');

    const { id } = server.call('get_project_run', { runId }, 'waiting');
    await until(() => server.progress.some(({ progressToken }) => progressToken === 'waiting'));
    server.cancelRequest(id);
    await new Promise(resolve => setTimeout(resolve, 1500));
    expect(containersOf(server.owner)).toHaveLength(1);

    const { structuredContent } = await server.call('cancel_project_run', { runId }).result;
    expect(structuredContent).toMatchObject({ status: 'cancelled', success: false });
    expect(structuredContent.steps.map((step: { status: string }) => step.status)).toEqual(['passed', 'skipped']);
    expect([containersOf(server.owner), volumesOf(server.owner)]).toEqual([[], []]);
  }, 60000);

  itWith('cpp')('stops the container when validate_code is cancelled', async () => {
    const server = startServer();
    const slowToCompile = [
      'constexpr long spin(long n) { long t = 0; for (long i = 0; i < 200000; ++i) t += i % (n + 1); return t; }',
      ...Array.from({ length: 40 }, (_, n) => `static_assert(spin(${n}) >= 0);`)
    ].join('\n');
    const { id } = server.call('validate_code', { code: slowToCompile, language: 'cpp' });
    await until(() => containersOf(server.owner).length > 0);
    server.cancelRequest(id);
    await until(() => containersOf(server.owner).length === 0, 1500);
  }, 30000);

  itWith('javascript')('stops test containers when run_tests is cancelled, and keeps no results', async () => {
    const server = startServer();
    const submissionId = await submit(server);
    const { id } = server.call('run_tests', {
      submissionId,
      testCases: [{ name: 'slow', language: 'javascript', testCode: 'setTimeout(() => {}, 60000)', timeout: 60000 }]
    });
    await until(() => containersOf(server.owner).length > 0);
    server.cancelRequest(id);
    await until(() => containersOf(server.owner).length === 0, 8000);
    expect((await server.call('get_results', { submissionId }).result).structuredContent.results).toEqual([]);
  }, 60000);

  itWith('javascript')('reports progress only when asked', async () => {
    const server = startServer();
    const submissionId = await submit(server);
    const testCases = ['a', 'b', 'c'].map(name => ({ name, language: 'javascript', testCode: '' }));
    await server.call('run_tests', { submissionId, testCases }).result;
    expect(server.progress).toEqual([]);

    await server.call('run_tests', { submissionId, testCases }, 'tests').result;
    expect(server.progress.map(({ progressToken, progress, total }) => [progressToken, progress, total]))
      .toEqual([['tests', 1, 3], ['tests', 2, 3], ['tests', 3, 3]]);

    await server.call('run_project', { path: await project('quick', 'exit 0') }, 'project').result;
    expect(server.progress.slice(3).map(({ progress, total }) => [progress, total])).toEqual([[0, 2], [1, 2]]);
  }, 60000);

  itWith('javascript').each([
    ['the client closes stdin', (server: ServerProcess) => { server.child.stdin.end(); }],
    ['SIGTERM arrives twice', (server: ServerProcess) => {
      server.child.kill('SIGTERM');
      setTimeout(() => server.child.kill('SIGTERM'), 50);
    }],
    ['Ctrl-C reaches the whole process group', (server: ServerProcess) => { process.kill(-server.child.pid!, 'SIGINT'); }]
  ])('leaves nothing behind when %s', async (_name, stop) => {
    const server = startServer();
    await submit(server);
    expect(folders()).toHaveLength(1);
    await startSlowRun(server);
    const started = Date.now();
    stop(server);
    expect(await server.exited).toBe(0);
    expect(Date.now() - started).toBeLessThan(4000);
    expect([containersOf(server.owner), volumesOf(server.owner), folders()]).toEqual([[], [], []]);
  }, 60000);

  itWith('javascript')('removes what a crashed server left, but not what a running one uses', async () => {
    const [crashed, running] = [startServer(), startServer()];
    await Promise.all([submit(crashed), submit(running)]);
    await startSlowRun(crashed);
    await startSlowRun(running);
    crashed.child.kill('SIGKILL');
    await crashed.exited;
    expect([containersOf(crashed.owner).length, volumesOf(crashed.owner).length, folders().length]).toEqual([1, 1, 2]);

    const next = startServer();
    await next.call('run_project', { path: await project('quick', 'exit 0') }).result;
    expect([containersOf(crashed.owner), volumesOf(crashed.owner)]).toEqual([[], []]);
    expect(folders()).toEqual([`proofrun-${running.owner}`]);
    expect([containersOf(running.owner).length, volumesOf(running.owner).length]).toEqual([1, 1]);
  }, 90000);
});
