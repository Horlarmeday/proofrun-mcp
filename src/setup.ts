import { spawn } from 'child_process';
import { ContainerImage, SUPPORTED_LANGUAGES, getLanguage } from './core/languages.js';
import { imageExists } from './core/sandbox.js';

function install(image: ContainerImage): Promise<void> {
  const args = image.dockerfile ? ['build', '--tag', image.name, '-'] : ['pull', image.name];
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('close', code => code === 0
      ? resolve()
      : reject(new Error(`docker ${args[0]} failed for ${image.name}`)));
    child.stdin.on('error', () => undefined);
    child.stdin.end(image.dockerfile ?? '');
  });
}

export async function setup(requested: string[]): Promise<void> {
  const languages = requested.length > 0 ? requested : SUPPORTED_LANGUAGES;
  const images = new Map(languages.map(language => {
    const { image } = getLanguage(language);
    return [image.name, image] as const;
  }));
  for (const image of images.values()) {
    if (await imageExists(image.name)) {
      process.stdout.write(`${image.name} is already installed\n`);
    } else {
      process.stdout.write(`Installing ${image.name}\n`);
      await install(image);
    }
  }
}
