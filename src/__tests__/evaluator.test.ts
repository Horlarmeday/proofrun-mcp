import { CodeEvaluator } from '../core/evaluator';
import { Logger } from '../utils/logger';
import { ServerConfig } from '../types';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

const installed = (command: string, flag = '--version') => spawnSync(command, [flag]).status === 0;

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
      logLevel: 'error'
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

  describe('submission safety', () => {
    it.each(['../escaped.txt', '../../escaped.txt', 'src/../../escaped.txt', '/tmp/escaped.txt', '.', ''])(
      'rejects the path %p and writes nothing',
      async filePath => {
        await expect(evaluator.submitCode({
          files: [
            { path: 'ok.js', content: '', language: 'javascript' },
            { path: filePath, content: 'outside', language: 'text' }
          ]
        })).rejects.toThrow('must stay inside');
        expect(await fs.readdir(tempDir)).toEqual([]);
        expect(evaluator.getSubmissions()).toEqual([]);
      }
    );

    it('accepts nested paths and names that start with dots', async () => {
      const { id } = await evaluator.submitCode({
        files: [{ path: 'a/..b/.env', content: 'x', language: 'text' }]
      });
      expect(await fs.readFile(path.join(tempDir, id, 'a/..b/.env'), 'utf8')).toBe('x');
    });
  });

  describe('execution', () => {
    const run = async (language: string, testCode: string, timeout = 30000) => {
      const { id } = await evaluator.submitCode({ files: [] });
      const [result] = await evaluator.runTests(id, [{ name: language, testCode, language, timeout }]);
      expect(await fs.readdir(path.join(tempDir, id))).toEqual([]);
      return result;
    };

    it('does not expose the server environment', async () => {
      process.env.PROOFRUN_CANARY = 'secret';
      try {
        const result = await run('javascript', 'console.log(JSON.stringify(process.env))');
        expect(result.success).toBe(true);
        expect(result.output).not.toContain('PROOFRUN_CANARY');
      } finally {
        delete process.env.PROOFRUN_CANARY;
      }
    });

    const programs: Array<[string, string, string, string?]> = [
      ['typescript', 'const greeting: string = "hi"; console.log(greeting);', process.execPath],
      ['python', 'print("hi")', 'python3'],
      ['c', '#include <stdio.h>\nint main(){puts("hi");return 0;}', 'gcc'],
      ['cpp', '#include <iostream>\nint main(){std::cout << "hi";}', 'g++'],
      ['java', 'public class Main { public static void main(String[] a) { System.out.println("hi"); } }', 'java', '-version'],
      ['rust', 'fn main() { println!("hi"); }', 'rustc'],
      ['go', 'package main\nimport "fmt"\nfunc main() { fmt.Println("hi") }', 'go', 'version']
    ];
    for (const [language, code, command, flag] of programs) {
      (installed(command, flag) ? it : it.skip)(`runs ${language}`, async () => {
        const result = await run(language, code);
        expect(result.error).toBeUndefined();
        expect(result.success).toBe(true);
        expect(result.output).toContain('hi');
      }, 40000);
    }

    it('reports compile errors', async () => {
      const result = await run('c', 'int main( {');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Compilation failed');
    });

    it('fails unsupported languages', async () => {
      const result = await run('cobol', 'garbage');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Unsupported language: cobol');
    });

    it('kills a timed-out test together with its child processes', async () => {
      const result = await run(
        'javascript',
        'process.on("SIGTERM",()=>{});require("child_process").spawn("sleep",["20"],{stdio:"inherit"});setInterval(()=>{},1000)',
        700
      );
      expect(result.success).toBe(false);
      expect(result.error).toBe('Timed out after 700ms');
      expect(result.executionTime).toBeLessThan(5000);
    }, 10000);

    it('rejects an empty test list', async () => {
      const { id } = await evaluator.submitCode({ files: [] });
      await expect(evaluator.runTests(id, [])).rejects.toThrow('No test cases provided');
    });

    it('rejects results for an unknown submission', () => {
      expect(() => evaluator.getResults('missing')).toThrow('Submission not found');
    });
  });

  describe('validation by language', () => {
    it.each([
      ['typescript', 'const a: number = 1;', 'const a: = 1;'],
      ['python', 'x = 1', 'def f(:'],
      ['javascript', 'export const a = 1;', 'export const = 1;'],
      ['c', 'int main(void){return 0;}', 'int main( {']
    ])('separates valid from invalid %s', async (language, good, bad) => {
      expect(await evaluator.validateCode(good, language)).toEqual({ valid: true, errors: [] });
      const result = await evaluator.validateCode(bad, language);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    (installed('go', 'version') ? it : it.skip)('separates valid from invalid go', async () => {
      expect((await evaluator.validateCode('package main\nfunc main() {}', 'go')).valid).toBe(true);
      expect((await evaluator.validateCode('package main\nfunc main( {', 'go')).valid).toBe(false);
    });

    it('rejects unsupported languages', async () => {
      await expect(evaluator.validateCode('x', 'cobol')).rejects.toThrow('Unsupported language');
    });
  });
});
