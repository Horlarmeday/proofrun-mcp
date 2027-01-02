import { randomUUID } from 'crypto';
import fs from 'fs-extra';
import path from 'path';
import { stripVTControlCharacters } from 'util';
import { Logger } from '../utils/logger.js';
import { getLanguage } from './languages.js';
import { removeLeftovers } from './leftovers.js';
import { EXPIRY_LABEL, OWNER_LABEL, ownerId } from './owner.js';
import { ProjectFiles, listProjectFiles } from './project-files.js';
import { HOME_DIR, PROJECT_DIR, ProjectPlan, StepName, planProject } from './project-plan.js';
import { Sandbox, SandboxJob, SandboxOutcome, docker, throwIfCancelled } from './sandbox.js';
import { TestReport } from './test-reports.js';

const STEP_TIMEOUT_MS = 10 * 60 * 1000;
const HELPER_TIMEOUT_MS = 2 * 60 * 1000;
const VOLUME_LIFETIME_MS = 2 * 60 * 60 * 1000;
const PROJECT_MEMORY = '3g';
const MAX_REPORT_BYTES = 64 * 1024 * 1024;
const MAX_STEP_OUTPUT = 8000;
const NETWORK_ERROR = /\b(EAI_AGAIN|ENOTFOUND|ENETUNREACH)\b|Temporary failure in name resolution|Could not resolve host|dial tcp: lookup/;

export interface StepResult {
  name: StepName;
  command: string;
  status: 'passed' | 'failed' | 'timeout' | 'out_of_memory' | 'skipped';
  exitCode?: number;
  durationMs: number;
  output: string;
  note?: string;
}

export interface RunOptions {
  allowBuildNetwork?: boolean;
  env?: Record<string, string>;
}

export interface ProjectRun {
  runId: string;
  path: string;
  status: 'running' | 'finished' | 'cancelled' | 'error';
  error?: string;
  finishedAt?: string;
  ecosystem: ProjectPlan['ecosystem'];
  withheldFiles: string[];
  placeholderEnv: string[];
  steps: StepResult[];
  tests: TestReport['tests'] | null;
}

export interface WaitOptions {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number, message: string) => void;
}

interface RunEntry {
  run: ProjectRun;
  plan: ProjectPlan;
  controller: AbortController;
  currentCommand?: string;
  listeners: Set<() => void>;
  done: Promise<void>;
}

function lastPart(output: string): string {
  const text = stripVTControlCharacters(output);
  return text.length > MAX_STEP_OUTPUT ? `[earlier output omitted]\n${text.slice(-MAX_STEP_OUTPUT)}` : text;
}

export const runSucceeded = (run: ProjectRun) =>
  run.status === 'finished' && run.steps.every(step => step.status === 'passed');

export class ProjectRunner {
  private runs = new Map<string, RunEntry>();
  private closed = false;

  constructor(private sandbox: Sandbox, private logger: Logger, private workspaceDir: string) {}

  async start(projectPath: string, options: RunOptions = {}): Promise<string> {
    if (!path.isAbsolute(projectPath)) {
      throw new Error(`The project path must be absolute: ${projectPath}`);
    }
    const root = await fs.realpath(projectPath).catch(() => {
      throw new Error(`The project folder does not exist: ${projectPath}`);
    });
    if (!(await fs.stat(root)).isDirectory()) {
      throw new Error(`The project path is not a folder: ${projectPath}`);
    }
    const plan = await planProject(root);
    this.checkEnvironment(options.env ?? {}, plan);
    await this.sandbox.requireImage(getLanguage(plan.language).image, plan.language);
    const files = await listProjectFiles(root);
    if (this.closed) throw new Error('The server is shutting down');

    const run: ProjectRun = {
      runId: randomUUID(),
      path: root,
      status: 'running',
      ecosystem: plan.ecosystem,
      withheldFiles: files.withheld,
      placeholderEnv: Object.keys(options.env ?? {}),
      steps: [],
      tests: null
    };
    const entry: RunEntry = {
      run, plan, controller: new AbortController(), listeners: new Set(), done: Promise.resolve()
    };
    entry.done = this.execute(entry, files, options).then(
      () => { run.status = 'finished'; },
      error => {
        if (entry.controller.signal.aborted) {
          run.status = 'cancelled';
          this.skipRemainingSteps(entry, 'Skipped because the run was cancelled');
          return;
        }
        run.status = 'error';
        run.error = error instanceof Error ? error.message : String(error);
        this.logger.error('Project run failed', { runId: run.runId, error: run.error });
      }
    ).then(() => { run.finishedAt = new Date().toISOString(); });
    this.runs.set(run.runId, entry);
    return run.runId;
  }

  get(runId: string): ProjectRun {
    return this.requireRun(runId).run;
  }

  cancel(runId: string): void {
    this.requireRun(runId).controller.abort();
  }

  async close(): Promise<void> {
    this.closed = true;
    const entries = Array.from(this.runs.values());
    for (const entry of entries) entry.controller.abort();
    await Promise.all(entries.map(entry => entry.done));
  }

  private requireRun(runId: string): RunEntry {
    const entry = this.runs.get(runId);
    if (!entry) throw new Error(`Project run not found: ${runId}`);
    return entry;
  }

  async wait(runId: string, maxWaitMs: number, { signal, onProgress }: WaitOptions = {}): Promise<ProjectRun> {
    const entry = this.requireRun(runId);
    const { run, plan, listeners } = entry;
    const report = () => {
      if (run.status === 'running' && entry.currentCommand) {
        onProgress?.(run.steps.length, plan.steps.length, `Running ${entry.currentCommand}`);
      }
    };
    let stop = () => {};
    const stopped = new Promise<void>(resolve => { stop = resolve; });
    const timer = setTimeout(stop, maxWaitMs);
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    listeners.add(report);
    report();
    try {
      await Promise.race([entry.done, stopped]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      listeners.delete(report);
    }
    return run;
  }

  private skipRemainingSteps({ run, plan }: RunEntry, output: string): void {
    for (const step of plan.steps.slice(run.steps.length)) {
      run.steps.push({ name: step.name, command: step.command.join(' '), status: 'skipped', durationMs: 0, output });
    }
  }

  private async execute(entry: RunEntry, files: ProjectFiles, options: RunOptions): Promise<void> {
    const { run, plan, controller: { signal } } = entry;
    const volume = `proofrun-${run.runId}`;
    await removeLeftovers(this.workspaceDir, this.logger);
    throwIfCancelled(signal);

    try {
      await this.createVolume(volume);
      await this.copyIn(run.path, volume, plan, files.included, signal);
      for (const step of plan.steps) {
        const command = step.command.join(' ');
        entry.currentCommand = command;
        for (const report of entry.listeners) report();
        const network = step.name === 'install' || (step.name === 'build' && options.allowBuildNetwork === true);
        const outcome = await this.runStep(volume, plan, step.command, {
          network,
          env: step.name === 'install' ? undefined : options.env,
          runTimeout: STEP_TIMEOUT_MS,
          signal
        });
        const result: StepResult = {
          name: step.name,
          command,
          status: this.stepStatus(outcome),
          exitCode: outcome.exitCode,
          durationMs: outcome.executionTime,
          output: lastPart([outcome.stdout, outcome.stderr].filter(text => text.trim()).join('\n'))
        };
        if (!network && result.status === 'failed' && NETWORK_ERROR.test(`${outcome.stdout}\n${outcome.stderr}`)) {
          result.note = step.name === 'build'
            ? 'This step tried to use the network, which is off. If the user agrees, run again with allowBuildNetwork set to true.'
            : 'This step tried to use the network, which is always off for it.';
        }
        run.steps.push(result);
        if (step.name === 'install' && result.status !== 'passed') {
          this.skipRemainingSteps(entry, 'Skipped because install failed');
          break;
        }
        if (step.name === 'test') await this.attachReport(run, result, volume, plan, signal);
      }
    } finally {
      const removal = await docker(['volume', 'rm', '--force', volume]);
      if (removal.exitCode !== 0) this.logger.warn('A volume could not be removed', { volume, error: removal.stderr.trim() });
    }
  }

  private async copyIn(
    root: string,
    volume: string,
    plan: ProjectPlan,
    files: string[],
    signal: AbortSignal
  ): Promise<void> {
    // ! Docker gives a new volume the permissions of the image folder it is first mounted on, and /var/tmp is world-writable
    const mountPoint = '/var/tmp';
    const outcome = await this.sandbox.run({
      ...this.baseJob(plan),
      sourceDir: root,
      volume: { name: volume, path: mountPoint },
      workdir: '/tmp',
      fileName: 'files',
      code: files.map(file => `./${file}\0`).join(''),
      run: ['bash', '-o', 'pipefail', '-c', [
        `mkdir ${mountPoint}/project ${mountPoint}/home`,
        `tar -C /src --null --no-recursion --files-from=/tmp/files -cf - | tar -C ${mountPoint}/project -xf -`
      ].join(' && ')],
      runTimeout: HELPER_TIMEOUT_MS,
      signal
    });
    if (outcome.status !== 'exit' || outcome.exitCode !== 0) {
      throw new Error(`The project could not be copied into the sandbox: ${outcome.stderr.trim() || outcome.status}`);
    }
  }

  private async attachReport(
    run: ProjectRun,
    step: StepResult,
    volume: string,
    plan: ProjectPlan,
    signal: AbortSignal
  ): Promise<void> {
    if (!plan.readReport || !plan.parseReport) return;
    const outcome = await this.runStep(volume, plan, plan.readReport, {
      runTimeout: HELPER_TIMEOUT_MS,
      maxOutput: MAX_REPORT_BYTES,
      signal
    });
    if (outcome.status !== 'exit' || outcome.exitCode !== 0) return;
    try {
      const report = plan.parseReport(outcome.stdout);
      run.tests = report.tests.map(test => ({
        ...test,
        message: test.message && stripVTControlCharacters(test.message).trim()
      }));
      if (report.output) step.output = lastPart([report.output, step.output].filter(Boolean).join('\n'));
    } catch (error) {
      this.logger.warn('The test report could not be read', { runId: run.runId, error: String(error) });
    }
  }

  private runStep(
    volume: string,
    plan: ProjectPlan,
    command: string[],
    options: Pick<SandboxJob, 'runTimeout' | 'network' | 'maxOutput' | 'env' | 'signal'>
  ): Promise<SandboxOutcome> {
    return this.sandbox.run({
      ...this.baseJob(plan),
      ...options,
      volume: { name: volume, path: '/work' },
      workdir: PROJECT_DIR,
      env: { ...options.env, ...this.ownEnvironment(plan) },
      memory: PROJECT_MEMORY,
      run: command
    });
  }

  private ownEnvironment(plan: ProjectPlan): Record<string, string> {
    return { ...plan.env, HOME: HOME_DIR, CI: 'true' };
  }

  private checkEnvironment(env: Record<string, string>, plan: ProjectPlan): void {
    const reserved = new Set([...Object.keys(this.ownEnvironment(plan)), 'PATH']);
    for (const name of Object.keys(env)) {
      if (!/^[A-Za-z_]\w*$/.test(name)) throw new Error(`Invalid environment variable name: ${name}`);
      if (reserved.has(name)) throw new Error(`${name} is set by the sandbox and cannot be changed`);
    }
  }

  private baseJob(plan: ProjectPlan): Pick<SandboxJob, 'image' | 'language' | 'compileTimeout'> {
    return { image: getLanguage(plan.language).image, language: plan.language, compileTimeout: 0 };
  }

  private stepStatus(outcome: SandboxOutcome): StepResult['status'] {
    if (outcome.status === 'timeout' || outcome.status === 'out_of_memory') return outcome.status;
    return outcome.status === 'exit' && outcome.exitCode === 0 ? 'passed' : 'failed';
  }

  private async createVolume(name: string): Promise<void> {
    const outcome = await docker([
      'volume', 'create',
      '--label', `${EXPIRY_LABEL}=${Date.now() + VOLUME_LIFETIME_MS}`,
      '--label', `${OWNER_LABEL}=${ownerId}`,
      name
    ]);
    if (outcome.exitCode !== 0) {
      throw new Error(`docker volume create failed: ${outcome.stderr.trim() || 'timed out'}`);
    }
  }
}
