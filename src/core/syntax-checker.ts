import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import ts from 'typescript';
import { ProjectFile, SyntaxReport } from '../types/project.js';
import { ToolNotInstalledError, runProcess } from '../utils/process.js';
import { Command, getLanguage } from './languages.js';

const CHECK_TIMEOUT_MS = 30000;
const MAX_ERRORS_PER_FILE = 5;
const SCRIPT_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts']);
const COMMENTED_JSON = /^(ts|js)config(\..+)?\.json$/;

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
    input: JSON.stringify(sources)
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

function snippetCommand(language: string, code: string, directory: string): { file: string; check: Command } {
  const file = (name: string) => path.join(directory, name);
  switch (language) {
    case 'javascript': {
      const isModule = /^\s*(import\s*[\w{*'"]|export\s)/m.test(code);
      const source = file(isModule ? 'snippet.mjs' : 'snippet.cjs');
      return { file: source, check: { command: process.execPath, args: ['--check', source] } };
    }
    case 'java': {
      const publicType = code.match(/^\s*public\s+(?:(?:final|abstract|sealed|strictfp)\s+)*(?:class|interface|enum|record)\s+(\w+)/m);
      const source = file(`${publicType?.[1] ?? 'Snippet'}.java`);
      return { file: source, check: { command: 'javac', args: ['-proc:none', '-d', directory, source] } };
    }
    case 'go': {
      const source = file('snippet.go');
      return { file: source, check: { command: 'gofmt', args: ['-e', source] } };
    }
    case 'rust': {
      const source = file('snippet.rs');
      const crateType = /\bfn\s+main\s*\(/.test(code) ? 'bin' : 'lib';
      return {
        file: source,
        check: {
          command: 'rustc',
          args: ['--edition', '2021', '--crate-type', crateType, '--emit', 'metadata', '--out-dir', directory, source]
        }
      };
    }
    default: {
      const source = file(`snippet${getLanguage(language).extension}`);
      return { file: source, check: { command: language === 'c' ? 'gcc' : 'g++', args: ['-fsyntax-only', source] } };
    }
  }
}

export async function checkSnippet(code: string, languageName: string): Promise<string[]> {
  const language = languageName.toLowerCase();
  getLanguage(language);

  if (language === 'typescript') return checkScript('snippet.ts', code);
  if (language === 'python') return Array.from((await checkPython([code])).values());

  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-validate-'));
  try {
    const { file, check } = snippetCommand(language, code, directory);
    await fs.writeFile(file, code);
    const outcome = await runProcess(check.command, check.args, { timeout: CHECK_TIMEOUT_MS });
    if (outcome.timedOut) throw new Error(`Validation timed out after ${CHECK_TIMEOUT_MS}ms`);
    if (outcome.exitCode === 0) return [];
    const errors = outcome.stderr.split('\n').filter(line => line.trim());
    return errors.length > 0 ? errors : [`${check.command} exited with code ${outcome.exitCode}`];
  } finally {
    await fs.remove(directory);
  }
}
