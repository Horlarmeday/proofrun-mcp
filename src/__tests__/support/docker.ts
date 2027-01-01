import { spawnSync } from 'child_process';
import { getLanguage } from '../../core/languages';

const required = process.env.PROOFRUN_REQUIRE_IMAGES === '1';
const succeeds = (args: string[]) => spawnSync('docker', args, { stdio: 'ignore' }).status === 0;

export const itWithDocker = required || succeeds(['--version']) ? it : it.skip;

export const itWith = (language: string) =>
  required || succeeds(['image', 'inspect', getLanguage(language).image.name]) ? it : it.skip;
