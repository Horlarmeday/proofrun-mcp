# MCP Code Evaluator Server

A robust Model Context Protocol (MCP) server for evaluating AI-generated code with comprehensive testing, performance metrics, and IDE integration.

## Features

- ✅ **Secure Code Execution**: Native process execution with optional Docker sandboxing
- ✅ **Multi-Language Support**: JavaScript, TypeScript, Python, Java, Go, Rust, C/C++
- ✅ **Comprehensive Testing**: Automated test generation and execution
- ✅ **Performance Metrics**: Detailed execution time, memory usage, and quality metrics
- ✅ **IDE Integration**: First-class support for Cursor, Claude Desktop, and other AI-enabled IDEs
- ✅ **Real-time Reporting**: Live test execution results and detailed reports

## Quick Start

### Installation

```bash
npm install
npm run build
```

### Development

```bash
npm run dev
```

### Production

```bash
npm start
```

## IDE Integration

### Cursor IDE

1. Copy the configuration from `configs/cursor-ide.json`
2. Add to your Cursor IDE MCP settings
3. Restart Cursor IDE
4. The code evaluator will be available as MCP tools

### Claude Desktop

1. Update the path in `configs/claude-desktop.json` to match your installation
2. Add the configuration to your Claude Desktop settings
3. Restart Claude Desktop

### Other IDEs

For IDEs that support HTTP/WebSocket connections, you can use the REST API endpoints:

- `POST /api/submit` - Submit code for evaluation
- `POST /api/test` - Run tests
- `GET /api/results/:id` - Get results

## MCP Tools Available

### `submit_code`
Submit code files for evaluation:
```json
{
  "files": [
    {
      "path": "main.js",
      "content": "console.log('Hello World');",
      "language": "javascript"
    }
  ],
  "metadata": {
    "description": "Simple hello world program",
    "requirements": "Should print 'Hello World' to console"
  }
}
```

### `run_tests`
Execute tests on submitted code:
```json
{
  "submissionId": "uuid-here",
  "testCases": [
    {
      "name": "Hello World Test",
      "testCode": "console.log('Testing...');",
      "language": "javascript"
    }
  ]
}
```

### `get_results`
Retrieve execution results and metrics:
```json
{
  "submissionId": "uuid-here"
}
```

### `validate_code`
Validate code syntax:
```json
{
  "code": "console.log('Hello');",
  "language": "javascript"
}
```

## MCP Resources

- `code://submissions` - List all code submissions
- `code://results` - All test execution results
- `code://metrics` - Performance and quality metrics

## Configuration

Set environment variables to customize behavior:

```bash
# Server configuration
export MCP_PORT=3000
export MCP_HOST=localhost
export MCP_LOG_LEVEL=info

# Execution settings
export MCP_TIMEOUT=30000
export MCP_WORKSPACE=/tmp/mcp-evaluator
export MCP_ENABLE_DOCKER=false
```

## Supported Languages

| Language   | Execution | Validation | Test Generation |
|-----------|-----------|------------|-----------------|
| JavaScript | ✅        | ✅         | ✅              |
| TypeScript | ✅        | ✅         | ✅              |
| Python     | ✅        | ✅         | ✅              |
| Java       | ✅        | ✅         | ⚠️              |
| Go         | ✅        | ✅         | ⚠️              |
| Rust       | ✅        | ✅         | ⚠️              |
| C/C++      | ✅        | ⚠️         | ⚠️              |

## Example Usage

### Basic Code Evaluation

```typescript
// Submit code through MCP tool
const submission = await mcpClient.callTool('submit_code', {
  files: [{
    path: 'fibonacci.js',
    content: `
      function fibonacci(n) {
        if (n <= 1) return n;
        return fibonacci(n - 1) + fibonacci(n - 2);
      }
      module.exports = fibonacci;
    `,
    language: 'javascript'
  }],
  metadata: {
    description: 'Fibonacci sequence generator',
    requirements: 'Should return correct fibonacci numbers'
  }
});

// Run tests
const testResults = await mcpClient.callTool('run_tests', {
  submissionId: submission.submissionId,
  testCases: [{
    name: 'Fibonacci Test',
    testCode: `
      const fib = require('./fibonacci');
      console.assert(fib(0) === 0, 'fib(0) should be 0');
      console.assert(fib(1) === 1, 'fib(1) should be 1');
      console.assert(fib(5) === 5, 'fib(5) should be 5');
      console.log('All fibonacci tests passed!');
    `,
    language: 'javascript'
  }]
});

// Get comprehensive results
const results = await mcpClient.callTool('get_results', {
  submissionId: submission.submissionId
});
```

## Architecture

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   IDE Client    │◄──►│   MCP Server     │◄──►│  Code Executor  │
│  (Cursor, etc.) │    │  (JSON-RPC 2.0)  │    │   (Native/Docker)│
└─────────────────┘    └──────────────────┘    └─────────────────┘
                              │
                              ▼
                       ┌──────────────────┐
                       │  Test Manager    │
                       │  Metrics Collector│
                       │  Report Generator │
                       └──────────────────┘
```

## Security

- **Process Isolation**: Each code execution runs in isolated processes
- **Resource Limits**: Configurable CPU, memory, and time limits
- **Sandboxing**: Optional Docker container execution
- **Workspace Cleanup**: Automatic cleanup of temporary files

## Development

### Project Structure

```
src/
├── server.ts              # Main MCP server
├── types/                 # TypeScript type definitions
├── core/
│   ├── evaluator.ts       # Code evaluation engine
│   ├── test-manager.ts    # Test case management
│   └── metrics.ts         # Performance metrics
├── config/
│   └── server.ts          # Server configuration
└── utils/
    └── logger.ts          # Logging utilities
```

### Testing

```bash
npm test
```

### Linting

```bash
npm run lint
npm run typecheck
```

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new functionality
5. Run the test suite
6. Submit a pull request

## License

MIT License - see LICENSE file for details