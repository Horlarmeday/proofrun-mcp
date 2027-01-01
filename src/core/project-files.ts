import fs from 'fs-extra';
import path from 'path';
import { ToolNotInstalledError, runProcess } from '../utils/process.js';

const MAX_PROJECT_BYTES = 1024 * 1024 * 1024;
const LIST_TIMEOUT_MS = 60000;
const GENERATED_DIRECTORIES = new Set([
  '.git', 'node_modules', '.venv', 'venv', '__pycache__', 'target', '.next', '.nuxt', 'coverage'
]);
const SECRET_NAMES = [
  /^\.env(\..+)?$/i, /\.(pem|key|p12|pfx|keystore|jks)$/i, /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^\.(netrc|pypirc|git-credentials)$/i, /^credentials(\.json)?$/i, /^service[-_]?account.*\.json$/i
];
const ENV_TEMPLATE = /^\.env\.(example|sample|template|dist)$/i;

export interface ProjectFiles {
  included: string[];
  withheld: string[];
}

async function listWithGit(root: string): Promise<string[] | null> {
  try {
    // ! core.fsmonitor can name a program in the repository's own config, which git would run on this machine
    const outcome = await runProcess(
      'git',
      ['-c', 'core.fsmonitor=false', '-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { timeout: LIST_TIMEOUT_MS, maxOutput: Infinity }
    );
    const files = outcome.stdout.split('\0').filter(Boolean);
    return outcome.exitCode === 0 && files.length > 0 ? Array.from(new Set(files)) : null;
  } catch (error) {
    if (error instanceof ToolNotInstalledError) return null;
    throw error;
  }
}

async function listByWalking(root: string, directory = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(path.join(root, directory), { withFileTypes: true })) {
    const relative = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!GENERATED_DIRECTORIES.has(entry.name)) files.push(...await listByWalking(root, relative));
    } else {
      files.push(relative);
    }
  }
  return files;
}

async function isSecret(root: string, file: string): Promise<boolean> {
  const name = path.posix.basename(file);
  if (ENV_TEMPLATE.test(name)) return false;
  if (name === '.npmrc' || name === '.yarnrc.yml') {
    return /auth|password/i.test(await fs.readFile(path.join(root, file), 'utf8'));
  }
  return SECRET_NAMES.some(pattern => pattern.test(name));
}

export async function listProjectFiles(root: string): Promise<ProjectFiles> {
  const candidates = await listWithGit(root) ?? await listByWalking(root);
  const result: ProjectFiles = { included: [], withheld: [] };
  let totalBytes = 0;

  for (const file of candidates) {
    const stats = await fs.lstat(path.join(root, file)).catch(() => null);
    if (!stats || !(stats.isFile() || stats.isSymbolicLink())) continue;
    if (await isSecret(root, file)) {
      result.withheld.push(file);
      continue;
    }
    totalBytes += stats.size;
    if (totalBytes > MAX_PROJECT_BYTES) {
      throw new Error('The project is larger than 1 GB, not counting files ignored by git');
    }
    result.included.push(file);
  }
  return result;
}
