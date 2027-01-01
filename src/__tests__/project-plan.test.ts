import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { planProject } from '../core/project-plan';

describe('planProject', () => {
  let root: string;
  const plan = async (files: Record<string, string>) => {
    for (const [name, content] of Object.entries(files)) await fs.outputFile(path.join(root, name), content);
    const { ecosystem, steps } = await planProject(root);
    return { ecosystem, steps: steps.map(step => `${step.name}: ${step.command.join(' ')}`) };
  };
  const manifest = (scripts: object, extra: object = {}) => JSON.stringify({ scripts, ...extra });

  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofrun-plan-')); });
  afterEach(() => fs.remove(root));

  it('runs only the scripts a Node.js project defines', async () => {
    const { ecosystem, steps } = await plan({
      'package.json': manifest({ build: 'tsc', deploy: 'x', test: 'tsc && jest' }),
      'package-lock.json': '{}'
    });
    expect(ecosystem).toBe('node');
    expect(steps).toEqual([
      'install: npm ci --no-audit --no-fund',
      'build: npm run build',
      'test: npm run test -- --json --outputFile=/work/home/test-report'
    ]);
  });

  it('prefers the lockfile over the declared package manager', async () => {
    const files = { 'package.json': manifest({}, { packageManager: 'yarn@1.22.22' }) };
    expect((await plan(files)).steps).toEqual(['install: corepack yarn install']);
    expect((await plan({ 'package-lock.json': '{}' })).steps).toEqual(['install: npm ci --no-audit --no-fund']);
  });

  it('does not add reporter options to other runners or the npm placeholder', async () => {
    expect((await plan({ 'package.json': manifest({ test: 'jest && node check.js' }) })).steps[1]).toBe('test: npm run test');
    expect((await plan({ 'package.json': manifest({ test: 'echo "Error: no test specified" && exit 1' }) })).steps).toHaveLength(1);
  });

  it('installs Python requirements, extras and dependency groups', async () => {
    const { steps } = await plan({
      'requirements.txt': '',
      'pyproject.toml': '[project]\nname = "x"\n\n[project.optional-dependencies]\ntest = ["a"]\ndocs = ["b"]\n\n[dependency-groups]\ndev = ["c"]\n'
    });
    expect(steps[0]).toMatch(/pytest -r requirements\.txt -e \.\[test\] --group dev$/);
  });

  it('points to nested projects', async () => {
    await expect(plan({ 'web/package.json': '{}', 'api/go.mod': '', 'docs/a.md': '' })).rejects.toThrow(/one at a time: api, web\./);
  });
});
