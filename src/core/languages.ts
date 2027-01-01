export interface ContainerImage {
  name: string;
  dockerfile?: string;
}

export interface Language {
  extension: string;
  image: ContainerImage;
  compile?: (source: string) => string[];
  run: (source: string) => string[];
  check?: (source: string, code: string) => string[];
}

const BINARY = '/tmp/program';
const TSX_VERSION = '4.23.18';

const cToolchain: ContainerImage = {
  name: 'proofrun-gcc:trixie',
  dockerfile: [
    'FROM debian:trixie-slim',
    'RUN apt-get update && apt-get install -y --no-install-recommends g++ libc6-dev && rm -rf /var/lib/apt/lists/*'
  ].join('\n')
};

const LANGUAGES: Record<string, Language> = {
  javascript: {
    extension: '.js',
    image: { name: 'node:22-slim' },
    run: source => ['node', source]
  },
  typescript: {
    extension: '.ts',
    image: {
      name: `proofrun-typescript:tsx-${TSX_VERSION}`,
      dockerfile: `FROM node:22-slim\nRUN npm install --global tsx@${TSX_VERSION}`
    },
    run: source => ['tsx', source]
  },
  python: {
    extension: '.py',
    image: { name: 'python:3.13-slim' },
    run: source => ['python3', source]
  },
  java: {
    extension: '.java',
    image: { name: 'eclipse-temurin:21-jdk' },
    run: source => ['java', '--class-path', '.', source],
    check: source => ['javac', '-proc:none', '-d', '/tmp', source]
  },
  go: {
    extension: '.go',
    image: { name: 'golang:1.25' },
    compile: source => ['go', 'build', '-o', BINARY, source],
    run: () => [BINARY],
    check: source => ['gofmt', '-e', source]
  },
  rust: {
    extension: '.rs',
    image: { name: 'rust:1-slim' },
    compile: source => ['rustc', '--edition', '2021', '-o', BINARY, source],
    run: () => [BINARY],
    check: (source, code) => [
      'rustc', '--edition', '2021', '--crate-type', /\bfn\s+main\s*\(/.test(code) ? 'bin' : 'lib',
      '--emit', 'metadata', '--out-dir', '/tmp', source
    ]
  },
  cpp: {
    extension: '.cpp',
    image: cToolchain,
    compile: source => ['g++', '-o', BINARY, source],
    run: () => [BINARY],
    check: source => ['g++', '-fsyntax-only', source]
  },
  c: {
    extension: '.c',
    image: cToolchain,
    compile: source => ['gcc', '-o', BINARY, source, '-lm'],
    run: () => [BINARY],
    check: source => ['gcc', '-fsyntax-only', source]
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
