import { execFileSync } from 'child_process';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { listProjectFiles } from '../core/project-files';

describe('listProjectFiles', () => {
  let root: string;
  const write = (files: Record<string, string>) =>
    Promise.all(Object.entries(files).map(([name, content]) => fs.outputFile(path.join(root, name), content)));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { stdio: 'pipe' });

  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'proofrun-files-')); });
  afterEach(() => fs.remove(root));

  it('withholds secrets but keeps templates', async () => {
    await write({
      'a.js': '', '.env': '', '.env.local': '', '.env.example': '', 'keys/server.pem': '', 'id_ed25519': '',
      'credentials.json': '', '.npmrc': '//registry.npmjs.org/:_authToken=x', 'web/.npmrc': 'legacy-peer-deps=true'
    });
    const { included, withheld } = await listProjectFiles(root);
    expect(included.sort()).toEqual(['.env.example', 'a.js', 'web/.npmrc']);
    expect(withheld.sort()).toEqual(['.env', '.env.local', '.npmrc', 'credentials.json', 'id_ed25519', 'keys/server.pem']);
  });

  it('skips generated folders without git', async () => {
    await write({ 'src/a.js': '', 'node_modules/x/index.js': '', 'api/venv/b.py': '' });
    expect((await listProjectFiles(root)).included).toEqual(['src/a.js']);
  });

  it('follows git ignore rules and skips deleted files', async () => {
    await write({ '.gitignore': 'private/\n', 'private/notes.txt': '', 'gone.js': '', 'kept with space.js': '' });
    git('init', '-q');
    git('add', '.');
    await fs.remove(path.join(root, 'gone.js'));
    await write({ 'untracked.js': '' });
    expect((await listProjectFiles(root)).included.sort()).toEqual(['.gitignore', 'kept with space.js', 'untracked.js']);
  });

  it('does not run programs named in the repository configuration', async () => {
    const marker = path.join(os.tmpdir(), `${path.basename(root)}-marker`);
    await write({ 'a.js': '', 'hook.sh': `#!/bin/sh\ntouch '${marker}'\n` });
    await fs.chmod(path.join(root, 'hook.sh'), 0o755);
    git('init', '-q');
    git('add', '.');
    git('config', 'core.fsmonitor', path.join(root, 'hook.sh'));
    git('status');
    expect(await fs.pathExists(marker)).toBe(true);
    await fs.remove(marker);

    await listProjectFiles(root);
    expect(await fs.pathExists(marker)).toBe(false);
  });
});
