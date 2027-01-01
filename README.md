# proofrun-mcp

An MCP server that lets an AI assistant run tests against code it has written, and check the structure and syntax of a project.

> **Early development. There is no sandbox yet.** `run_tests` executes code directly on your machine with your user's permissions. Only use it with code you trust. Running code in a container is the next milestone.

## What works today

- Run test programs in JavaScript, TypeScript, Python, Java, Go, Rust, C and C++
- Check a snippet's syntax without running it
- Detect a project's frontend, backend and database
- Check the syntax of a project's JavaScript, TypeScript, JSON and Python files
- Extract requirements from a product requirements document (PRD)

Requirements are listed as `not_verified`, because the server does not run your project yet. Verifying them with evidence is the goal; see [tasks/open-source-readiness.md](tasks/open-source-readiness.md).

## Install

Requires Node.js 18.19 or later, plus the toolchain of each language you want to run (`python3`, `java`, `go`, `rustc`, `gcc`, `g++`). JavaScript and TypeScript need nothing extra.

```bash
npm install
npm run build
```

Add the server to your MCP client's configuration:

```json
{
  "mcpServers": {
    "proofrun": {
      "command": "node",
      "args": ["/absolute/path/to/this/repo/dist/server.js"]
    }
  }
}
```

The server communicates over stdio only. Logs go to stderr.

## Tools

| Tool | Runs code? | Purpose |
|---|---|---|
| `submit_code` | No | Save files to a workspace and return a `submissionId` |
| `run_tests` | **Yes** | Run test programs inside that workspace |
| `get_results` | No | Return past results, success rate and timings |
| `validate_code` | No | Check one snippet's syntax |
| `analyze_project_structure` | No | Detect frameworks, database, tests and docs |
| `evaluate_fullstack_project` | No | Structure, syntax problems and the list of PRD requirements |

A test passes when its program exits with code 0. In JavaScript use `node:assert`: a failing `console.assert` prints a message but still exits with 0.

```json
{
  "submissionId": "id returned by submit_code",
  "testCases": [
    {
      "name": "adds numbers",
      "language": "javascript",
      "testCode": "require('node:assert').equal(require('./add')(1, 2), 3)",
      "timeout": 5000
    }
  ]
}
```

The server also provides the resources `code://submissions`, `code://results` and `code://metrics`, and the prompts `generate_tests` and `code_review`.

## Configuration

Set these as environment variables in your MCP client's configuration.

| Variable | Default | Meaning |
|---|---|---|
| `MCP_LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `MCP_TIMEOUT` | `30000` | Default time limit for each compile or run step, in milliseconds |
| `MCP_WORKSPACE` | `mcp-test-suite` in the system temp directory | Where submitted files are written |

## Security

- File paths that leave the submission directory are rejected.
- Executed code receives a short list of environment variables, not the server's full environment.
- A test that exceeds its time limit is killed along with its child processes.

None of this is isolation: executed code can still read your files and use the network. `MCP_ENABLE_DOCKER=true` makes the server refuse to start, because container execution does not exist yet.

## Development

```bash
npm run dev
npm test
npm run lint
npm run typecheck
```

Java, Rust, Go, C and C++ tests are skipped when the toolchain is not installed.

## License

MIT
