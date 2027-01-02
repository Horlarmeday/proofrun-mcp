import { Sandbox } from '../core/sandbox';
import { getLanguage } from '../core/languages';
import { ownerId } from '../core/owner';
import { itWith, itWithDocker } from './support/docker';
import { containersOf, until } from './support/server-process';

const job = {
  image: { name: 'proofrun-test-image-that-does-not-exist' },
  language: 'python',
  fileName: 'a.py',
  code: '',
  run: ['python3', 'a.py'],
  compileTimeout: 1000,
  runTimeout: 1000
};

describe('Sandbox setup problems', () => {
  const originalPath = process.env.PATH;
  const originalHost = process.env.DOCKER_HOST;

  afterEach(() => {
    process.env.PATH = originalPath;
    if (originalHost === undefined) delete process.env.DOCKER_HOST;
    else process.env.DOCKER_HOST = originalHost;
  });

  it('explains that Docker is missing', async () => {
    process.env.PATH = '/nonexistent';
    await expect(new Sandbox(1).run(job)).rejects.toThrow('Docker is required to run code');
  });

  itWithDocker('explains that Docker is not responding', async () => {
    process.env.DOCKER_HOST = 'unix:///nonexistent/docker.sock';
    await expect(new Sandbox(1).run(job)).rejects.toThrow('Docker is not responding');
  });
});

describe('Sandbox cancellation', () => {
  const slow = { ...job, image: getLanguage('javascript').image, language: 'javascript', run: ['sleep', '30'], runTimeout: 30000 };
  const quick = { ...slow, run: ['true'] };

  itWith('javascript')('removes a running container and gives its slot to the next job', async () => {
    const sandbox = new Sandbox(1);
    const controller = new AbortController();
    const cancelled = expect(sandbox.run({ ...slow, signal: controller.signal })).rejects.toThrow('Cancelled');
    const next = sandbox.run(quick);
    await until(() => containersOf(ownerId).length > 0);
    controller.abort();
    await cancelled;
    expect((await next).exitCode).toBe(0);
    expect(containersOf(ownerId)).toEqual([]);
  }, 30000);

  itWith('javascript')('leaves no container when cancelled at any point while starting', async () => {
    const sandbox = new Sandbox(5);
    await Promise.all([0, 20, 60, 120, 250].map(async delay => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), delay);
      await expect(sandbox.run({ ...slow, signal: controller.signal })).rejects.toThrow('Cancelled');
    }));
    expect(containersOf(ownerId)).toEqual([]);
  }, 30000);

  itWith('javascript')('drops a queued job without using its slot', async () => {
    const sandbox = new Sandbox(1);
    const first = new AbortController();
    const queued = new AbortController();
    const firstResult = expect(sandbox.run({ ...slow, signal: first.signal })).rejects.toThrow('Cancelled');
    await until(() => containersOf(ownerId).length > 0);
    const queuedResult = expect(sandbox.run({ ...slow, signal: queued.signal })).rejects.toThrow('Cancelled');
    const last = sandbox.run(quick);
    queued.abort();
    await queuedResult;
    expect(containersOf(ownerId)).toHaveLength(1);
    first.abort();
    await firstResult;
    expect((await last).exitCode).toBe(0);
  }, 30000);
});
