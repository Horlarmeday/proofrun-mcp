# Python Code Evaluation Example

This example demonstrates how to use the MCP Code Evaluator to test and evaluate Python code.

## Example: Prime Number Checker

### Step 1: Code Submission

```python
# prime_checker.py
def is_prime(n):
    """
    Check if a number is prime.

    Args:
        n (int): The number to check

    Returns:
        bool: True if the number is prime, False otherwise
    """
    if n < 2:
        return False
    if n == 2:
        return True
    if n % 2 == 0:
        return False

    for i in range(3, int(n ** 0.5) + 1, 2):
        if n % i == 0:
            return False
    return True

def get_primes_up_to(limit):
    """
    Get all prime numbers up to a given limit.

    Args:
        limit (int): The upper limit

    Returns:
        list: List of prime numbers
    """
    primes = []
    for num in range(2, limit + 1):
        if is_prime(num):
            primes.append(num)
    return primes

if __name__ == "__main__":
    print(f"Is 17 prime? {is_prime(17)}")
    print(f"Primes up to 20: {get_primes_up_to(20)}")
```

### Step 2: MCP Tool Usage

#### Submit Code
```json
{
  "tool": "submit_code",
  "arguments": {
    "files": [
      {
        "path": "prime_checker.py",
        "content": "def is_prime(n):\n    \"\"\"Check if a number is prime.\"\"\"\n    if n < 2:\n        return False\n    if n == 2:\n        return True\n    if n % 2 == 0:\n        return False\n    \n    for i in range(3, int(n ** 0.5) + 1, 2):\n        if n % i == 0:\n            return False\n    return True\n\ndef get_primes_up_to(limit):\n    \"\"\"Get all prime numbers up to a given limit.\"\"\"\n    primes = []\n    for num in range(2, limit + 1):\n        if is_prime(num):\n            primes.append(num)\n    return primes",
        "language": "python"
      }
    ],
    "metadata": {
      "description": "Prime number checker and generator",
      "requirements": "Should correctly identify prime numbers and generate lists of primes"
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
        "name": "Basic Prime Tests",
        "testCode": "import sys\nsys.path.append('.')\nfrom prime_checker import is_prime\n\n# Test basic cases\nassert is_prime(2) == True, 'is_prime(2) should be True'\nassert is_prime(3) == True, 'is_prime(3) should be True'\nassert is_prime(4) == False, 'is_prime(4) should be False'\nassert is_prime(17) == True, 'is_prime(17) should be True'\nassert is_prime(18) == False, 'is_prime(18) should be False'\n\nprint('All basic prime tests passed!')",
        "language": "python",
        "timeout": 10000
      },
      {
        "name": "Edge Case Tests",
        "testCode": "import sys\nsys.path.append('.')\nfrom prime_checker import is_prime\n\n# Test edge cases\nassert is_prime(0) == False, 'is_prime(0) should be False'\nassert is_prime(1) == False, 'is_prime(1) should be False'\nassert is_prime(-5) == False, 'is_prime(-5) should be False'\n\nprint('All edge case tests passed!')",
        "language": "python",
        "timeout": 5000
      },
      {
        "name": "Prime List Tests",
        "testCode": "import sys\nsys.path.append('.')\nfrom prime_checker import get_primes_up_to\n\n# Test prime list generation\nprimes_10 = get_primes_up_to(10)\nexpected_10 = [2, 3, 5, 7]\nassert primes_10 == expected_10, f'get_primes_up_to(10) should be {expected_10}, got {primes_10}'\n\nprimes_20 = get_primes_up_to(20)\nexpected_20 = [2, 3, 5, 7, 11, 13, 17, 19]\nassert primes_20 == expected_20, f'get_primes_up_to(20) should be {expected_20}, got {primes_20}'\n\nprint('All prime list tests passed!')",
        "language": "python",
        "timeout": 10000
      },
      {
        "name": "Performance Test",
        "testCode": "import sys\nimport time\nsys.path.append('.')\nfrom prime_checker import is_prime\n\n# Performance test\nstart_time = time.time()\nfor i in range(1000):\n    is_prime(997)  # Test with a known prime\nend_time = time.time()\n\nexecution_time = (end_time - start_time) * 1000  # Convert to ms\nprint(f'Performance test: {execution_time:.2f}ms for 1000 calls')\n\nif execution_time > 1000:\n    print('WARN: Performance may need optimization')\nelse:\n    print('PASS: Performance is good')",
        "language": "python",
        "timeout": 15000
      }
    ]
  }
}
```

### Step 3: Expected Output

The evaluation will provide:

1. **Validation Results**:
   - Syntax check: ✅ PASS
   - Code compiles successfully

2. **Test Results**:
   - Basic Prime Tests: ✅ PASS
   - Edge Case Tests: ✅ PASS
   - Prime List Tests: ✅ PASS
   - Performance Test: ✅ PASS

3. **Performance Metrics**:
   - Total execution time: ~50ms
   - Success rate: 100%
   - Code complexity: 4/10
   - Maintainability: 9/10

4. **Recommendations**:
   - Consider using the Sieve of Eratosthenes for generating large lists of primes
   - Add type hints for better code clarity

## Example: Data Analysis Function

```python
# data_analysis.py
import statistics
from typing import List, Dict, Union

def analyze_data(data: List[Union[int, float]]) -> Dict[str, float]:
    """
    Analyze a list of numerical data.

    Args:
        data: List of numbers to analyze

    Returns:
        Dictionary containing statistical measures

    Raises:
        ValueError: If data is empty or contains non-numeric values
    """
    if not data:
        raise ValueError("Data cannot be empty")

    # Validate data types
    for item in data:
        if not isinstance(item, (int, float)):
            raise ValueError(f"All data must be numeric, got {type(item)}")

    return {
        'mean': statistics.mean(data),
        'median': statistics.median(data),
        'mode': statistics.mode(data) if len(set(data)) < len(data) else None,
        'std_dev': statistics.stdev(data) if len(data) > 1 else 0,
        'min': min(data),
        'max': max(data),
        'range': max(data) - min(data),
        'count': len(data)
    }

# Test the function
if __name__ == "__main__":
    sample_data = [1, 2, 3, 4, 5, 5, 6, 7, 8, 9, 10]
    result = analyze_data(sample_data)
    print("Analysis Result:", result)
```

### Test Cases for Data Analysis

```python
# Test valid data
data = [1, 2, 3, 4, 5]
result = analyze_data(data)
assert result['mean'] == 3.0
assert result['median'] == 3.0
assert result['min'] == 1
assert result['max'] == 5

# Test error handling
try:
    analyze_data([])
    assert False, "Should raise ValueError for empty data"
except ValueError:
    pass

try:
    analyze_data([1, 2, "invalid"])
    assert False, "Should raise ValueError for non-numeric data"
except ValueError:
    pass

print("All data analysis tests passed!")
```

## Best Practices for Python Evaluation

1. **Type Hints**: Use type annotations for better code clarity
2. **Documentation**: Include docstrings for functions
3. **Error Handling**: Test both success and failure cases
4. **Edge Cases**: Test with empty data, single values, etc.
5. **Performance**: Include timing tests for computational functions
6. **Imports**: Test that all required modules are available
7. **PEP 8**: Follow Python style guidelines

## Common Python Testing Patterns

### Unit Testing Structure
```python
def test_function_name():
    # Arrange - set up test data
    input_data = [1, 2, 3]
    expected_result = 6

    # Act - call the function
    actual_result = sum_function(input_data)

    # Assert - verify the result
    assert actual_result == expected_result, f"Expected {expected_result}, got {actual_result}"
```

### Exception Testing
```python
def test_error_handling():
    try:
        function_that_should_fail(invalid_input)
        assert False, "Expected an exception"
    except ExpectedException as e:
        assert str(e) == "Expected error message"
        print("Exception handling test passed")
```

This comprehensive testing approach ensures your Python code is robust, efficient, and maintainable.