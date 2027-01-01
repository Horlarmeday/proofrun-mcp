import { Sandbox } from '../core/sandbox';
import { itWithDocker } from './support/docker';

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
