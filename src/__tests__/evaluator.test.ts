import { CodeEvaluator } from '../core/evaluator';
import { ownFolder } from '../core/leftovers';
import { Logger } from '../utils/logger';
import { ServerConfig } from '../types';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { itWith } from './support/docker';

describe('CodeEvaluator', () => {
  let evaluator: CodeEvaluator;
  let logger: Logger;
  let config: ServerConfig;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-test-'));
    logger = new Logger('error'); // Suppress logs in tests
    config = {
      maxConcurrentExecutions: 5,
      executionTimeout: 50000,
      workspaceDir: tempDir,
      logLevel: 'error'
    };
    evaluator = new CodeEvaluator(config, logger);
  });

  afterEach(async () => {
    await evaluator.close();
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

      const workspaceDir = path.join(ownFolder(tempDir), submission.id);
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
    itWith('javascript')('should execute JavaScript tests successfully', async () => {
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

    itWith('javascript')('should handle test execution errors', async () => {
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
      expect(await fs.readFile(path.join(ownFolder(tempDir), id, 'a/..b/.env'), 'utf8')).toBe('x');
    });
  });

  describe('execution', () => {
    const run = async (language: string, testCode: string, timeout = 30000) => {
      const { id } = await evaluator.submitCode({
        files: [{ path: 'data/input.txt', content: 'submitted', language: 'text' }]
      });
      const [result] = await evaluator.runTests(id, [{ name: language, testCode, language, timeout }]);
      expect(await fs.readdir(path.join(ownFolder(tempDir), id))).toEqual(['data']);
      expect(await fs.readFile(path.join(ownFolder(tempDir), id, 'data/input.txt'), 'utf8')).toBe('submitted');
      return result;
    };

    const programs: Array<[string, string]> = [
      ['typescript', 'enum Word { Hi = "hi" } const greeting: Word = Word.Hi; console.log(greeting);'],
      ['python', 'print("hi")'],
      ['c', '#include <math.h>\n#include <stdio.h>\nint main(int argc, char **argv){printf("hi %f", sqrt(argc));return 0;}'],
      ['cpp', '#include <iostream>\nint main(){std::cout << "hi";}'],
      ['java', 'public class Main { public static void main(String[] a) { System.out.println("hi"); } }'],
      ['rust', 'fn main() { println!("hi"); }'],
      ['go', 'package main\nimport "fmt"\nfunc main() { fmt.Println("hi") }']
    ];
    for (const [language, code] of programs) {
      itWith(language)(`runs ${language}`, async () => {
        const result = await run(language, code);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ success: true, exitCode: 0 });
        expect(result.output).toContain('hi');
      }, 60000);
    }

    itWith('c')('reports compile errors', async () => {
      const result = await run('c', 'int main( {');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Compilation failed');
      expect(result.error).toContain('error:');
    }, 20000);

    itWith('go')('says when compilation ran out of time', async () => {
      const impatient = new CodeEvaluator({ ...config, executionTimeout: 1000 }, logger);
      const { id } = await impatient.submitCode({ files: [] });
      const [result] = await impatient.runTests(id, [
        { name: 'slow build', language: 'go', testCode: 'package main\nimport _ "net/http"\nfunc main() {}' }
      ]);
      expect(result).toMatchObject({ success: false, error: 'Compilation timed out after 1000ms. Set MCP_TIMEOUT to allow more time.' });
    }, 20000);

    it('fails unsupported languages', async () => {
      const result = await run('cobol', 'garbage');
      expect(result.success).toBe(false);
      expect(result.error).toContain('Unsupported language: cobol');
    });

    itWith('javascript')('can use submitted files but never changes them on the host', async () => {
      const result = await run('javascript', `
        const fs = require('node:fs');
        require('node:assert').equal(fs.readFileSync('data/input.txt', 'utf8'), 'submitted');
        fs.writeFileSync('data/input.txt', 'changed');
        fs.writeFileSync('new.txt', 'new');
        for (const target of ['/src/new.txt', '/etc/new.txt']) {
          require('node:assert').throws(() => fs.writeFileSync(target, 'x'), /EROFS|EACCES/);
        }
      `);
      expect(result.error).toBeUndefined();
    }, 20000);

    itWith('javascript')('hides the host environment, files and network', async () => {
      process.env.PROOFRUN_CANARY = 'visible';
      try {
        const result = await run('javascript', `
          const assert = require('node:assert');
          assert.equal(process.env.PROOFRUN_CANARY, undefined);
          assert.equal(require('node:fs').existsSync(${JSON.stringify(os.homedir())}), false);
          assert.equal(require('node:fs').existsSync('/var/run/docker.sock'), false);
          assert.notEqual(process.getuid(), 0);
          assert.deepEqual(Object.keys(require('node:os').networkInterfaces()).filter(name => name !== 'lo'), []);
          const socket = require('node:net').connect({ host: '1.1.1.1', port: 443, timeout: 3000 });
          socket.on('connect', () => process.exit(9));
          socket.on('timeout', () => process.exit(8));
          socket.on('error', error => process.exit(error.code === 'ENETUNREACH' ? 0 : 7));
        `);
        expect(result).toMatchObject({ success: true, exitCode: 0 });
      } finally {
        delete process.env.PROOFRUN_CANARY;
      }
    }, 20000);

    itWith('javascript')('kills a timed-out test together with its child processes', async () => {
      const result = await run(
        'javascript',
        'process.on("SIGTERM",()=>{});require("child_process").spawn("sleep",["60"],{stdio:"inherit",detached:true});setInterval(()=>{},1000)',
        1000
      );
      expect(result.success).toBe(false);
      expect(result.error).toBe('Timed out after 1000ms');
      expect(result.executionTime).toBeLessThan(5000);
    }, 20000);

    itWith('python')('stops a test that exceeds the memory limit', async () => {
      const result = await run('python', 'blocks = []\nwhile True: blocks.append(bytearray(50 * 1024 * 1024))');
      expect(result.success).toBe(false);
      expect(result.error).toBe('Stopped: the memory limit was exceeded');
    }, 40000);

    itWith('python')('limits the number of processes', async () => {
      const result = await run('python', `
import os, sys, time
children = 0
try:
    while children < 1000:
        if os.fork() == 0:
            time.sleep(30)
            os._exit(0)
        children += 1
except OSError:
    print(children)
    sys.exit(0)
sys.exit(1)
`);
      expect(result.success).toBe(true);
      expect(Number(result.output)).toBeLessThan(256);
    }, 40000);

    itWith('javascript')('truncates excessive output but keeps its end', async () => {
      const result = await run('javascript', `
        for (let i = 0; i < 200; i++) require('node:fs').writeSync(2, 'x'.repeat(50000));
        console.error('the end');
        process.exit(3);
      `);
      expect(result.exitCode).toBe(3);
      expect(result.stderr?.length).toBeLessThan(1.1 * 1024 * 1024);
      expect(result.stderr).toContain('[output truncated]');
      expect(result.stderr).toContain('the end');
    }, 20000);

    itWith('javascript')('runs tests in parallel, isolated and in order', async () => {
      const { id } = await evaluator.submitCode({ files: [{ path: 'a.txt', content: 'a', language: 'text' }] });
      const testCases = Array.from({ length: 7 }, (_, index) => ({
        name: `test ${index}`,
        language: 'javascript',
        testCode: `const fs = require('node:fs');
          require('node:assert').equal(fs.readdirSync('.').length, 2);
          fs.writeFileSync('b.txt', ''); console.log(${index});`
      }));
      const results = await evaluator.runTests(id, testCases);
      expect(results.map(result => result.output.trim())).toEqual(['0', '1', '2', '3', '4', '5', '6']);
      expect(results.every(result => result.success)).toBe(true);
    }, 40000);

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
      ['javascript', 'export const a = 1;', 'export const = 1;']
    ])('separates valid from invalid %s', async (language, good, bad) => {
      expect(await evaluator.validateCode(good, language)).toEqual({ valid: true, errors: [] });
      const result = await evaluator.validateCode(bad, language);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    const compiledSnippets: Array<[string, string, string]> = [
      ['c', 'int main(void){return 0;}', 'int main( {'],
      ['cpp', 'int main(){return 0;}', 'int main( {'],
      ['go', 'package main\nfunc main() {}', 'package main\nfunc main( {'],
      ['java', 'public class Shop { void open() {} }', 'public class {'],
      ['rust', 'pub fn open() {}', 'pub fn']
    ];
    for (const [language, good, bad] of compiledSnippets) {
      itWith(language)(`separates valid from invalid ${language}`, async () => {
        const [valid, invalid] = await Promise.all([
          evaluator.validateCode(good, language),
          evaluator.validateCode(bad, language)
        ]);
        expect(valid).toEqual({ valid: true, errors: [] });
        expect(invalid.valid).toBe(false);
        expect(invalid.errors.length).toBeGreaterThan(0);
      }, 40000);
    }

    it('rejects unsupported languages', async () => {
      await expect(evaluator.validateCode('x', 'cobol')).rejects.toThrow('Unsupported language');
    });
  });
});
