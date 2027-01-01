import fs from 'fs-extra';
import path from 'path';
import { TestReport, parseCargoOutput, parseGoEvents, parseJestReport, parsePytestReport } from './test-reports.js';

export const PROJECT_DIR = '/work/project';
export const HOME_DIR = '/work/home';
const REPORT = `${HOME_DIR}/test-report`;
const VENV = `${HOME_DIR}/venv`;

export type StepName = 'install' | 'build' | 'lint' | 'typecheck' | 'test';

export interface ProjectStep {
  name: StepName;
  command: string[];
}

export interface ProjectPlan {
  ecosystem: 'node' | 'python' | 'go' | 'rust';
  language: string;
  env: Record<string, string>;
  steps: ProjectStep[];
  readReport?: string[];
  parseReport?: (report: string) => TestReport;
}

const PYTEST_TO_JSON = `
import json, sys
import xml.etree.ElementTree as ET
cases = []
for case in ET.parse(sys.argv[1]).iter("testcase"):
    problem = case.find("failure")
    if problem is None:
        problem = case.find("error")
    status = "failed" if problem is not None else "skipped" if case.find("skipped") is not None else "passed"
    name = "::".join(filter(None, [case.get("classname"), case.get("name")]))
    cases.append({"name": name, "status": status, "message": (problem.text or problem.get("message")) if problem is not None else None})
print(json.dumps(cases))
`;

const read = (root: string, file: string) => fs.readFile(path.join(root, file), 'utf8');
const exists = (root: string, file: string) => fs.pathExists(path.join(root, file));

async function planNode(root: string): Promise<ProjectPlan> {
  const manifest = JSON.parse(await read(root, 'package.json'));
  const scripts: Record<string, string> = manifest.scripts ?? {};
  const declared = String(manifest.packageManager ?? '').split('@')[0];

  let manager = ['npm'];
  let install = ['npm', 'install', '--no-audit', '--no-fund'];
  if (await exists(root, 'package-lock.json') || await exists(root, 'npm-shrinkwrap.json')) {
    install = ['npm', 'ci', '--no-audit', '--no-fund'];
  } else if (await exists(root, 'pnpm-lock.yaml') || declared === 'pnpm') {
    manager = ['corepack', 'pnpm'];
    install = [...manager, 'install'];
  } else if (await exists(root, 'yarn.lock') || declared === 'yarn') {
    manager = ['corepack', 'yarn'];
    install = [...manager, 'install'];
  }

  const steps: ProjectStep[] = [{ name: 'install', command: install }];
  for (const name of ['build', 'lint', 'typecheck'] as const) {
    if (scripts[name]) steps.push({ name, command: [...manager, 'run', name] });
  }

  const testScript = scripts.test ?? '';
  const lastCommand = testScript.split(/&&|\|\||;|\|/).pop() ?? '';
  const reporter = /\bjest\b/.test(lastCommand)
    ? ['--json', `--outputFile=${REPORT}`]
    : /\bvitest\b/.test(lastCommand)
      ? ['--reporter=default', '--reporter=json', `--outputFile.json=${REPORT}`]
      : [];
  if (testScript && !testScript.includes('no test specified')) {
    const separator = reporter.length > 0 && manager[0] === 'npm' ? ['--'] : [];
    steps.push({ name: 'test', command: [...manager, 'run', 'test', ...separator, ...reporter] });
  }

  return {
    ecosystem: 'node',
    language: 'javascript',
    env: { COREPACK_ENABLE_DOWNLOAD_PROMPT: '0', NEXT_TELEMETRY_DISABLED: '1' },
    steps,
    ...(reporter.length > 0 ? { readReport: ['cat', REPORT], parseReport: parseJestReport } : {})
  };
}

function tomlKeys(content: string, table: string): string[] {
  const start = content.search(new RegExp(`^\\[${table.replace('.', '\\.')}\\]\\s*$`, 'm'));
  if (start === -1) return [];
  const body = content.slice(start).split('\n').slice(1).join('\n').split(/^\[[\w."-]+\]\s*$/m)[0];
  return Array.from(body.matchAll(/^([\w-]+)\s*=/gm), match => match[1]);
}

async function planPython(root: string): Promise<ProjectPlan> {
  const wanted = (names: string[]) => names.filter(name => /^(dev|develop|development|test|tests|testing)$/.test(name));
  const pipArguments: string[] = ['pytest'];
  for (const file of ['requirements.txt', 'requirements-dev.txt', 'requirements-test.txt', 'dev-requirements.txt']) {
    if (await exists(root, file)) pipArguments.push('-r', file);
  }
  const pyproject = await exists(root, 'pyproject.toml') ? await read(root, 'pyproject.toml') : '';
  if (/^\[(project|build-system)\]\s*$/m.test(pyproject) || await exists(root, 'setup.py')) {
    const extras = wanted(tomlKeys(pyproject, 'project.optional-dependencies'));
    pipArguments.push('-e', extras.length > 0 ? `.[${extras.join(',')}]` : '.');
  }
  for (const group of wanted(tomlKeys(pyproject, 'dependency-groups'))) {
    pipArguments.push('--group', group);
  }

  return {
    ecosystem: 'python',
    language: 'python',
    env: {
      PATH: `${VENV}/bin:/usr/local/bin:/usr/bin:/bin`,
      VIRTUAL_ENV: VENV,
      PIP_DISABLE_PIP_VERSION_CHECK: '1'
    },
    steps: [
      { name: 'install', command: ['sh', '-c', 'python3 -m venv "$VIRTUAL_ENV" && pip install "$@"', 'install', ...pipArguments] },
      { name: 'test', command: ['python', '-m', 'pytest', `--junitxml=${REPORT}`] }
    ],
    readReport: ['python', '-I', '-c', PYTEST_TO_JSON, REPORT],
    parseReport: parsePytestReport
  };
}

const planGo = (): ProjectPlan => ({
  ecosystem: 'go',
  language: 'go',
  env: { GOPATH: `${HOME_DIR}/go`, GOTOOLCHAIN: 'auto' },
  steps: [
    { name: 'install', command: ['go', 'mod', 'download'] },
    { name: 'build', command: ['go', 'build', './...'] },
    { name: 'lint', command: ['go', 'vet', './...'] },
    { name: 'test', command: ['sh', '-c', `go test -json ./... >${REPORT}`] }
  ],
  readReport: ['cat', REPORT],
  parseReport: parseGoEvents
});

const planRust = (): ProjectPlan => ({
  ecosystem: 'rust',
  language: 'rust',
  env: { CARGO_HOME: `${HOME_DIR}/cargo` },
  steps: [
    { name: 'install', command: ['cargo', 'fetch'] },
    { name: 'build', command: ['cargo', 'build', '--offline'] },
    { name: 'test', command: ['bash', '-o', 'pipefail', '-c', `cargo test --offline --no-fail-fast | tee ${REPORT}`] }
  ],
  readReport: ['cat', REPORT],
  parseReport: parseCargoOutput
});

const PLANNERS: Array<[string, (root: string) => Promise<ProjectPlan> | ProjectPlan]> = [
  ['package.json', planNode],
  ['pyproject.toml', planPython],
  ['requirements.txt', planPython],
  ['setup.py', planPython],
  ['go.mod', planGo],
  ['Cargo.toml', planRust]
];

export async function planProject(root: string): Promise<ProjectPlan> {
  for (const [manifest, plan] of PLANNERS) {
    if (await exists(root, manifest)) return plan(root);
  }

  const nested: string[] = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    for (const [manifest] of PLANNERS) {
      if (await exists(root, path.join(entry.name, manifest))) {
        nested.push(entry.name);
        break;
      }
    }
  }
  const hint = nested.length > 0 ? ` These subfolders are projects, so run them one at a time: ${nested.join(', ')}.` : '';
  throw new Error(`No supported project was found in ${root}. Expected one of: ${PLANNERS.map(([file]) => file).join(', ')}.${hint}`);
}
