#!/usr/bin/env node

import { randomUUID } from 'crypto';
import { createRequire } from 'module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { RequestHandlerExtra } from '@modelcontextprotocol/sdk/shared/protocol.js';
import { CallToolResult, ServerNotification, ServerRequest } from '@modelcontextprotocol/sdk/types.js';
import { loadConfig } from './config/server.js';
import { CodeEvaluator } from './core/evaluator.js';
import { FullStackEvaluator } from './core/fullstack-evaluator.js';
import { MetricsCollector } from './core/metrics.js';
import { PRDParser } from './core/prd-parser.js';
import { ProjectRun, ProjectRunner, runSucceeded } from './core/project-runner.js';
import { summarizeRequirements, verifyRequirements } from './core/requirement-verifier.js';
import { Sandbox } from './core/sandbox.js';
import { registerPrompts } from './prompts.js';
import * as schemas from './schemas.js';
import { setup } from './setup.js';
import { ProjectFile } from './types/index.js';
import { Logger } from './utils/logger.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };
const MAX_WAIT_MS = 45000;
const SHUTDOWN_LIMIT_MS = 10000;
const MAX_FAILURES = 25;
const MAX_FAILURE_LENGTH = 1500;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

function structured(payload: object): CallToolResult {
  const text = JSON.stringify(payload, null, 2);
  return { content: [{ type: 'text', text }], structuredContent: JSON.parse(text) };
}

function describeRun(run: ProjectRun, includeTests = false): CallToolResult {
  const { runId, status, error, ecosystem, withheldFiles, placeholderEnv, steps, tests } = run;
  const count = (wanted: string) => tests?.filter(test => test.status === wanted).length ?? 0;
  return structured({
    runId,
    status,
    error,
    ecosystem,
    success: status === 'running' ? null : runSucceeded(run),
    withheldFiles,
    placeholderEnv,
    steps,
    tests: tests && {
      total: tests.length,
      passed: count('passed'),
      failed: count('failed'),
      skipped: count('skipped'),
      failures: tests
        .filter(test => test.status === 'failed')
        .slice(0, MAX_FAILURES)
        .map(({ name, file, message }) => ({ name, file, message: message?.slice(0, MAX_FAILURE_LENGTH) })),
      ...(includeTests ? { all: tests.map(({ name, file, status }) => ({ name, file, status })) } : {})
    }
  });
}

const withLanguage = (files: Array<{ path: string; content: string; language?: string }>): ProjectFile[] =>
  files.map(file => ({ ...file, language: file.language ?? 'unknown' }));

function progressReporter({ _meta, sendNotification }: RequestHandlerExtra<ServerRequest, ServerNotification>) {
  const progressToken = _meta?.progressToken;
  if (progressToken === undefined) return undefined;
  return (progress: number, total: number, message: string): void => {
    sendNotification({ method: 'notifications/progress', params: { progressToken, progress, total, message } })
      .catch(() => undefined);
  };
}

function createServer(): { server: McpServer; close: () => Promise<void> } {
  const config = loadConfig();
  const logger = new Logger(config.logLevel);
  const sandbox = new Sandbox(config.maxConcurrentExecutions);
  const evaluator = new CodeEvaluator(config, logger, sandbox);
  const projectRunner = new ProjectRunner(sandbox, logger, config.workspaceDir);
  const prdParser = new PRDParser(logger);
  const projectEvaluator = new FullStackEvaluator(logger);
  const metricsCollector = new MetricsCollector();
  const server = new McpServer({ name: 'proofrun-mcp', version });

  server.registerTool('submit_code', {
    description: 'Save code files to a workspace so that run_tests can use them',
    inputSchema: schemas.submitCode.input,
    outputSchema: schemas.submitCode.output,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ files, metadata }) => {
    const submission = await evaluator.submitCode({ files: withLanguage(files), metadata });
    return structured({ submissionId: submission.id, files: submission.files.length });
  });

  server.registerTool('run_tests', {
    description: 'Run test programs against submitted code. Each test runs in its own container with no network access and a fresh copy of the files. A test passes when it exits with code 0, so use node:assert rather than console.assert in JavaScript.',
    inputSchema: schemas.runTests.input,
    outputSchema: schemas.runTests.output,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  }, async ({ submissionId, testCases }, extra) => {
    const results = await evaluator.runTests(submissionId, testCases, {
      signal: extra.signal,
      onProgress: progressReporter(extra)
    });
    metricsCollector.collectMetrics(submissionId, evaluator.getResults(submissionId));
    const passed = results.filter(result => result.success).length;
    return structured({
      success: passed === results.length,
      results,
      summary: { total: results.length, passed, failed: results.length - passed }
    });
  });

  server.registerTool('get_results', {
    description: 'Get every test result and the timings recorded for a submission',
    inputSchema: schemas.getResults.input,
    outputSchema: schemas.getResults.output,
    annotations: READ_ONLY
  }, async ({ submissionId }) => {
    const results = evaluator.getResults(submissionId);
    const metrics = metricsCollector.getMetrics(submissionId);
    return structured({
      results,
      metrics: metrics ? {
        totalExecutionTime: metrics.totalExecutionTime,
        averageExecutionTime: metrics.averageExecutionTime,
        successRate: metrics.successRate
      } : null
    });
  });

  server.registerTool('validate_code', {
    description: 'Check code syntax without running it',
    inputSchema: schemas.validateCode.input,
    outputSchema: schemas.validateCode.output,
    annotations: READ_ONLY
  }, async ({ code, language }, { signal }) => structured(await evaluator.validateCode(code, language, signal)));

  server.registerTool('run_project', {
    description: 'Install a local Node.js, Python, Go or Rust project in a container, then run its own build, lint, typecheck and test commands. The network is available only while dependencies install, unless allowBuildNetwork is set. The project folder is never modified. If the result says running, call get_project_run, or cancel_project_run to stop it.',
    inputSchema: schemas.runProject.input,
    outputSchema: schemas.runProject.output,
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
  }, async ({ path, allowBuildNetwork, env }, extra) => {
    const { signal } = extra;
    const runId = await projectRunner.start(path, { allowBuildNetwork, env });
    const run = await projectRunner.wait(runId, MAX_WAIT_MS, { signal, onProgress: progressReporter(extra) });
    if (signal.aborted) projectRunner.cancel(runId);
    return describeRun(run);
  });

  server.registerTool('get_project_run', {
    description: 'Get the progress or result of run_project. Waits up to 45 seconds for it to finish.',
    inputSchema: schemas.getProjectRun.input,
    outputSchema: schemas.getProjectRun.output,
    annotations: READ_ONLY
  }, async ({ runId, includeTests }, extra) => {
    const options = { signal: extra.signal, onProgress: progressReporter(extra) };
    return describeRun(await projectRunner.wait(runId, MAX_WAIT_MS, options), includeTests);
  });

  server.registerTool('cancel_project_run', {
    description: 'Stop a project run and remove its container and files. Steps that did not finish are reported as skipped. A run that has already finished is not changed.',
    inputSchema: schemas.cancelProjectRun.input,
    outputSchema: schemas.cancelProjectRun.output,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }
  }, async ({ runId }) => {
    projectRunner.cancel(runId);
    return describeRun(await projectRunner.wait(runId, MAX_WAIT_MS));
  });

  server.registerTool('verify_requirements', {
    description: 'Check PRD requirements against tests that really ran. First call it without evidence to list requirement IDs, and call get_project_run with includeTests to list tests. Then cite, for each requirement, only tests that would fail if the requirement were not met. Leave a requirement out if no test covers it. A requirement is verified only when every cited test passed.',
    inputSchema: schemas.verifyRequirements.input,
    outputSchema: schemas.verifyRequirements.output,
    annotations: READ_ONLY
  }, async ({ prd, runIds, evidence }) => {
    const { requirements, ignoredSections } = prdParser.parsePRD(prd);
    if (requirements.length === 0) {
      throw new Error('No requirements were found. Write them as list items, or as sentences with must, should, will or shall, under a Markdown heading.');
    }
    const runs = Array.from(new Set(runIds), runId => projectRunner.get(runId));
    const report = verifyRequirements(requirements, evidence ?? [], runs);
    return structured({ ...report, ignoredSections, requirementSummary: summarizeRequirements(report.requirements) });
  });

  server.registerTool('evaluate_fullstack_project', {
    description: 'Detect the project structure, check file syntax and list the PRD requirements. It does not run the project, so requirements are reported as not_verified; use run_project and verify_requirements to check them.',
    inputSchema: schemas.evaluateProject.input,
    outputSchema: schemas.evaluateProject.output,
    annotations: READ_ONLY
  }, async ({ files, prd }) => {
    const { projectStructure, ...evaluation } =
      await projectEvaluator.evaluateFullStackProject(randomUUID(), withLanguage(files), prd);
    return structured({
      ...evaluation,
      projectStructure: {
        isFullStack: projectStructure.isFullStack,
        frontend: projectStructure.frontend?.framework.name ?? null,
        backend: projectStructure.backend?.framework.name ?? null,
        database: projectStructure.database?.name ?? null
      }
    });
  });

  server.registerTool('analyze_project_structure', {
    description: 'Detect frameworks and the database from declared dependencies. Include the manifests (package.json, requirements.txt, pyproject.toml, go.mod, pom.xml, build.gradle) and any Prisma schema: what they do not declare is reported as unknown or null.',
    inputSchema: schemas.analyzeStructure.input,
    outputSchema: schemas.analyzeStructure.output,
    annotations: READ_ONLY
  }, async ({ files }) => {
    const { isFullStack, frontend, backend, database, config: configFiles, tests, docs } =
      projectEvaluator.analyzeStructure(withLanguage(files));
    return structured({
      isFullStack,
      frontend: frontend && {
        directory: frontend.directory,
        framework: frontend.framework.name,
        buildTool: frontend.framework.buildTool,
        fileCount: frontend.files.length
      },
      backend: backend && {
        directory: backend.directory,
        framework: backend.framework.name,
        language: backend.framework.language,
        fileCount: backend.files.length
      },
      database: database && { type: database.name, orm: database.orm },
      summary: {
        totalFiles: files.length,
        configFiles: configFiles.length,
        testFiles: tests.length,
        docFiles: docs.length
      }
    });
  });

  const resources: Array<[string, string, string, () => unknown]> = [
    ['Code Submissions', 'code://submissions', 'List of all code submissions', () => evaluator.getSubmissions()],
    ['Test Results', 'code://results', 'Test execution results and logs', () => evaluator.getAllResults()],
    ['Performance Metrics', 'code://metrics', 'Success rates and timings', () => metricsCollector.getAllMetrics()]
  ];
  for (const [name, uri, description, read] of resources) {
    server.registerResource(name, uri, { description, mimeType: 'application/json' }, async () => ({
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(read(), null, 2) }]
    }));
  }

  registerPrompts(server);
  logger.info('proofrun-mcp ready on stdio');
  return {
    server,
    close: async () => {
      await server.close();
      await Promise.all([evaluator.close(), projectRunner.close()]);
    }
  };
}

async function serve(): Promise<void> {
  const { server, close } = createServer();
  let closing = false;
  const shutDown = () => {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), SHUTDOWN_LIMIT_MS);
    close().then(() => process.exit(0), () => process.exit(1));
  };
  process.stdin.on('end', shutDown).on('close', shutDown);
  process.stdout.on('error', shutDown);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, shutDown);
  await server.connect(new StdioServerTransport());
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'setup') {
    await setup(args);
  } else if (command) {
    throw new Error(`Unknown command: ${command}. Usage: proofrun-mcp [setup [language...]]`);
  } else {
    await serve();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
