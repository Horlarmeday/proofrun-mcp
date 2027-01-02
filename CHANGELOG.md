# Changelog

Notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `run_project` and `get_project_run`: run a local Node.js, Python, Go or Rust project in a sandbox
- `env` option with placeholder environment variables for `run_project`
- `allowBuildNetwork` option for builds that download files, and a note on steps that failed because the network was off
- `verify_requirements` and the `verify_prd` prompt: check PRD requirements against tests that ran
- A Docker sandbox for all executed code, and `proofrun-mcp setup` to install its images
- Validated tool inputs and structured outputs
- `cancel_project_run`, support for MCP cancellation, and progress messages for `run_project`, `get_project_run` and `run_tests`

### Fixed

- Containers, volumes and submitted files are removed when the server stops, and after a crash by the next server that is used
- Framework and database detection reads declared dependencies instead of searching text. What is not declared is reported as unknown, and the API routes of a Next.js app are reported as a `nextjs` backend
- PRD reading: wrapped text is joined, and out-of-scope, background and design sections are no longer read as requirements

### Changed

- The package is named `proofrun-mcp`
- Requires Node.js 20 or later, and Docker
- Work that is unfinished when the client disconnects is cancelled

### Removed

- Simulated tests, compliance percentages and code quality scores that were not based on measurements
- The unused `MCP_PORT`, `MCP_HOST` and `MCP_ENABLE_DOCKER` settings
- The Docker image of the server itself
