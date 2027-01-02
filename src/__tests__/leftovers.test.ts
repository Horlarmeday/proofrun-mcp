import { spawnSync } from 'child_process';
import os from 'os';
import { isAbandoned } from '../core/leftovers';
import { ownerId } from '../core/owner';

describe('isAbandoned', () => {
  const deadPid = spawnSync(process.execPath, ['-e', '']).pid;

  it('is true only for a dead process on this host', () => {
    expect(isAbandoned(`${deadPid}@${os.hostname()}`)).toBe(true);
    expect(isAbandoned(ownerId)).toBe(false);
    expect(isAbandoned(`1@${os.hostname()}`)).toBe(false);
  });

  it('is false when the owner cannot be checked', () => {
    expect(isAbandoned(`${deadPid}@another-host`)).toBe(false);
    expect(isAbandoned('')).toBe(false);
    expect(isAbandoned('not-an-owner')).toBe(false);
  });
});
