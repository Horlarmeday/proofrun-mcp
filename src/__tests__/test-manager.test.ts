import { TestManager } from '../core/test-manager';
import { Logger } from '../utils/logger';

describe('TestManager', () => {
  let testManager: TestManager;
  let logger: Logger;

  beforeEach(() => {
    logger = new Logger('error'); // Suppress logs in tests
    testManager = new TestManager(logger);
  });

  describe('createTestCase', () => {
    it('should create a test case with generated ID', () => {
      const testCase = testManager.createTestCase({
        name: 'Test Case 1',
        description: 'A simple test case',
        testCode: 'console.log("test");',
        language: 'javascript',
        timeout: 5000
      });

      expect(testCase.id).toBeDefined();
      expect(testCase.name).toBe('Test Case 1');
      expect(testCase.description).toBe('A simple test case');
      expect(testCase.testCode).toBe('console.log("test");');
      expect(testCase.language).toBe('javascript');
      expect(testCase.timeout).toBe(5000);
    });
  });

  describe('getTestCase', () => {
    it('should retrieve test case by ID', () => {
      const created = testManager.createTestCase({
        name: 'Test Case',
        testCode: 'test code',
        language: 'javascript'
      });

      const retrieved = testManager.getTestCase(created.id);
      expect(retrieved).toEqual(created);
    });

    it('should return undefined for non-existent test case', () => {
      const retrieved = testManager.getTestCase('non-existent');
      expect(retrieved).toBeUndefined();
    });
  });

  describe('createTestSuite', () => {
    it('should create test suite with valid test case IDs', () => {
      const testCase1 = testManager.createTestCase({
        name: 'Test 1',
        testCode: 'code1',
        language: 'javascript'
      });

      const testCase2 = testManager.createTestCase({
        name: 'Test 2',
        testCode: 'code2',
        language: 'javascript'
      });

      expect(() => {
        testManager.createTestSuite('Suite 1', [testCase1.id, testCase2.id]);
      }).not.toThrow();
    });

    it('should throw error for invalid test case IDs', () => {
      expect(() => {
        testManager.createTestSuite('Invalid Suite', ['non-existent-id']);
      }).toThrow('Invalid test case IDs: non-existent-id');
    });
  });

  describe('getTestSuite', () => {
    it('should return test cases for existing suite', () => {
      const testCase1 = testManager.createTestCase({
        name: 'Test 1',
        testCode: 'code1',
        language: 'javascript'
      });

      const testCase2 = testManager.createTestCase({
        name: 'Test 2',
        testCode: 'code2',
        language: 'javascript'
      });

      testManager.createTestSuite('Suite 1', [testCase1.id, testCase2.id]);
      const suite = testManager.getTestSuite('Suite 1');

      expect(suite).toHaveLength(2);
      expect(suite[0]).toEqual(testCase1);
      expect(suite[1]).toEqual(testCase2);
    });

    it('should return empty array for non-existent suite', () => {
      const suite = testManager.getTestSuite('Non-existent Suite');
      expect(suite).toHaveLength(0);
    });
  });

  describe('generateBasicTests', () => {
    it('should generate basic JavaScript tests', () => {
      const tests = testManager.generateBasicTests('javascript', 'myFunction');

      expect(tests).toHaveLength(1);
      expect(tests[0].name).toBe('Basic syntax check');
      expect(tests[0].language).toBe('javascript');
      expect(tests[0].testCode).toContain('myFunction');
    });

    it('should generate basic Python tests', () => {
      const tests = testManager.generateBasicTests('python', 'myFunction');

      expect(tests).toHaveLength(1);
      expect(tests[0].name).toBe('Basic syntax check');
      expect(tests[0].language).toBe('python');
      expect(tests[0].testCode).toContain('ast.parse');
    });

    it('should generate generic tests for unsupported languages', () => {
      const tests = testManager.generateBasicTests('unsupported');

      expect(tests).toHaveLength(1);
      expect(tests[0].name).toBe('Basic compilation check');
      expect(tests[0].testCode).toContain('Basic compilation test');
    });
  });

  describe('generatePerformanceTests', () => {
    it('should generate JavaScript performance tests', () => {
      const tests = testManager.generatePerformanceTests('javascript', 'testFunction');

      expect(tests).toHaveLength(1);
      expect(tests[0].name).toBe('Performance benchmark');
      expect(tests[0].testCode).toContain('testFunction');
      expect(tests[0].testCode).toContain('performance.now');
    });

    it('should generate Python performance tests', () => {
      const tests = testManager.generatePerformanceTests('python', 'test_function');

      expect(tests).toHaveLength(1);
      expect(tests[0].name).toBe('Performance benchmark');
      expect(tests[0].testCode).toContain('test_function');
      expect(tests[0].testCode).toContain('time.time');
    });
  });

  describe('generateTestsFromRequirements', () => {
    it('should generate tests from requirements with return statements', () => {
      const requirements = `
        The function should return 42 when called with no arguments
        The function must return a string when called with a string argument
      `;

      const tests = testManager.generateTestsFromRequirements(requirements, 'javascript');

      expect(tests.length).toBeGreaterThan(0);
      expect(tests.some(test => test.name.includes('should return'))).toBe(true);
      expect(tests.some(test => test.name.includes('must return'))).toBe(true);
    });

    it('should generate tests from requirements with error conditions', () => {
      const requirements = `
        The function should throw an error when called with invalid input
        The function must throw a TypeError when called with null
      `;

      const tests = testManager.generateTestsFromRequirements(requirements, 'javascript');

      expect(tests.length).toBeGreaterThan(0);
      expect(tests.some(test => test.name.includes('should throw'))).toBe(true);
      expect(tests.some(test => test.name.includes('must throw'))).toBe(true);
    });

    it('should generate basic tests when no specific requirements found', () => {
      const requirements = 'This is a generic description without specific requirements.';

      const tests = testManager.generateTestsFromRequirements(requirements, 'javascript');

      expect(tests.length).toBeGreaterThan(0);
      expect(tests[0].name).toBe('Basic syntax check');
    });
  });

  describe('deleteTestCase', () => {
    it('should delete existing test case', () => {
      const testCase = testManager.createTestCase({
        name: 'Test to delete',
        testCode: 'test',
        language: 'javascript'
      });

      const deleted = testManager.deleteTestCase(testCase.id);
      expect(deleted).toBe(true);

      const retrieved = testManager.getTestCase(testCase.id);
      expect(retrieved).toBeUndefined();
    });

    it('should return false for non-existent test case', () => {
      const deleted = testManager.deleteTestCase('non-existent');
      expect(deleted).toBe(false);
    });
  });

  describe('deleteTestSuite', () => {
    it('should delete existing test suite', () => {
      const testCase = testManager.createTestCase({
        name: 'Test',
        testCode: 'test',
        language: 'javascript'
      });

      testManager.createTestSuite('Suite to delete', [testCase.id]);

      const deleted = testManager.deleteTestSuite('Suite to delete');
      expect(deleted).toBe(true);

      const suite = testManager.getTestSuite('Suite to delete');
      expect(suite).toHaveLength(0);
    });

    it('should return false for non-existent test suite', () => {
      const deleted = testManager.deleteTestSuite('non-existent');
      expect(deleted).toBe(false);
    });
  });
});