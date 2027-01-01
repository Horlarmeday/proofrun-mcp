import { createRequire } from 'module';
import path from 'path';
import { pathToFileURL } from 'url';

export interface Command {
  command: string;
  args: string[];
}

export interface ExecutionPlan {
  compile?: Command;
  run: Command;
}

interface Language {
  extension: string;
  plan: (source: string, binary: string) => ExecutionPlan;
}

const tsxLoader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

const compiled = (command: string, args: (source: string, binary: string) => string[]) =>
  (source: string, binary: string): ExecutionPlan => ({
    compile: { command, args: args(source, binary) },
    run: { command: binary, args: [] }
  });

const LANGUAGES: Record<string, Language> = {
  javascript: {
    extension: '.js',
    plan: source => ({ run: { command: process.execPath, args: [source] } })
  },
  typescript: {
    extension: '.ts',
    plan: source => ({ run: { command: process.execPath, args: ['--import', tsxLoader, source] } })
  },
  python: {
    extension: '.py',
    plan: source => ({ run: { command: 'python3', args: [source] } })
  },
  java: {
    extension: '.java',
    plan: source => ({ run: { command: 'java', args: ['--class-path', path.dirname(source), source] } })
  },
  go: {
    extension: '.go',
    plan: source => ({ run: { command: 'go', args: ['run', source] } })
  },
  rust: {
    extension: '.rs',
    plan: compiled('rustc', (source, binary) => ['--edition', '2021', '-o', binary, source])
  },
  cpp: {
    extension: '.cpp',
    plan: compiled('g++', (source, binary) => ['-o', binary, source])
  },
  c: {
    extension: '.c',
    plan: compiled('gcc', (source, binary) => ['-o', binary, source, '-lm'])
  }
};

export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGES);

export function getLanguage(name: string): Language {
  const key = name.toLowerCase();
  if (!Object.hasOwn(LANGUAGES, key)) {
    throw new Error(`Unsupported language: ${name}. Supported: ${SUPPORTED_LANGUAGES.join(', ')}`);
  }
  return LANGUAGES[key];
}
