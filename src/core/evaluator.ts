import fs from 'fs-extra';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { CodeSubmission, ExecutionResult, TestCase, TestCaseInput, ServerConfig } from '../types/index.js';
import { Logger } from '../utils/logger.js';
import { runProcess } from '../utils/process.js';
import { getLanguage } from './languages.js';
import { checkSnippet } from './syntax-checker.js';

export class CodeEvaluator {
  private submissions = new Map<string, CodeSubmission>();
  private results = new Map<string, ExecutionResult[]>();
  private workspaceDir: string;

  constructor(
    private config: ServerConfig,
    private logger: Logger
  ) {
    this.workspaceDir = path.resolve(config.workspaceDir);
  }

  async submitCode(submission: Pick<CodeSubmission, 'files' | 'metadata'>): Promise<CodeSubmission> {
    const id = uuidv4();
    const submissionDir = path.join(this.workspaceDir, id);
    const targets = submission.files.map(file => ({
      target: this.resolveInside(submissionDir, file.path),
      content: file.content
    }));

    await fs.ensureDir(submissionDir);
    for (const { target, content } of targets) {
      await fs.outputFile(target, content);
    }

    const codeSubmission: CodeSubmission = {
      id,
      files: submission.files,
      metadata: submission.metadata,
      timestamp: new Date()
    };
    this.submissions.set(id, codeSubmission);
    this.logger.info('Code submitted', { id, fileCount: submission.files.length });
    return codeSubmission;
  }

  async validateCode(code: string, language: string): Promise<{ valid: boolean; errors: string[] }> {
    const errors = await checkSnippet(code, language);
    return { valid: errors.length === 0, errors };
  }

  async runTests(submissionId: string, testCases: TestCaseInput[]): Promise<ExecutionResult[]> {
    this.requireSubmission(submissionId);
    if (testCases.length === 0) {
      throw new Error('No test cases provided');
    }

    const submissionDir = path.join(this.workspaceDir, submissionId);
    this.logger.info('Running tests', { submissionId, testCount: testCases.length });

    const results: ExecutionResult[] = [];
    for (const testCase of testCases) {
      results.push(await this.executeTest(submissionDir, { id: uuidv4(), ...testCase }, submissionId));
    }

    this.results.set(submissionId, [...(this.results.get(submissionId) ?? []), ...results]);
    return results;
  }

  private async executeTest(directory: string, testCase: TestCase, submissionId: string): Promise<ExecutionResult> {
    const id = uuidv4();
    const startTime = Date.now();
    const baseName = `test_${id.replaceAll('-', '_')}`;
    const binary = path.join(directory, process.platform === 'win32' ? `${baseName}.exe` : `${baseName}.bin`);
    let source: string | undefined;

    const finish = (result: Pick<ExecutionResult, 'success' | 'output' | 'error' | 'stderr' | 'exitCode'>): ExecutionResult => ({
      id,
      submissionId,
      testCaseId: testCase.id,
      testName: testCase.name,
      executionTime: Date.now() - startTime,
      timestamp: new Date(),
      ...result
    });

    try {
      const language = getLanguage(testCase.language);
      source = path.join(directory, `${baseName}${language.extension}`);
      await fs.writeFile(source, testCase.testCode);
      const plan = language.plan(source, binary);

      if (plan.compile) {
        const compiled = await runProcess(plan.compile.command, plan.compile.args, {
          cwd: directory,
          timeout: this.config.executionTimeout
        });
        if (compiled.exitCode !== 0) {
          const reason = compiled.timedOut ? 'timed out' : compiled.stderr || `exit code ${compiled.exitCode}`;
          return finish({
            success: false,
            output: compiled.stdout,
            error: `Compilation failed: ${reason}`,
            exitCode: compiled.exitCode ?? undefined
          });
        }
      }

      const timeout = testCase.timeout || this.config.executionTimeout;
      const outcome = await runProcess(plan.run.command, plan.run.args, { cwd: directory, timeout });
      const success = outcome.exitCode === 0 && !outcome.timedOut;
      let error: string | undefined;
      if (outcome.timedOut) error = `Timed out after ${timeout}ms`;
      else if (outcome.signal) error = `Process killed by signal: ${outcome.signal}`;
      else if (!success) error = outcome.stderr || `Exited with code ${outcome.exitCode}`;

      return finish({
        success,
        output: outcome.stdout,
        error,
        stderr: outcome.stderr || undefined,
        exitCode: outcome.exitCode ?? undefined
      });
    } catch (error) {
      return finish({
        success: false,
        output: '',
        error: error instanceof Error ? error.message : String(error)
      });
    } finally {
      await Promise.all([source, binary].map(file => file && fs.remove(file)));
    }
  }

  private resolveInside(directory: string, filePath: string): string {
    const target = path.resolve(directory, filePath);
    const relative = path.relative(directory, target);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error(`File path must stay inside the submission directory: ${filePath}`);
    }
    return target;
  }

  private requireSubmission(submissionId: string): void {
    if (!this.submissions.has(submissionId)) {
      throw new Error(`Submission not found: ${submissionId}`);
    }
  }

  getSubmissions(): CodeSubmission[] {
    return Array.from(this.submissions.values());
  }

  getResults(submissionId: string): ExecutionResult[] {
    this.requireSubmission(submissionId);
    return this.results.get(submissionId) ?? [];
  }

  getAllResults(): Record<string, ExecutionResult[]> {
    return Object.fromEntries(this.results);
  }

  async cleanup(): Promise<void> {
    try {
      await fs.remove(this.workspaceDir);
      this.logger.info('Workspace cleaned up', { dir: this.workspaceDir });
    } catch (error) {
      this.logger.error('Failed to cleanup workspace', error);
    }
  }
}
