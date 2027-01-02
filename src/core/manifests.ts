import path from 'path';
import { parse as parseToml } from 'smol-toml';
import { ProjectFile } from '../types/project.js';
import { Logger } from '../utils/logger.js';

export type Ecosystem = 'node' | 'python' | 'go' | 'java';

export interface Manifest {
  directory: string;
  ecosystem: Ecosystem;
  dependencies: Set<string>;
  packageJson?: Record<string, unknown>;
}

type Contents = Omit<Manifest, 'directory' | 'ecosystem'>;
type Format = { file: RegExp; ecosystem: Ecosystem; parse: (content: string) => Contents };

const NOT_THE_PROJECT = /(^|\/)(node_modules|vendor|tests?|__tests__|fixtures|__fixtures__|examples?|samples?|docs)\//;

export const isProjectSource = (file: string): boolean => !NOT_THE_PROJECT.test(file);

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

function parsePackageJson(content: string): Contents {
  const packageJson = record(JSON.parse(content.replace(/^\uFEFF/, '')));
  const optionalPeers = record(packageJson.peerDependenciesMeta);
  const peers = Object.keys(record(packageJson.peerDependencies)).filter(name => !record(optionalPeers[name]).optional);
  const groups = ['dependencies', 'devDependencies', 'optionalDependencies'];
  const names = groups.flatMap(group => Object.keys(record(packageJson[group])));
  return { dependencies: new Set([...names, ...peers]), packageJson };
}

const pythonName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

function pythonRequirements(lines: string[]): string[] {
  return lines.flatMap(line => {
    const match = line.replace(/(^|\s)#.*$/, '').match(/^\s*([a-z0-9][\w.-]*)\s*(?:[[(<>=!~;@,\\]|$)/i);
    return match ? [pythonName(match[1])] : [];
  });
}

function parsePyproject(content: string): Contents {
  const document = record(parseToml(content));
  const project = record(document.project);
  const poetry = record(record(document.tool).poetry);
  const listed = [
    project.dependencies,
    ...Object.values(record(project['optional-dependencies'])),
    ...Object.values(record(document['dependency-groups']))
  ].flatMap(strings);
  const poetryTables = [
    poetry.dependencies,
    poetry['dev-dependencies'],
    ...Object.values(record(poetry.group)).map(group => record(group).dependencies)
  ];
  const poetryNames = poetryTables.flatMap(table => Object.keys(record(table))).map(pythonName);
  return { dependencies: new Set([...pythonRequirements(listed), ...poetryNames]) };
}

function parseGoMod(content: string): Contents {
  const direct = content.split(/\r?\n/)
    .filter(line => !/\/\/\s*indirect\b/.test(line))
    .map(line => line.replace(/\/\/.*$/, '').trim());
  const names: string[] = [];
  let inRequire = false;
  for (const line of direct) {
    if (/^require\s*\($/.test(line)) inRequire = true;
    else if (line === ')') inRequire = false;
    else {
      const match = line.match(inRequire ? /^(\S+)\s+v\S+/ : /^require\s+(\S+)\s+v\S+/);
      if (match) names.push(match[1].replace(/\/v\d+$/, ''));
    }
  }
  return { dependencies: new Set(names) };
}

function parsePom(content: string): Contents {
  const used = content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(dependencyManagement|exclusions)>[\s\S]*?<\/\1>/g, '');
  const names = Array.from(used.matchAll(/<(dependency|parent)>([\s\S]*?)<\/\1>/g), ([, , body]) =>
    ['groupId', 'artifactId'].map(tag => body.match(new RegExp(`<${tag}>\\s*([^<\\s]+)\\s*</${tag}>`))?.[1] ?? '').join(':'));
  return { dependencies: new Set(names) };
}

function parseGradle(content: string): Contents {
  const code = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const coordinates = Array.from(code.matchAll(/["']([\w.-]+:[\w.-]+)(?::[^"'\n]*)?["']/g), match => match[1]);
  const named = Array.from(
    code.matchAll(/group\s*[:=]\s*["']([\w.-]+)["']\s*,\s*name\s*[:=]\s*["']([\w.-]+)["']/g),
    match => `${match[1]}:${match[2]}`
  );
  const plugins = Array.from(code.matchAll(/\bid\s*\(?\s*["']([\w.-]+)["']/g), match => match[1]);
  return { dependencies: new Set([...coordinates, ...named, ...plugins]) };
}

const FORMATS: Format[] = [
  { file: /(^|\/)package\.json$/, ecosystem: 'node', parse: parsePackageJson },
  {
    file: /(^|\/)(requirements\/[^/]+|requirements[\w.-]*|[\w-]+-requirements)\.txt$/,
    ecosystem: 'python',
    parse: content => ({ dependencies: new Set(pythonRequirements(content.split(/\r?\n/))) })
  },
  { file: /(^|\/)pyproject\.toml$/, ecosystem: 'python', parse: parsePyproject },
  { file: /(^|\/)go\.mod$/, ecosystem: 'go', parse: parseGoMod },
  { file: /(^|\/)pom\.xml$/, ecosystem: 'java', parse: parsePom },
  { file: /(^|\/)build\.gradle(\.kts)?$/, ecosystem: 'java', parse: parseGradle }
];

function directoryOf(file: string): string {
  const directory = path.posix.dirname(file).replace(/(^|\/)requirements$/, '');
  return directory === '.' ? '' : directory;
}

export function readManifests(files: ProjectFile[], logger: Logger): Manifest[] {
  const manifests: Manifest[] = [];
  for (const file of files) {
    const format = FORMATS.find(candidate => candidate.file.test(file.path));
    if (!format || !isProjectSource(file.path)) continue;
    let contents: Contents = { dependencies: new Set() };
    try {
      contents = format.parse(file.content);
    } catch (error) {
      logger.warn(`Failed to parse ${file.path}`, error);
    }
    manifests.push({ directory: directoryOf(file.path), ecosystem: format.ecosystem, ...contents });
  }
  return manifests;
}
