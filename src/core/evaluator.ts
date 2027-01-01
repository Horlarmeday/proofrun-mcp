import fs from 'fs-extra';
import path from 'path';
import { randomUUID } from 'crypto';
import { CodeSubmission, ExecutionResult, TestCase, TestCaseInput, ServerConfig } from '../types/index.js';
import { Logger } from '../utils/logger.js';
import { getLanguage } from './languages.js';
import { Sandbox, SandboxOutcome } from './sandbox.js';
import { checkSnippet } from './syntax-checker.js';

export class CodeEvaluator {
  private submissions = new Map<string, CodeSubmission>();
  private results = new Map<string, ExecutionResult[]>();
  private workspaceDir: string;

  constructor(
    private config: ServerConfig,
    private logger: Logger,
    private sandbox = new Sandbox(config.maxConcurrentExecutions)
  ) {
    this.workspaceDir = path.resolve(config.workspaceDir);
  }

  async submitCode(submission: Pick<CodeSubmission, 'files' | 'metadata'>): Promise<CodeSubmission> {
    const id = randomUUID();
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
    const errors = await checkSnippet(code, language, this.sandbox);
    return { valid: errors.length === 0, errors };
  }

  async runTests(submissionId: string, testCases: TestCaseInput[]): Promise<ExecutionResult[]> {
    this.requireSubmission(submissionId);
    if (testCases.length === 0) {
      throw new Error('No test cases provided');
    }

    const submissionDir = path.join(this.workspaceDir, submissionId);
    this.logger.info('Running tests', { submissionId, testCount: testCases.length });

    const results = await Promise.all(testCases.map(testCase =>
      this.executeTest(submissionDir, { id: randomUUID(), ...testCase }, submissionId)
    ));

    this.results.set(submissionId, [...(this.results.get(submissionId) ?? []), ...results]);
    return results;
  }

  private async executeTest(sourceDir: string, testCase: TestCase, submissionId: string): Promise<ExecutionResult> {
    const id = randomUUID();
    const identity = { id, submissionId, testCaseId: testCase.id, testName: testCase.name };
    const timeout = testCase.timeout ?? this.config.executionTimeout;

    try {
      const language = getLanguage(testCase.language);
      const fileName = `test_${id.replaceAll('-', '_')}${language.extension}`;
      const outcome = await this.sandbox.run({
        image: language.image,
        language: testCase.language.toLowerCase(),
        fileName,
        code: testCase.testCode,
        compile: language.compile?.(fileName),
        run: language.run(fileName),
        compileTimeout: this.config.executionTimeout,
        runTimeout: timeout,
        sourceDir
      });
      const success = outcome.phase === 'run' && outcome.status === 'exit' && outcome.exitCode === 0;

      return {
        ...identity,
        success,
        output: outcome.stdout,
        error: success ? undefined : this.describeFailure(outcome, timeout),
        stderr: outcome.stderr || undefined,
        exitCode: outcome.exitCode,
        executionTime: outcome.executionTime,
        timestamp: new Date()
      };
    } catch (error) {
      return {
        ...identity,
        success: false,
        output: '',
        error: error instanceof Error ? error.message : String(error),
        executionTime: 0,
        timestamp: new Date()
      };
    }
  }

  private describeFailure(outcome: SandboxOutcome, timeout: number): string {
    if (outcome.phase === 'compile') {
      switch (outcome.status) {
        case 'timeout': return `Compilation timed out after ${this.config.executionTimeout}ms. Set MCP_TIMEOUT to allow more time.`;
        case 'out_of_memory': return 'Compilation stopped: the memory limit was exceeded';
        default: return `Compilation failed: ${outcome.stderr || outcome.status}`;
      }
    }
    switch (outcome.status) {
      case 'timeout': return `Timed out after ${timeout}ms`;
      case 'out_of_memory': return 'Stopped: the memory limit was exceeded';
      case 'killed': return 'The process was killed';
      case 'exit': return outcome.stderr || `Exited with code ${outcome.exitCode}`;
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
