# Cleanup and cancel

Status: approved and implemented on 2027-01-02, on branch `cleanup-and-cancel`.
Item 1 of [next-steps.md](next-steps.md). Complexity: S = small, M = medium, L = large.

## What happens today

Measured on 2027-01-02 by stopping a server during a 25-second test step:

| How the server stops | Server process | Container | Volume | Submitted files |
|---|---|---|---|---|
| Client closes stdin | Keeps working until the run ends (21 s here) | Stops when the step ends | Removed when the run ends | Left behind |
| `SIGTERM` | Exits at once | Keeps running until the step ends | Left behind | Left behind |
| `SIGKILL` or a crash | Exits at once | Keeps running until the step ends | Left behind | Left behind |

Two points the backlog does not say:

- A container does stop by itself, but only when its step ends or reaches its limit, which is 10 minutes for a project step.
- The next run removes a left-over volume only once it is 2 hours old, so a crash followed by a new run does not meet the acceptance test.

The MCP SDK's client closes stdin, sends `SIGTERM` after 2 seconds and `SIGKILL` after 2 more. Shutdown therefore has about 4 seconds, and a later run must handle whatever is missed.

## Design

1. **One way to stop work.** An `AbortSignal` goes through `Sandbox.run`. Cancelling a run, cancelling a request and shutting down all use it.
2. **Owner labels.** Containers and volumes are labelled with the host name and process ID of their server, and its submissions go in one folder named the same way. A later run removes what belongs to a dead process on the same host. If the owner cannot be checked, or its process ID has been reused, volumes still expire after 2 hours.
3. **Never touch another live server's work.** The workspace folder can be shared, so a server deletes only its own folder and those of dead servers.

## Tasks

- [x] 1. (M) Stop sandbox jobs with an `AbortSignal`, in `sandbox.ts`. A queued job leaves the queue; a running one has its container removed. Removal repeats until `docker run` exits, because the container may not exist yet when the cancel arrives. Accept: cancelling while queued, while starting and while running leaves no container, and the next job still gets a slot
- [x] 2. (M) Add the `cancel_project_run` tool and a `cancelled` run status. It answers after the container and volume are gone. Cancelling a finished run changes nothing. Accept: no container or volume is left, unfinished steps are `skipped`, and `success` is false
- [x] 3. (S) Refuse a cancelled run as evidence in `verify_requirements`, with a message that says why. Accept: a test covers it
- [x] 4. (M) Support MCP cancellation. `run_tests` and `validate_code` stop their containers. `run_project` cancels the run, because the client never received its `runId`. `get_project_run` only stops waiting. Accept: each is tested over stdio with `notifications/cancelled`
- [x] 5. (S) Send progress when the client asks for it: one message per step for `run_project` and `get_project_run`, one per finished test for `run_tests`. Accept: values always increase, and nothing is sent without a `progressToken`
- [x] 6. (M) Clean up on exit: when stdin closes, and on `SIGINT`, `SIGTERM` and `SIGHUP`. Stop all work, remove the volumes and the server's own submissions folder, then exit. A second signal does not interrupt this, and a time limit stops it hanging if Docker does not answer. Accept: nothing is left within 4 seconds in the first two cases of the table
- [x] 7. (M) Clean up after a crash. Before its first submission and before each project run, a server removes what dead servers left. Accept: after `SIGKILL`, a new run removes the container, volume and folder at once, and a second live server's work is untouched
- [x] 8. (S) Replace `CodeEvaluator.cleanup()` so that it removes only the server's own folder. Accept: a neighbouring folder in the same workspace survives
- [x] 9. (S) Update README, CHANGELOG, `next-steps.md` and the tool count in the server test. Add a review section here

## Testing

- Each task gets tests that use real Docker, like the existing ones. Shutdown and crash tests start a real server process.
- Repeat the measurement above afterwards and record both results.
- Before: 125 tests pass; lint and typecheck are clean.
- Run everything locally, then open one pull request, to keep CI use low.

## Decisions (approved 2027-01-02)

1. **Cancelling the `run_project` call cancels the run.** The SDK's client also sends a cancel when its own time limit passes. Its default is 60 seconds and the server answers within 45, so this matters only for clients with a shorter limit.
2. **Closing stdin stops unfinished work.** Today the server finishes a run that nobody can read. Scripts that pipe requests in and close stdin at once would lose the results.
3. **Submissions last as long as the server.** There is no tool to delete one earlier.

## Not included

- Folders left directly in the workspace by earlier versions. They do not record an owner, so they must be deleted by hand.
- Keeping results after a restart, which is item 3 of the backlog.
- Disk limits.

## Review

### Changes
- `core/sandbox.ts`: jobs accept an `AbortSignal`, and containers carry an owner label
- `core/project-runner.ts`: `cancel()`, `close()`, the `cancelled` status and progress
- `core/evaluator.ts`: submissions go in the server's own folder; `close()` replaces `cleanup()`
- `core/owner.ts`, `core/leftovers.ts` (new): who owns what, and removal of what dead servers left
- `server.ts`: `cancel_project_run`, request cancellation, progress and shutdown
- `utils/process.ts`: child processes start in their own process group. Otherwise Ctrl-C would also stop the docker commands that do the cleanup

### Evidence
The first measurement, repeated on the new code:

| How the server stops | Before | After |
|---|---|---|
| Client closes stdin | Worked on for 21 s, submissions left | Exits in 0.3 s, nothing left |
| `SIGTERM` | Container, volume and submissions left | Exits in 0.3 s, nothing left |
| `SIGKILL` | All three left | All three left until the next server is used, which removes them |

- 140 tests pass (125 before); lint, typecheck and build are clean
- Tests start real servers and cover closing stdin, a repeated `SIGTERM`, Ctrl-C, a crash with a second live server, and cancelling jobs while queued, starting and running

### Deviations
- On a submission, the cleanup after a crash runs in the background, so that `submit_code` does not wait for Docker. A project run does wait for it

### Known limits
- Tested on macOS with Docker Desktop only. CI will be the first run on Linux
- If a dead server's process ID has been reused, or the host name has changed, its volumes expire after 2 hours but its submissions folder stays
- If Docker does not answer, shutdown gives up after 10 seconds and the next server cleans up
