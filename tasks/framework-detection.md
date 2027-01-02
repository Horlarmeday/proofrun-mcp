# Better framework detection

Status: approved and implemented on 2027-01-02, on branch `framework-detection`.
Item 2 of [next-steps.md](next-steps.md). Complexity: S = small, M = medium, L = large.

## What happens today

Measured on 2027-01-02 by running the current analyzer:

| Input | Reported | Correct |
|---|---|---|
| This repository | PostgreSQL with Prisma | No database |
| The trial project (Next.js, Prisma, `@prisma/adapter-pg`) | Redis; build tool Vite | PostgreSQL; no declared Vite |
| README containing "jpg" | PostgreSQL | No database |
| Preact with Vitest | React, Vite | Unknown framework, no Vite |
| Vue with a package named `react-to-vue` | React | Vue |
| Koa with `fastify-plugin` | Fastify | Koa |
| Go module named `engine`, using chi | Gin | Unknown |
| Flask, with the comment `# moved from django` | Django | Flask |
| Prisma schema for PostgreSQL, docs mention MongoDB | MongoDB with Mongoose | PostgreSQL with Prisma |
| CLI named `react-free-cli`, no dependencies | A frontend | Neither |

From reading the code: any Java project with a Maven or Gradle file is called Spring.

## Design

1. **Read what is declared.** A new `src/core/manifests.ts` turns each manifest into a set of exact dependency names: `package.json`, `requirements*.txt`, `pyproject.toml` (PEP 621, dependency groups and Poetry), `go.mod`, `pom.xml` and `build.gradle(.kts)`. Comments, descriptions and project names are never read as dependencies.
2. **Match exact names in lookup tables**, for example `pg`, `postgres` and `@prisma/adapter-pg` for PostgreSQL. Go modules match by path, with or without a `/v2` style suffix. Spring matches the group `org.springframework` and those below it.
3. **Structured files may add facts.** A Prisma `datasource` block names the database, and a file named exactly `next.config.*`, `vite.config.*` and so on names the tool. Source text and docs are not searched.
4. **Say unknown when nothing is declared.** This follows the rule that nothing is invented.

The tool's output fields do not change, only the answers.

## Tasks

- [x] 1. (M) Add `manifests.ts` with its own tests. Accept: each format gives exact names, comments are ignored, and a malformed manifest gives no dependencies and a warning, not an error
- [x] 2. (M) Detect frontend, backend, build tool and test framework from those names. Accept: the framework rows above give the correct answer
- [x] 3. (M) Detect the database and ORM from those names and the Prisma schema. A main database is preferred to Redis, and file order does not change the answer. Accept: the database rows above give the correct answer
- [x] 4. (M) Choose the frontend and backend folders from declared dependencies and file types, without searching for words such as "component" or "connection". Accept: the existing folder tests pass unchanged, and `react-free-cli` is neither
- [x] 5. (S) Use the nearest manifest, so that a monorepo's root or sibling package does not decide another package's framework. Accept: a workspace test with two packages
- [x] 6. (S) Update CHANGELOG, README if needed, and `next-steps.md`. Add a review section here

## Testing

- Every row above becomes a test and is seen to fail before the change
- Repeat the measurement on this repository and the trial project, through the real `analyze_project_structure` tool over stdio
- Before: 140 tests pass
- Run everything locally, then open one pull request, to keep CI use low

## Decisions (approved 2027-01-02, as recommended)

1. **Add `smol-toml` to read `pyproject.toml`?** Recommended. Hand-written TOML matching is the kind of guessing this work removes. The cost is one more runtime dependency.
2. **A Next.js app with API routes:** the trial project was reported as full stack, with a backend of `unknown` in `src/app/api`. Recommended: keep it as full stack and name the backend framework `nextjs`.
3. **Projects sent without a manifest** would be reported as `unknown` or no database, even if the source imports a framework. Recommended, and the tool description would ask for manifests to be included. The alternative is to parse imports as well, which is a larger change.

## Not included

- New frameworks beyond those already supported, such as Preact or chi
- Reporting more than one database
- Any change to `run_project`, which has its own manifest reading

## Review

### Changes
- `core/manifests.ts` (new): reads exact dependency names from each manifest
- `core/signatures.ts` (new): the tables that link package names to frameworks, tools and databases
- `core/project-analyzer.ts`: folders, frameworks and databases come from those names, config file names and file types
- `server.ts`: the tool description asks for manifests. Output fields are unchanged
- `smol-toml` is a new runtime dependency

### Evidence
- 24 of the 29 new detection tests failed on the old code; all pass now
- 183 tests pass (140 before), and the existing tests are unchanged. Lint, typecheck and build are clean
- Through `analyze_project_structure` over stdio: this repository has no frontend, backend or database. The trial project is Next.js with a `nextjs` backend in `src/app/api`, and PostgreSQL with Prisma

### Deviations
- Manifests and Prisma schemas in test, example, docs and vendored folders are ignored, so that a library's demo does not decide its framework
- A package with any folder name is found if its manifest declares a framework. Before, only names such as `web` or `api` were considered
- `.vue` and `.svelte` files still identify their framework when no manifest does
- Indirect requirements in `go.mod` are ignored, because the project does not use them itself

### Known limits
- Not read: Gradle version catalogs, Maven properties, `setup.py`, `Pipfile` and `Cargo.toml`
- Django's default SQLite database needs no driver, so it is not reported
- An ORM without a known driver gives the database as `unknown`
- If several main databases are declared, one is reported, in the order PostgreSQL, MySQL, MongoDB, SQLite
