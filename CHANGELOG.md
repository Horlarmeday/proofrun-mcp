# Changelog

Notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `run_project` and `get_project_run`: run a local Node.js, Python, Go or Rust project in a sandbox
- `verify_requirements` and the `verify_prd` prompt: check PRD requirements against tests that ran
- A Docker sandbox for all executed code, and `proofrun-mcp setup` to install its images
- Validated tool inputs and structured outputs

### Changed

- The package is named `proofrun-mcp`
- Requires Node.js 20 or later, and Docker

### Removed

- Simulated tests, compliance percentages and code quality scores that were not based on measurements
- The unused `MCP_PORT`, `MCP_HOST` and `MCP_ENABLE_DOCKER` settings
- The Docker image of the server itself
