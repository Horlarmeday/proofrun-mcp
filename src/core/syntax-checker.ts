import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import ts from 'typescript';
import { ProjectFile, SyntaxReport } from '../types/project.js';
import { ToolNotInstalledError, runProcess } from '../utils/process.js';
import { getLanguage } from './languages.js';
import { Sandbox } from './sandbox.js';

const CHECK_TIMEOUT_MS = 30000;
const MAX_ERRORS_PER_FILE = 5;
const SCRIPT_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const COMMENTED_JSON = /^(ts|js)config(\..+)?\.json$/;

const PUBLIC_JAVA_TYPE = /^\s*public\s+(?:(?:final|abstract|sealed|strictfp)\s+)*(?:class|interface|enum|record)\s+(\w+)/m;

const PYTHON_CHECK = `
import json, sys
problems = {}
for index, source in enumerate(json.load(sys.stdin)):
    try:
        compile(source, "<source>", "exec", dont_inherit=True)
    except (SyntaxError, ValueError) as error:
        problems[index] = f"line {getattr(error, 'lineno', None) or '?'}: {error}"
print(json.dumps(problems))
`;

async function checkPython(sources: string[]): Promise<Map<number, string>> {
  const outcome = await runProcess('python3', ['-I', '-W', 'ignore', '-c', PYTHON_CHECK], {
    timeout: CHECK_TIMEOUT_MS,
    input: JSON.stringify(sources),
    maxOutput: Infinity
  });
  if (outcome.exitCode !== 0) {
    throw new Error(`Python syntax check failed: ${outcome.stderr || 'timed out'}`);
  }
  const problems = JSON.parse(outcome.stdout) as Record<string, string>;
  return new Map(Object.entries(problems).map(([index, message]) => [Number(index), message]));
}

function checkScript(fileName: string, content: string): string[] {
  const { diagnostics = [] } = ts.transpileModule(content, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext
    }
  });
  return diagnostics.slice(0, MAX_ERRORS_PER_FILE).map(diagnostic => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ');
    if (!diagnostic.file || diagnostic.start === undefined) return message;
    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `line ${line + 1}: ${message}`;
  });
}

function checkJson(fileName: string, content: string): string[] {
  if (COMMENTED_JSON.test(fileName)) {
    const { error } = ts.parseConfigFileTextToJson(fileName, content);
    return error ? [ts.flattenDiagnosticMessageText(error.messageText, ' ')] : [];
  }
  try {
    JSON.parse(content);
    return [];
  } catch (error) {
    return [(error as Error).message];
  }
}

export async function checkProjectSyntax(files: ProjectFile[]): Promise<SyntaxReport> {
  const report: SyntaxReport = { checked: 0, problems: [], unchecked: [] };
  const pythonFiles: ProjectFile[] = [];

  const record = (filePath: string, errors: string[]) => {
    report.checked += 1;
    if (errors.length > 0) report.problems.push({ path: filePath, errors });
  };

  for (const file of files) {
    const name = path.posix.basename(file.path);
    const extension = path.posix.extname(name).toLowerCase();
    if (SCRIPT_EXTENSIONS.has(extension)) {
      record(file.path, checkScript(name, file.content));
    } else if (extension === '.json') {
      record(file.path, checkJson(name, file.content));
    } else if (extension === '.py') {
      pythonFiles.push(file);
    } else {
      report.unchecked.push(file.path);
    }
  }

  if (pythonFiles.length > 0) {
    try {
      const problems = await checkPython(pythonFiles.map(file => file.content));
      pythonFiles.forEach((file, index) => {
        const problem = problems.get(index);
        record(file.path, problem ? [problem] : []);
      });
    } catch (error) {
      if (!(error instanceof ToolNotInstalledError)) throw error;
      report.unchecked.push(...pythonFiles.map(file => file.path));
    }
  }

  return report;
}

async function checkJavaScript(code: string): Promise<string[]> {
  const isModule = /^\s*(import\s*[\w{*'"]|export\s)/m.test(code);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'proofrun-validate-'));
  try {
    const source = path.join(directory, isModule ? 'snippet.mjs' : 'snippet.cjs');
    await fs.writeFile(source, code);
    const outcome = await runProcess(process.execPath, ['--check', source], { timeout: CHECK_TIMEOUT_MS });
    return outcome.exitCode === 0 ? [] : nonEmptyLines(outcome.stderr, 'Syntax check failed');
  } finally {
    await fs.remove(directory);
  }
}

function nonEmptyLines(output: string, fallback: string): string[] {
  const lines = output.split('\n').filter(line => line.trim());
  return lines.length > 0 ? lines : [fallback];
}

export async function checkSnippet(
  code: string,
  languageName: string,
  sandbox: Sandbox,
  signal?: AbortSignal
): Promise<string[]> {
  const name = languageName.toLowerCase();
  const language = getLanguage(name);

  if (name === 'javascript') return checkJavaScript(code);
  if (name === 'typescript') return checkScript('snippet.ts', code);
  if (name === 'python') return Array.from((await checkPython([code])).values());
  if (!language.check) throw new Error(`Validation is not available for ${languageName}`);

  const publicType = name === 'java' ? code.match(PUBLIC_JAVA_TYPE)?.[1] : undefined;
  const fileName = `${publicType ?? 'snippet'}${language.extension}`;
  const outcome = await sandbox.run({
    image: language.image,
    language: name,
    fileName,
    code,
    run: language.check(fileName, code),
    compileTimeout: 0,
    runTimeout: CHECK_TIMEOUT_MS,
    signal
  });
  if (outcome.status !== 'exit') throw new Error(`Validation did not finish: ${outcome.status}`);
  return outcome.exitCode === 0 ? [] : nonEmptyLines(outcome.stderr, `Exited with code ${outcome.exitCode}`);
}
