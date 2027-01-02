# proofrun-mcp

An MCP server that lets an AI assistant run a project's tests in a sandbox, and show which product requirements those tests prove.

> **Early development.** Tested on macOS and Linux, but not yet on Windows.

## What works today

- Run a local Node.js, Python, Go or Rust project's own build, lint, typecheck and tests
- Run test programs in JavaScript, TypeScript, Python, Java, Go, Rust, C and C++
- Check a snippet's syntax without running it
- Detect a project's frontend, backend and database
- Check the syntax of a project's JavaScript, TypeScript, JSON and Python files
- Check the requirements in a product requirements document (PRD) against tests that really ran

Planned work is listed in [tasks/open-source-readiness.md](tasks/open-source-readiness.md).

## Install

Requires Node.js 20 or later and [Docker](https://docs.docker.com/get-docker/).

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
| `cancel_project_run` | No | Stop a project run and remove its container and files |
| `verify_requirements` | No | Mark each PRD requirement verified, failed or not verified |
| `submit_code` | No | Save files to a workspace and return a `submissionId` |
| `run_tests` | **Yes** | Run test programs inside that workspace |
| `get_results` | No | Return past results, success rate and timings |
| `validate_code` | No | Check one snippet's syntax |
| `analyze_project_structure` | No | Detect frameworks and database from declared dependencies, and count tests and docs |
| `evaluate_fullstack_project` | No | Structure, syntax problems and the list of PRD requirements |

### Running a project

Give `run_project` the absolute path of a folder that contains `package.json`, `pyproject.toml`, `requirements.txt`, `setup.py`, `go.mod` or `Cargo.toml`. It copies the project into a container, installs the dependencies, and runs the commands the project defines. Your folder is never modified. For a repository with several projects, run each folder separately.

Some builds download files, such as Next.js apps that use Google Fonts. These fail because the network is off, and the step's `note` says so. To allow it, set `allowBuildNetwork: true`. Tests still run offline.

Some projects need environment variables just to build. Because `.env` files are not copied, pass placeholder values with `env`, such as `{ "DATABASE_URL": "postgresql://user:password@localhost:5432/placeholder" }`. Every step except install receives them. **Do not pass real secrets:** the project's code can read them, and a build with `allowBuildNetwork` could send them elsewhere.

Long runs return `status: "running"` and a `runId`; call `get_project_run` until it finishes, or `cancel_project_run` to stop it. Cancelling the `run_project` request itself also stops the run. Clients that ask for progress get a message as each step starts. Individual test results are available for Jest, Vitest, pytest, `go test` and `cargo test`. Other runners report only pass or fail.

Projects run in the standard image for their language, so tests that need a database, a browser or another language's tools will fail.

### Verifying requirements

The `verify_prd` prompt walks an assistant through these steps:

1. Run the project with `run_project`. For a project in several folders, run each one.
2. Call `get_project_run` with `includeTests: true` to list every test by name.
3. Call `verify_requirements` with the PRD and the run IDs to list the requirement IDs.
4. Call it again, citing the tests that prove each requirement.

| Cited tests | Requirement |
|---|---|
| All passed | `verified` |
| At least one failed | `failed` |
| None cited, or one was skipped or not found | `not_verified` |

The server checks that the cited tests exist and passed in a real run. **It cannot judge whether a test really covers a requirement.** Every result names its tests so that a person can, and `reusedTests` lists tests cited for more than one requirement.

Requirements are read from list items, and from sentences containing must, should, will or shall. If the document has headings such as Requirements, User Stories, Features or Acceptance Criteria, only those sections are read. Sections such as Out of Scope and Background are always skipped. `ignoredSections` lists everything that was left out. An ID depends on the requirement's text, so editing a requirement discards its old evidence.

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

### What is cleaned up

Submitted files last until the server stops. When the client disconnects or the server is told to stop, it cancels unfinished work and removes its containers, volumes and submitted files.

If the server crashes, the next server to receive a submission or run a project removes what was left. It skips anything that belongs to another running server. If it cannot tell, for example because the computer's name has changed, containers stop at their time limit and volumes are removed after two hours, but submitted files stay in `MCP_WORKSPACE`.

## Security

Submitted code only ever runs in a container that has:

- no network access, except while `run_project` installs dependencies, or builds with `allowBuildNetwork`
- no access to your files, except a read-only copy of what was submitted
- a read-only system, no Linux capabilities and a non-root user
- limits of 1 GB memory, 2 CPUs, 256 processes and the test's time limit

`run_project` differs in these ways:

- The network is on while dependencies install, and off for every later step. `allowBuildNetwork` also turns it on for the build step. Install scripts run during that time and can reach the internet and your local network.
- Each step has 3 GB of memory and 10 minutes.
- Files ignored by git are not copied. Files that look like secrets, such as `.env` and private keys, are not copied either, and are listed in `withheldFiles`. This goes by file name, so a secret inside an ordinary source file is copied.
- Disk usage is not limited.

Syntax checks for C, C++, Go, Java and Rust run in the same kind of container. JavaScript, TypeScript, JSON and Python are parsed on your machine without being executed.

Containers share the host's kernel, so this is strong isolation but not a virtual machine. [SECURITY.md](SECURITY.md) lists the known limits and how to report a problem. 
## Development

```bash
npm run dev
npm test
npm run lint
npm run typecheck
```

Tests for a language are skipped when its container image is not installed.

See [CONTRIBUTING.md](CONTRIBUTING.md) to get involved.

## License

[MIT](LICENSE)
