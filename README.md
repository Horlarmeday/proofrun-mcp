# proofrun-mcp

An MCP server that lets an AI assistant run tests against code it has written, and check the structure and syntax of a project.

> **Early development.** Code runs in locked-down containers, but the server cannot verify requirements yet.

## What works today

- Run a local Node.js, Python, Go or Rust project's own build, lint, typecheck and tests
- Run test programs in JavaScript, TypeScript, Python, Java, Go, Rust, C and C++
- Check a snippet's syntax without running it
- Detect a project's frontend, backend and database
- Check the syntax of a project's JavaScript, TypeScript, JSON and Python files
- Extract requirements from a product requirements document (PRD)

Requirements are listed as `not_verified`, because test results are not linked to requirements yet. That is the next step; see [tasks/open-source-readiness.md](tasks/open-source-readiness.md).

## Install

Requires Node.js 18.19 or later and [Docker](https://docs.docker.com/get-docker/).

```bash
npm install
npm run build
node dist/server.js setup javascript python
```

`setup` downloads the container images for the languages you name, or for every language if you name none (several GB). Images are never downloaded during a tool call.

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
| `run_project` | **Yes** | Install and test a project folder on this machine |
| `get_project_run` | No | Progress or result of `run_project` |
| `submit_code` | No | Save files to a workspace and return a `submissionId` |
| `run_tests` | **Yes** | Run test programs inside that workspace |
| `get_results` | No | Return past results, success rate and timings |
| `validate_code` | No | Check one snippet's syntax |
| `analyze_project_structure` | No | Detect frameworks, database, tests and docs |
| `evaluate_fullstack_project` | No | Structure, syntax problems and the list of PRD requirements |

### Running a project

Give `run_project` the absolute path of a folder that contains `package.json`, `pyproject.toml`, `requirements.txt`, `setup.py`, `go.mod` or `Cargo.toml`. It copies the project into a container, installs the dependencies, and runs the commands the project defines. Your folder is never modified. For a repository with several projects, run each folder separately.

Long runs return `status: "running"` and a `runId`; call `get_project_run` until it finishes. Individual test results are available for Jest, Vitest, pytest, `go test` and `cargo test`. Other runners report only pass or fail.

Projects run in the standard image for their language, so tests that need a database, a browser or another language's tools will fail.

### Running snippets

Each test runs in its own container with a fresh copy of the submitted files, and up to five run at once. Tests cannot see each other's changes, and third-party packages are not installed.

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

Submitted code only ever runs in a container that has:

- no network access, except while `run_project` installs dependencies
- no access to your files, except a read-only copy of what was submitted
- a read-only system, no Linux capabilities and a non-root user
- limits of 1 GB memory, 2 CPUs, 256 processes and the test's time limit

`run_project` differs in these ways:

- The network is on while dependencies install, and off for every later step. Install scripts run during that time and can reach the internet and your local network.
- Each step has 3 GB of memory and 10 minutes.
- Files ignored by git are not copied. Files that look like secrets, such as `.env` and private keys, are not copied either, and are listed in `withheldFiles`. This goes by file name, so a secret inside an ordinary source file is copied.
- Disk usage is not limited.

Syntax checks for C, C++, Go, Java and Rust run in the same kind of container. JavaScript, TypeScript, JSON and Python are parsed on your machine without being executed.

Containers share the host's kernel, so this is strong isolation but not a virtual machine. 
## Development

```bash
npm run dev
npm test
npm run lint
npm run typecheck
```

Tests for a language are skipped when its container image is not installed.

## License

MIT
