import fs from 'fs-extra';
import path from 'path';
import { randomUUID } from 'crypto';
import { CodeSubmission, ExecutionResult, TestCase, TestCaseInput, ServerConfig } from '../types/index.js';
import { Logger } from '../utils/logger.js';
import { getLanguage } from './languages.js';
import { ownFolder, removeLeftovers } from './leftovers.js';
import { Sandbox, SandboxOutcome, throwIfCancelled } from './sandbox.js';
import { checkSnippet } from './syntax-checker.js';

export interface TestRunOptions {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number, message: string) => void;
}

export class CodeEvaluator {
  private submissions = new Map<string, CodeSubmission>();
  private results = new Map<string, ExecutionResult[]>();
  private ownDir: string;
  private pending = new Set<Promise<unknown>>();
  private sweep?: Promise<void>;
  private closed = false;

  constructor(
    private config: ServerConfig,
    private logger: Logger,
    private sandbox = new Sandbox(config.maxConcurrentExecutions)
  ) {
    this.ownDir = ownFolder(config.workspaceDir);
  }

  async submitCode(submission: Pick<CodeSubmission, 'files' | 'metadata'>): Promise<CodeSubmission> {
    this.sweep ??= this.track(() => removeLeftovers(this.config.workspaceDir, this.logger));
    return this.track(() => this.save(submission));
  }

  private async save(submission: Pick<CodeSubmission, 'files' | 'metadata'>): Promise<CodeSubmission> {
    const id = randomUUID();
    const submissionDir = path.join(this.ownDir, id);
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

  async validateCode(
    code: string,
    language: string,
    signal?: AbortSignal
  ): Promise<{ valid: boolean; errors: string[] }> {
    const errors = await this.track(() => checkSnippet(code, language, this.sandbox, signal));
    return { valid: errors.length === 0, errors };
  }

  async runTests(
    submissionId: string,
    testCases: TestCaseInput[],
    options: TestRunOptions = {}
  ): Promise<ExecutionResult[]> {
    this.requireSubmission(submissionId);
    if (testCases.length === 0) {
      throw new Error('No test cases provided');
    }

    const submissionDir = path.join(this.ownDir, submissionId);
    this.logger.info('Running tests', { submissionId, testCount: testCases.length });

    let completed = 0;
    const results = await this.track(() => Promise.all(testCases.map(async testCase => {
      const result = await this.executeTest(
        submissionDir, { id: randomUUID(), ...testCase }, submissionId, options.signal
      );
      completed += 1;
      options.onProgress?.(completed, testCases.length, `${testCase.name}: ${result.success ? 'passed' : 'failed'}`);
      return result;
    })));
    throwIfCancelled(options.signal);

    this.results.set(submissionId, [...(this.results.get(submissionId) ?? []), ...results]);
    return results;
  }

  private async executeTest(
    sourceDir: string,
    testCase: TestCase,
    submissionId: string,
    signal?: AbortSignal
  ): Promise<ExecutionResult> {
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
        sourceDir,
        signal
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

  private track<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The server is shutting down'));
    const promise = work();
    this.pending.add(promise);
    const forget = () => this.pending.delete(promise);
    promise.then(forget, forget);
    return promise;
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.allSettled(this.pending);
    await fs.remove(this.ownDir);
  }
}
