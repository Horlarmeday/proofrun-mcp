# Contributing

Bug reports, ideas and pull requests are welcome. For a large change, open an issue first so we can agree on the approach.

## Setup

You need Node.js 20 or later and Docker.

```bash
npm install
npm run build
node dist/server.js setup
```

`setup` downloads about 4 GB of container images. To save space, name only the languages you need, such as `setup javascript python`. Tests for the others are skipped.

## Before you open a pull request

```bash
npm run lint
npm run typecheck
npm test
```

Set `PROOFRUN_REQUIRE_IMAGES=1` to make a missing image fail the tests instead of skipping them, as CI does.

- Add a test that fails without your change.
- Update the README when behaviour changes, and add a line to `CHANGELOG.md`.
- Keep comments rare. Use one only where the code cannot explain itself.

## Two rules for this project

1. **Never report a result that was not measured.** If the server could not check something, it says so.
2. **Never run submitted or project code outside the sandbox.** Parsing it is fine; executing it is not.

## Where things are

| Path | Purpose |
|---|---|
| `src/server.ts`, `src/schemas.ts` | MCP tools with their inputs and outputs |
| `src/core/sandbox.ts` | Runs one command in a container |
| `src/core/languages.ts` | Container image and commands for each language |
| `src/core/project-*.ts` | Detects, copies and runs projects |
| `src/core/test-reports.ts` | Reads test results from each framework |
| `src/core/requirement-verifier.ts` | Links requirements to test results |

By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).
