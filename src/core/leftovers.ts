import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Logger } from '../utils/logger.js';
import { EXPIRY_LABEL, OWNER_LABEL, ownerId } from './owner.js';
import { docker } from './sandbox.js';

const FOLDER_PREFIX = 'proofrun-';
const OWNER_PATTERN = /^(\d+)@(.+)$/;

export const ownFolder = (workspaceDir: string) => path.join(path.resolve(workspaceDir), FOLDER_PREFIX + ownerId);

export function isAbandoned(owner: string): boolean {
  const [, pid, host] = OWNER_PATTERN.exec(owner) ?? [];
  if (!pid || host !== os.hostname()) return false;
  try {
    process.kill(Number(pid), 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

async function removeFolders(workspaceDir: string): Promise<void> {
  if (!await fs.pathExists(workspaceDir)) return;
  for (const name of await fs.readdir(workspaceDir)) {
    if (name.startsWith(FOLDER_PREFIX) && isAbandoned(name.slice(FOLDER_PREFIX.length))) {
      await fs.remove(path.join(workspaceDir, name));
    }
  }
}

async function requireDocker(args: string[]): Promise<string> {
  const outcome = await docker(args);
  if (outcome.exitCode !== 0) throw new Error(outcome.stderr.trim() || 'Docker timed out');
  return outcome.stdout;
}

async function removeContainers(): Promise<void> {
  const listing = await requireDocker([
    'ps', '--all', '--filter', `label=${OWNER_LABEL}`, '--format', `{{.Names}}\t{{.Label "${OWNER_LABEL}"}}`
  ]);
  for (const line of listing.split('\n').filter(Boolean)) {
    const [name, owner] = line.split('\t');
    if (isAbandoned(owner)) await docker(['rm', '--force', name]);
  }
}

async function removeVolumes(): Promise<void> {
  const listing = await requireDocker([
    'volume', 'ls', '--filter', `label=${EXPIRY_LABEL}`,
    '--format', `{{.Name}}\t{{.Label "${EXPIRY_LABEL}"}}\t{{.Label "${OWNER_LABEL}"}}`
  ]);
  for (const line of listing.split('\n').filter(Boolean)) {
    const [name, expires, owner] = line.split('\t');
    if (Number(expires) < Date.now() || isAbandoned(owner)) await docker(['volume', 'rm', name]);
  }
}

export async function removeLeftovers(workspaceDir: string, logger: Logger): Promise<void> {
  try {
    await removeFolders(workspaceDir);
    await removeContainers();
    await removeVolumes();
  } catch (error) {
    logger.warn('Leftovers from earlier servers could not be removed', { error: String(error) });
  }
}
