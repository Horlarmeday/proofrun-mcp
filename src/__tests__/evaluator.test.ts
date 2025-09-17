import { CodeEvaluator } from '../core/evaluator';
import { Logger } from '../utils/logger';
import { ServerConfig } from '../types';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

describe('CodeEvaluator', () => {
  let evaluator: CodeEvaluator;
  let logger: Logger;
  let config: ServerConfig;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-test-'));
    logger = new Logger('error'); // Suppress logs in tests
    config = {
      port: 3000,
      host: 'localhost',
      maxConcurrentExecutions: 5,
      executionTimeout: 10000,
      workspaceDir: tempDir,
      logLevel: 'error',
      enableDocker: false
    };
    evaluator = new CodeEvaluator(config, logger);
  });

  afterEach(async () => {
    await evaluator.cleanup();
    await fs.remove(tempDir);
  });

  describe('submitCode', () => {
    it('should submit JavaScript code successfully', async () => {
      const submission = await evaluator.submitCode({
        files: [{
          path: 'test.js',
          content: 'console.log("Hello World");',
          language: 'javascript'
        }],
        metadata: {
          description: 'Test submission'
        }
      });

      expect(submission.id).toBeDefined();
      expect(submission.files).toHaveLength(1);
      expect(submission.files[0].content).toBe('console.log("Hello World");');
    });

    it('should create workspace directory for submission', async () => {
      const submission = await evaluator.submitCode({
        files: [{
          path: 'test.js',
          content: 'console.log("Hello World");',
          language: 'javascript'
        }]
      });

      const workspaceDir = path.join(tempDir, submission.id);
      const fileExists = await fs.pathExists(path.join(workspaceDir, 'test.js'));
      expect(fileExists).toBe(true);
    });
  });

  describe('validateCode', () => {
    it('should validate correct JavaScript code', async () => {
      const result = await evaluator.validateCode(
        'console.log("Hello World");',
        'javascript'
      );

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should detect syntax errors in JavaScript', async () => {
      const result = await evaluator.validateCode(
        'console.log("Hello World"',
        'javascript'
      );

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate correct Python code', async () => {
      const result = await evaluator.validateCode(
        'print("Hello World")',
        'python'
      );

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('runTests', () => {
    it('should execute JavaScript tests successfully', async () => {
      const submission = await evaluator.submitCode({
        files: [{
          path: 'main.js',
          content: 'console.log("Hello World");',
          language: 'javascript'
        }]
      });

      const testCases = [{
        id: 'test-1',
        name: 'Hello World Test',
        testCode: 'console.log("Test passed");',
        language: 'javascript',
        timeout: 5000
      }];

      const results = await evaluator.runTests(submission.id, testCases);

      expect(results).toHaveLength(1);
      expect(results[0].success).toBe(true);
      expect(results[0].output).toContain('Test passed');
    });

    it('should handle test execution errors', async () => {
      const submission = await evaluator.submitCode({
        files: [{
          path: 'main.js',
          content: 'console.log("Hello World");',
          language: 'javascript'
        }]
      });

      const testCases = [{
        id: 'test-1',
        name: 'Failing Test',
        testCode: 'throw new Error("Test error");',
        language: 'javascript',
        timeout: 5000
      }];

      const results = await evaluator.runTests(submission.id, testCases);

      expect(results).toHaveLength(1);
      expect(results[0].success).toBe(false);
      expect(results[0].error).toBeDefined();
    });

    it('should throw error for non-existent submission', async () => {
      const testCases = [{
        id: 'test-1',
        name: 'Test',
        testCode: 'console.log("test");',
        language: 'javascript'
      }];

      await expect(
        evaluator.runTests('non-existent-id', testCases)
      ).rejects.toThrow('Submission not found');
    });
  });

  describe('getFileExtension', () => {
    it('should return correct extensions for supported languages', () => {
      const testCases = [
        ['javascript', '.js'],
        ['typescript', '.ts'],
        ['python', '.py'],
        ['java', '.java'],
        ['go', '.go'],
        ['rust', '.rs'],
        ['cpp', '.cpp'],
        ['c', '.c']
      ];

      testCases.forEach(([language, expectedExt]) => {
        // Access private method through any type cast for testing
        const ext = (evaluator as any).getFileExtension(language);
        expect(ext).toBe(expectedExt);
      });
    });

    it('should return .txt for unsupported languages', () => {
      const ext = (evaluator as any).getFileExtension('unsupported');
      expect(ext).toBe('.txt');
    });
  });
});