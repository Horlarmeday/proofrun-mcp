# What is left to build

Written 2027-01-02. History, decisions and evidence for the finished work are in [open-source-readiness.md](open-source-readiness.md).

## Where things stand

- The main features are merged to `main`: sandboxed tests (`run_tests`), real project runs (`run_project`, `get_project_run`) and requirement checking (`verify_requirements`, with the `verify_prd` prompt).
- Tried on one real project, a Next.js app with 961 tests and a 61-story PRD. That led to the PRD reader rewrite, `allowBuildNetwork` and `env`.
- Not yet tried: an assistant using the tools unaided. So far scripts have driven them. Watch whether it picks honest evidence and whether the tool descriptions are clear.
- Not released to npm, by choice.

## Build next

Suggested order: item 2 first, because it fixes an existing weakness.

### 1. Cleanup and cancel (done)

- [x] Finished on 2027-01-02. See [cleanup-and-cancel.md](cleanup-and-cancel.md)

### 2. Better framework detection (medium, M)

- [ ] Read dependencies from parsed manifests in `src/core/project-analyzer.ts` instead of searching text. For example, any file containing "pg" counts as PostgreSQL, and any package name containing "react" counts as React

Accept: tests with misleading names and comments give the right answer.

### 3. Save results (high, M)

- [ ] Keep runs and verification results after the server stops. They are in memory today: `runs` in `project-runner.ts`, `submissions` and `results` in `evaluator.ts`, `metrics` in `metrics.ts`
- [ ] Show what changed since the last check: newly verified, newly failed, no longer proven

Decide first: where to store them, and how to treat evidence from before the code changed. Old evidence must never look current.

### 4. Sample projects with known defects (medium, M)

- [ ] Add small good and broken projects, and check in CI that broken ones never get a good result

### 5. Test coverage (medium, M)

- [ ] Report coverage for the supported test frameworks, only when it was really measured

### When someone asks

- [ ] Windows support and CI
- [ ] Java projects in `run_project`
- [ ] Databases and browsers for tests that need them
- [ ] A limit on disk usage during project runs

## Before launch

- [ ] First npm release, suggested as `0.1.0` (`package.json` says `1.0.0`). The name `proofrun-mcp` was free on 2027-01-01
- [ ] Automated releases with provenance, and a listing in the MCP registry
- [ ] Demo recording and labelled starter issues

## Known limits to keep in mind

- The server confirms that a cited test passed, not that it proves the requirement. An irrelevant test that is cited once is not flagged
- Test names can claim more than the test checks. The trial project had two such tests, so read the test code before citing it
- Five Dependabot alerts remain, for `glob` and `minimatch` inside Jest. There was no compatible fix, and they do not affect the published package
