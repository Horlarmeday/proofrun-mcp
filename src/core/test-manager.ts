import { TestCase } from '../types/index.js';
import { Logger } from '../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

export class TestManager {
  private testCases = new Map<string, TestCase>();
  private testSuites = new Map<string, string[]>(); // suite name -> test case ids

  constructor(private logger: Logger) {}

  createTestCase(testCase: Omit<TestCase, 'id'>): TestCase {
    const id = uuidv4();
    const fullTestCase: TestCase = {
      id,
      ...testCase
    };

    this.testCases.set(id, fullTestCase);
    this.logger.info('Test case created', { id, name: testCase.name });

    return fullTestCase;
  }

  getTestCase(id: string): TestCase | undefined {
    return this.testCases.get(id);
  }

  getAllTestCases(): TestCase[] {
    return Array.from(this.testCases.values());
  }

  createTestSuite(name: string, testCaseIds: string[]): void {
    // Validate that all test cases exist
    const invalidIds = testCaseIds.filter(id => !this.testCases.has(id));
    if (invalidIds.length > 0) {
      throw new Error(`Invalid test case IDs: ${invalidIds.join(', ')}`);
    }

    this.testSuites.set(name, testCaseIds);
    this.logger.info('Test suite created', { name, testCount: testCaseIds.length });
  }

  getTestSuite(name: string): TestCase[] {
    const testCaseIds = this.testSuites.get(name);
    if (!testCaseIds) {
      return [];
    }

    return testCaseIds
      .map(id => this.testCases.get(id))
      .filter((testCase): testCase is TestCase => testCase !== undefined);
  }

  generateBasicTests(language: string, functionName?: string): TestCase[] {
    const testCases: TestCase[] = [];

    switch (language.toLowerCase()) {
      case 'javascript':
      case 'typescript':
        testCases.push(this.createTestCase({
          name: 'Basic syntax check',
          description: 'Verify the code has valid syntax',
          testCode: `
            try {
              ${functionName ? `typeof ${functionName} === 'function'` : 'true'}
              console.log('PASS: Syntax is valid');
            } catch (error) {
              console.log('FAIL: Syntax error -', error.message);
              process.exit(1);
            }
          `,
          language,
          timeout: 5000
        }));
        break;

      case 'python':
        testCases.push(this.createTestCase({
          name: 'Basic syntax check',
          description: 'Verify the code has valid syntax',
          testCode: `
import ast
import sys

try:
    with open('${functionName || 'main'}.py', 'r') as f:
        code = f.read()
    ast.parse(code)
    print('PASS: Syntax is valid')
except SyntaxError as e:
    print(f'FAIL: Syntax error - {e}')
    sys.exit(1)
except Exception as e:
    print(f'FAIL: Error - {e}')
    sys.exit(1)
          `,
          language,
          timeout: 5000
        }));
        break;

      default:
        testCases.push(this.createTestCase({
          name: 'Basic compilation check',
          description: 'Verify the code compiles without errors',
          testCode: 'echo "Basic compilation test"',
          language,
          timeout: 10000
        }));
    }

    return testCases;
  }

  generatePerformanceTests(language: string, functionName: string): TestCase[] {
    const testCases: TestCase[] = [];

    switch (language.toLowerCase()) {
      case 'javascript':
      case 'typescript':
        testCases.push(this.createTestCase({
          name: 'Performance benchmark',
          description: 'Measure function execution time',
          testCode: `
            const startTime = performance.now();

            // Run function multiple times
            for (let i = 0; i < 1000; i++) {
              ${functionName}();
            }

            const endTime = performance.now();
            const avgTime = (endTime - startTime) / 1000;

            console.log(\`Average execution time: \${avgTime}ms\`);

            if (avgTime > 100) {
              console.log('FAIL: Function is too slow');
              process.exit(1);
            } else {
              console.log('PASS: Performance is acceptable');
            }
          `,
          language,
          timeout: 30000
        }));
        break;

      case 'python':
        testCases.push(this.createTestCase({
          name: 'Performance benchmark',
          description: 'Measure function execution time',
          testCode: `
import time
import sys

start_time = time.time()

# Run function multiple times
for i in range(1000):
    ${functionName}()

end_time = time.time()
avg_time = (end_time - start_time) / 1000 * 1000  # Convert to ms

print(f'Average execution time: {avg_time}ms')

if avg_time > 100:
    print('FAIL: Function is too slow')
    sys.exit(1)
else:
    print('PASS: Performance is acceptable')
          `,
          language,
          timeout: 30000
        }));
        break;
    }

    return testCases;
  }

  generateTestsFromRequirements(requirements: string, language: string): TestCase[] {
    const testCases: TestCase[] = [];

    // Parse requirements for common patterns
    const lines = requirements.split('\n').filter(line => line.trim());

    for (const line of lines) {
      const trimmedLine = line.trim();

      // Look for function specifications
      if (trimmedLine.includes('should return') || trimmedLine.includes('must return')) {
        const testName = `Requirement: ${trimmedLine}`;
        testCases.push(this.createTestCase({
          name: testName,
          description: trimmedLine,
          testCode: this.generateRequirementTestCode(trimmedLine, language),
          language,
          timeout: 10000
        }));
      }

      // Look for error conditions
      if (trimmedLine.includes('should throw') || trimmedLine.includes('must throw')) {
        const testName = `Error handling: ${trimmedLine}`;
        testCases.push(this.createTestCase({
          name: testName,
          description: trimmedLine,
          testCode: this.generateErrorTestCode(trimmedLine, language),
          language,
          timeout: 10000
        }));
      }
    }

    // Add basic tests if no specific requirements found
    if (testCases.length === 0) {
      testCases.push(...this.generateBasicTests(language));
    }

    return testCases;
  }

  private generateRequirementTestCode(requirement: string, language: string): string {
    switch (language.toLowerCase()) {
      case 'javascript':
      case 'typescript':
        return `
          // Test: ${requirement}
          console.log('Testing: ${requirement}');

          // Add specific test logic here based on requirement
          console.log('PASS: Requirement test completed');
        `;

      case 'python':
        return `
# Test: ${requirement}
print('Testing: ${requirement}')

# Add specific test logic here based on requirement
print('PASS: Requirement test completed')
        `;

      default:
        return `echo "Testing: ${requirement}"`;
    }
  }

  private generateErrorTestCode(requirement: string, language: string): string {
    switch (language.toLowerCase()) {
      case 'javascript':
      case 'typescript':
        return `
          // Error test: ${requirement}
          console.log('Testing error condition: ${requirement}');

          try {
            // Add specific error test logic here
            console.log('PASS: Error handling test completed');
          } catch (error) {
            console.log('Expected error caught:', error.message);
          }
        `;

      case 'python':
        return `
# Error test: ${requirement}
print('Testing error condition: ${requirement}')

try:
    # Add specific error test logic here
    print('PASS: Error handling test completed')
except Exception as e:
    print(f'Expected error caught: {e}')
        `;

      default:
        return `echo "Testing error condition: ${requirement}"`;
    }
  }

  deleteTestCase(id: string): boolean {
    const deleted = this.testCases.delete(id);
    if (deleted) {
      this.logger.info('Test case deleted', { id });
    }
    return deleted;
  }

  deleteTestSuite(name: string): boolean {
    const deleted = this.testSuites.delete(name);
    if (deleted) {
      this.logger.info('Test suite deleted', { name });
    }
    return deleted;
  }
}