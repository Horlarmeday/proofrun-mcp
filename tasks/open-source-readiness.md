# Open-source readiness plan

Status: Phase 1 complete on branch `phase-1-honest-and-working`. Phase 2 in progress.
Complexity: S = small, M = medium, L = large.

## Decisions (2027-01-01)

- [x] Product direction: evidence-based PRD checking
- [x] Sandbox: require a container for untrusted code
- [x] Package name: `proofrun-mcp` (not on the npm registry when checked)
- [x] License: MIT, copyright Mahmud Ajao

## Phase 1: Make it honest and working

- [x] (S) Send all logs to stderr. Accept: a session produces zero non-JSON lines on stdout
- [x] (S) Fix Jest under `"type": "module"` and `.js` import resolution. Accept: all 6 suites load
- [x] (M) Fix the 11 failing tests, deciding case by case whether the code or the test is wrong. Accept: suite is green
- [x] (S) Fix the 9 lint errors. Accept: `npm run lint` exits 0
- [x] (S) Reject file paths that leave the submission directory. Accept: `../../x` is refused, with a test
- [x] (S) Stop passing the server's environment to executed code. Accept: a canary variable is not visible
- [x] (M) Replace `split(' ')` commands with separate compile and run steps. Accept: Java, Rust, C and C++ hello-world pass
- [x] (S) Return an error for unsupported languages. Accept: `cobol` does not report success
- [x] (S) Start correctly when launched through a symlink (npm/npx bin). Accept: an installed bin answers `initialize`
- [x] (M) Remove simulated checks and invented scores (build, render, health, connectivity, database, PRD, complexity, maintainability, coverage). Accept: no check passes without examining the project
- [x] (S) Connect `MetricsCollector` to `run_tests`. Accept: `get_results` returns metrics
- [x] (S) Implement `prompts/get`, or stop advertising prompts
- [x] (S) Remove unused dependencies (chokidar, express, ws, child_process, tmp)
- [x] (S) Remove the unused `port` and `host` settings

## Phase 2: Make it useful

- [x] (M) Upgrade the MCP SDK from 0.5.0 to 1.x with validated tool inputs and structured output
- [x] (L) Accept a local project path, so clients do not have to send every file's content
- [x] (L) Detect and run the project's real install, build, lint and test commands; parse framework results
- [ ] (M) Report test coverage
- [x] (L) Container sandbox: no network by default, CPU, memory, process and output limits, whole-process-tree timeout
- [x] (L) PRD compliance with evidence: each requirement is verified, failed or not verified, and links to the test or code behind it
- [ ] (M) Parse manifests for framework detection instead of substring matching
- [x] (S) Honour `maxConcurrentExecutions`
- [ ] (M) Add workspace cleanup, progress and cancellation

## Phase 3: Make it a credible open-source project

- [x] (S) LICENSE, SECURITY.md with a threat model, CONTRIBUTING.md, CODE_OF_CONDUCT.md, CHANGELOG.md
- [x] (S) package.json: name, author, repository, `bin`, `files`; commit to one package manager
- [x] (M) CI on Linux and macOS across Node 20, 22 and 24: lint, typecheck, test, build, audit
- [x] (M) Confirm the first CI run on GitHub
- [ ] (M) Windows support and CI
- [x] (M) End-to-end tests over stdio (raw protocol in the suite; the official client was used by hand)
- [ ] (M) Fixture projects with known defects. Accept: broken fixtures score badly and good ones score well
- [x] (S) Delete the old server Docker image, which the sandbox made obsolete
- [x] (M) Correct README, setup docs and examples; delete the two summary documents whose claims were wrong (done in Phase 1)
- [x] (S) Issue and PR templates
- [ ] (S) Labelled starter issues and a demo recording
- [x] (S) Turn on private vulnerability reporting in the GitHub settings, which SECURITY.md relies on
- [ ] (M) Automated releases to npm with provenance, and a listing in the MCP registry

## Review: open-source project files

- Added the license, security policy, contributing guide, code of conduct, changelog, templates, Dependabot and CI
- Node.js 20 is now the minimum, because 18 no longer receives security fixes
- npm is the only package manager; the unused yarn setting was removed
- `npm run lint` now covers files directly in `src/`, which most shells skipped
- Evidence: 118 tests pass on macOS with every image; 114 pass in a Linux container with its own Docker engine (Java and Rust not loaded); 90 pass with no Docker, and the rest skip

## Review: requirement verification

### Changes
- `core/requirement-verifier.ts` and the `verify_requirements` tool: link requirements to tests from real runs
- `verify_prd` prompt: guides an assistant through the workflow
- `get_project_run` can list every test by name
- Requirement IDs are derived from the requirement's text instead of being random

### Decisions
- The assistant cites the tests and the server checks them (approved by the owner). The server never guesses a link
- One failed test fails the requirement; a skipped or missing test leaves it not verified
- There is no percentage score: counts and named tests only

### Evidence
- All 118 tests pass with every language image installed; lint and typecheck are clean
- A shop with a Jest frontend and a pytest backend was checked against one PRD through the official MCP client: a planted bug was reported as failed and an invented test name as not verified
- An irrelevant test cited on purpose was accepted as evidence, and appeared in `reusedTests` only because another requirement cited it too
- yarn projects install and run

### Known limits
- The server cannot tell whether a cited test really covers the requirement
- Results are kept in memory, so they are lost when the server stops
- The PRD reader treats every list item under a heading as a requirement

## Review: running real projects

### Changes
- `core/project-files.ts`: lists files through git, and withholds files that look like secrets
- `core/project-plan.ts`: detects Node.js, Python, Go and Rust projects and their commands
- `core/project-runner.ts`: runs each step in its own container on a shared temporary volume
- `core/test-reports.ts`: reads individual results from Jest, Vitest, pytest, `go test` and `cargo test`
- New tools `run_project` and `get_project_run`

### Decisions
- Network access during install only, plus an optional build step setting that is off by default (both approved by the owner)
- Tool calls return within 45 seconds with a run ID, because many clients time out after 60
- Temporary volumes carry an expiry time, and the next run removes any left behind by a crash

### Evidence
- All 108 tests pass with every language image installed; lint and typecheck are clean
- Sample projects using npm, pnpm, pip, Go modules and Cargo ran with real dependencies, and their deliberate failures were reported by test name
- A probe project confirmed the network is on during install and off during tests
- The official MCP client completed a run longer than 45 seconds through get_project_run

### Known limits
- Install scripts can reach the local network as well as the internet
- Secrets are recognised by file name only
- Disk usage is not limited
- Services such as databases and browsers are not available
- Java projects are not supported yet

## Review: SDK upgrade and sandbox

### Changes
- `core/sandbox.ts`: one throwaway Docker container per test, with no network, a read-only system, an unprivileged user, and limits on memory, CPU, processes, time and output
- `setup.ts`: `proofrun-mcp setup [language...]` installs the container images
- `schemas.ts`, `server.ts`: MCP SDK 1.32 with validated inputs and structured outputs
- Dependencies: uuid removed, tsx back to a development dependency, zod added

### Decisions
- There is no native execution mode
- Images are never downloaded during a tool call, because that could exceed the client's timeout
- C, C++, Go, Java and Rust syntax checks run in the container, because compiler errors can quote host files
- Phase 1's environment allowlist was removed: submitted code no longer runs as a host process
- `success` was removed from tools where it was always true; failures use the MCP `isError` flag

### Evidence
- All 92 tests pass with every language image installed; lint and typecheck are clean; no known production vulnerabilities
- Tests cover network access, host files and environment, writes, memory, processes, output, timeouts and parallel isolation
- The installed package was driven by the official MCP client; a running container stopped by itself after the server was killed

### Known limits
- Not tested on Windows, Podman or rootless Docker. On Linux the server must not run as root
- Third-party packages are not available inside the sandbox; running real projects needs an install step
- Images are pinned by tag, not by digest

## Review: Phase 1

### Changes
- `utils/process.ts`: one runner for every child process, with a short environment allowlist and a timeout that kills the process group
- `core/languages.ts`: separate compile and run steps per language, without string splitting
- `core/syntax-checker.ts`: syntax checks that never execute the code
- `core/fullstack-evaluator.ts`: simulated tests and scores replaced by syntax problems and `not_verified` requirements
- `prompts.ts`: both advertised prompts now work
- Parser and analyzer: whole-word matching, whole sentences kept, prose ignored, root-level projects detected

### Decisions
- `core/test-manager.ts` and its tests were deleted: it only generated tests that always passed, and nothing else used it
- `evaluate_fullstack_project` has a new response shape; `prdCompliance` and `testSummary` are gone because they were invented
- `MCP_ENABLE_DOCKER=true` now stops the server from starting, because it previously implied a sandbox that did not exist
- TypeScript and tsx became runtime dependencies, so TypeScript works without npx downloading packages
- Minimum Node.js version is 18.19, needed for `node --import`
- Existing tests changed: assertions on invented values were replaced, and the full-stack tests were rewritten for the new response

### Evidence
- 72 tests pass, 2 skipped (Java and Rust are not installed locally); lint and typecheck are clean
- Java and Rust were run and validated in a throwaway `node:22-alpine` container
- The packed tarball was installed in an empty project and its command answered over stdio

### Known limits
- Windows was not tested
- The Docker image build was not touched or tested
