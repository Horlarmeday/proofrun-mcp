import { spawn } from 'child_process';
import fs from 'fs-extra';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import tmp from 'tmp';
import { CodeSubmission, ExecutionResult, TestCase, ServerConfig } from '../types/index.js';
import { Logger } from '../utils/logger.js';

export class CodeEvaluator {
  private submissions = new Map<string, CodeSubmission>();
  private results = new Map<string, ExecutionResult[]>();
  private workspaceDir: string;

  constructor(
    private config: ServerConfig,
    private logger: Logger
  ) {
    this.workspaceDir = config.workspaceDir;
    this.ensureWorkspaceDir();
  }

  private async ensureWorkspaceDir(): Promise<void> {
    try {
      await fs.ensureDir(this.workspaceDir);
      this.logger.info('Workspace directory ensured', { dir: this.workspaceDir });
    } catch (error) {
      this.logger.error('Failed to create workspace directory', error);
      throw error;
    }
  }

  async submitCode(submission: {
    files: Array<{
      path: string;
      content: string;
      language: string;
    }>;
    metadata?: {
      description?: string;
      requirements?: string;
      testFramework?: string;
    };
  }): Promise<CodeSubmission> {
    const id = uuidv4();
    const codeSubmission: CodeSubmission = {
      id,
      files: submission.files,
      metadata: submission.metadata,
      timestamp: new Date()
    };

    this.submissions.set(id, codeSubmission);
    this.logger.info('Code submitted', { id, fileCount: submission.files.length });

    // Create workspace for this submission
    const submissionDir = path.join(this.workspaceDir, id);
    await fs.ensureDir(submissionDir);

    // Write files to workspace
    for (const file of submission.files) {
      const filePath = path.join(submissionDir, file.path);
      await fs.ensureDir(path.dirname(filePath));
      await fs.writeFile(filePath, file.content);
    }

    return codeSubmission;
  }

  async validateCode(code: string, language: string): Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  }> {
    const tempFile = tmp.fileSync({ postfix: this.getFileExtension(language) });

    try {
      await fs.writeFile(tempFile.name, code);

      const validationResult = await this.runValidation(tempFile.name, language);
      return validationResult;
    } finally {
      tempFile.removeCallback();
    }
  }

  async runTests(submissionId: string, testCases: TestCase[]): Promise<ExecutionResult[]> {
    const submission = this.submissions.get(submissionId);
    if (!submission) {
      throw new Error(`Submission not found: ${submissionId}`);
    }

    const results: ExecutionResult[] = [];
    const submissionDir = path.join(this.workspaceDir, submissionId);

    this.logger.info('Running tests', { submissionId, testCount: testCases.length });

    for (const testCase of testCases) {
      try {
        const result = await this.executeTest(submissionDir, testCase, submissionId);
        results.push(result);
      } catch (error) {
        const errorResult: ExecutionResult = {
          id: uuidv4(),
          submissionId,
          testCaseId: testCase.id,
          success: false,
          output: '',
          error: error instanceof Error ? error.message : 'Unknown error',
          executionTime: 0,
          timestamp: new Date()
        };
        results.push(errorResult);
      }
    }

    // Store results
    const existingResults = this.results.get(submissionId) || [];
    this.results.set(submissionId, [...existingResults, ...results]);

    return results;
  }

  private async executeTest(workspaceDir: string, testCase: TestCase, submissionId: string): Promise<ExecutionResult> {
    const startTime = Date.now();
    const testId = uuidv4();

    // Write test file
    const testFileName = `test_${testId}${this.getFileExtension(testCase.language)}`;
    const testFilePath = path.join(workspaceDir, testFileName);
    await fs.writeFile(testFilePath, testCase.testCode);

    return new Promise((resolve) => {
      const command = this.getExecutionCommand(testCase.language, testFileName);
      const [cmd, ...args] = command.split(' ');

      const child = spawn(cmd, args, {
        cwd: workspaceDir,
        stdio: 'pipe',
        timeout: testCase.timeout || this.config.executionTimeout
      });

      let _stdout = '';
      let stderr = '';

      child.stdout?.on('data', (data) => {
        _stdout += data.toString();
      });

      child.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code, signal) => {
        const executionTime = Date.now() - startTime;
        const success = code === 0 && !signal;

        const result: ExecutionResult = {
          id: testId,
          submissionId,
          testCaseId: testCase.id,
          success,
          output: _stdout,
          error: stderr || (signal ? `Process killed by signal: ${signal}` : undefined),
          executionTime,
          exitCode: code || undefined,
          timestamp: new Date()
        };

        // Clean up test file
        fs.remove(testFilePath).catch(err =>
          this.logger.warn('Failed to clean up test file', { file: testFilePath, error: err })
        );

        resolve(result);
      });

      child.on('error', (error) => {
        const executionTime = Date.now() - startTime;
        resolve({
          id: testId,
          submissionId,
          testCaseId: testCase.id,
          success: false,
          output: '',
          error: error.message,
          executionTime,
          timestamp: new Date()
        });
      });
    });
  }

  private async runValidation(filePath: string, language: string): Promise<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  }> {
    const command = this.getValidationCommand(language, filePath);
    if (!command) {
      return { valid: true, errors: [], warnings: [] };
    }

    return new Promise((resolve) => {
      const [cmd, ...args] = command.split(' ');
      const child = spawn(cmd, args, {
        stdio: 'pipe',
        timeout: 10000 // 10 second timeout for validation
      });

      let _stdout = ''; // eslint-disable-line @typescript-eslint/no-unused-vars
      let stderr = '';

      child.stdout?.on('data', (data) => {
        _stdout += data.toString();
      });

      child.stderr?.on('data', (data) => {
        stderr += data.toString();
      });

      child.on('close', (code) => {
        const valid = code === 0;
        const errors = valid ? [] : stderr.split('\n').filter(line => line.trim());
        const warnings: string[] = [];

        resolve({ valid, errors, warnings });
      });

      child.on('error', (error) => {
        resolve({
          valid: false,
          errors: [error.message],
          warnings: []
        });
      });
    });
  }

  private getFileExtension(language: string): string {
    const extensions: Record<string, string> = {
      'javascript': '.js',
      'typescript': '.ts',
      'python': '.py',
      'java': '.java',
      'go': '.go',
      'rust': '.rs',
      'cpp': '.cpp',
      'c': '.c'
    };
    return extensions[language.toLowerCase()] || '.txt';
  }

  private getExecutionCommand(language: string, fileName: string): string {
    const commands: Record<string, string> = {
      'javascript': `node ${fileName}`,
      'typescript': `npx tsx ${fileName}`,
      'python': `python3 ${fileName}`,
      'java': `javac ${fileName} && java ${fileName.replace('.java', '')}`,
      'go': `go run ${fileName}`,
      'rust': `rustc ${fileName} && ./${fileName.replace('.rs', '')}`,
      'cpp': `g++ -o ${fileName.replace('.cpp', '')} ${fileName} && ./${fileName.replace('.cpp', '')}`,
      'c': `gcc -o ${fileName.replace('.c', '')} ${fileName} && ./${fileName.replace('.c', '')}`
    };
    return commands[language.toLowerCase()] || `echo "Unsupported language: ${language}"`;
  }

  private getValidationCommand(language: string, filePath: string): string | null {
    const commands: Record<string, string> = {
      'javascript': `node --check ${filePath}`,
      'typescript': `npx tsc --noEmit ${filePath}`,
      'python': `python3 -m py_compile ${filePath}`,
      'java': `javac -Xstdout /dev/null ${filePath}`,
      'go': `go vet ${filePath}`,
      'rust': `rustc --parse-only ${filePath}`
    };
    return commands[language.toLowerCase()] || null;
  }

  getSubmissions(): CodeSubmission[] {
    return Array.from(this.submissions.values());
  }

  getResults(submissionId: string): ExecutionResult[] {
    return this.results.get(submissionId) || [];
  }

  getAllResults(): Record<string, ExecutionResult[]> {
    const allResults: Record<string, ExecutionResult[]> = {};
    for (const [submissionId, results] of this.results.entries()) {
      allResults[submissionId] = results;
    }
    return allResults;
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