# JavaScript Code Evaluation Example

This example demonstrates how to use the MCP Code Evaluator to test and evaluate JavaScript code.

## Example: Fibonacci Function

### Step 1: Code Submission

```javascript
// fibonacci.js
function fibonacci(n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

// Export for testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = fibonacci;
}
```

### Step 2: MCP Tool Usage

Using the MCP tools in your IDE:

#### Submit Code
```json
{
  "tool": "submit_code",
  "arguments": {
    "files": [
      {
        "path": "fibonacci.js",
        "content": "function fibonacci(n) {\n  if (n <= 1) return n;\n  return fibonacci(n - 1) + fibonacci(n - 2);\n}\n\nif (typeof module !== 'undefined' && module.exports) {\n  module.exports = fibonacci;\n}",
        "language": "javascript"
      }
    ],
    "metadata": {
      "description": "Fibonacci sequence generator",
      "requirements": "Should return correct fibonacci numbers for any non-negative integer"
    }
  }
}
```

#### Run Tests
```json
{
  "tool": "run_tests",
  "arguments": {
    "submissionId": "your-submission-id-here",
    "testCases": [
      {
        "name": "Basic Fibonacci Test",
        "testCode": "const assert = require('node:assert');\nconst fib = require('./fibonacci.js');\nassert(fib(0) === 0, 'fib(0) should be 0');\nassert(fib(1) === 1, 'fib(1) should be 1');\nassert(fib(5) === 5, 'fib(5) should be 5');\nassert(fib(10) === 55, 'fib(10) should be 55');\nconsole.log('All basic tests passed!');",
        "language": "javascript",
        "timeout": 10000
      },
      {
        "name": "Performance Test",
        "testCode": "const fib = require('./fibonacci.js');\nconst start = Date.now();\nfib(30);\nconst end = Date.now();\nconst duration = end - start;\nconsole.log(`Execution time: ${duration}ms`);\nif (duration > 5000) {\n  console.log('FAIL: Function is too slow');\n  process.exit(1);\n} else {\n  console.log('PASS: Performance is acceptable');\n}",
        "language": "javascript",
        "timeout": 10000
      }
    ]
  }
}
```

#### Get Results
```json
{
  "tool": "get_results",
  "arguments": {
    "submissionId": "your-submission-id-here"
  }
}
```

### Step 3: Expected Output

`run_tests` returns one result per test with its output, exit code and execution time, plus a summary. `get_results` adds the success rate and timings. A test passes when its program exits with code 0.

## Example: Optimized Fibonacci

Here's an improved version with memoization:

```javascript
// optimized-fibonacci.js
function fibonacci(n, memo = {}) {
  if (n in memo) return memo[n];
  if (n <= 1) return n;

  memo[n] = fibonacci(n - 1, memo) + fibonacci(n - 2, memo);
  return memo[n];
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = fibonacci;
}
```

### Performance Comparison

Submit both versions and compare their `executionTime` values.

## Common Use Cases

### 1. Algorithm Implementation
Test sorting algorithms, search algorithms, and data structure operations.

### 2. Function Correctness
Verify that functions behave according to specifications.

### 3. Performance Analysis
Measure and compare execution times for different implementations.

### 4. Error Handling
Test how functions handle edge cases and invalid inputs.

## Tips for Better Evaluation

1. **Include Edge Cases**: Test with boundary values (0, 1, negative numbers)
2. **Performance Tests**: Include timing tests for algorithms
3. **Error Handling**: Test with invalid inputs
4. **Documentation**: Provide clear requirements and expected behavior
5. **Modular Code**: Structure code for easy testing and evaluation