import { PRDRequirement, RequirementEvidence, RequirementResult } from '../types/project.js';
import { ProjectRun, runSucceeded } from './project-runner.js';
import { TestOutcome } from './test-reports.js';

export interface EvidenceClaim {
  requirementId: string;
  tests: Array<{ name: string; file?: string }>;
}

export interface ReusedTest {
  name: string;
  file?: string;
  requirementIds: string[];
}

export interface VerificationReport {
  requirements: RequirementResult[];
  reusedTests: ReusedTest[];
  failedSteps: string[];
}

type RunTest = TestOutcome & { runId: string };

function collectTests(runs: ProjectRun[]): RunTest[] {
  return runs.flatMap(run => {
    if (run.status === 'running') {
      throw new Error(`Project run ${run.runId} has not finished. Call get_project_run until it has.`);
    }
    if (run.status === 'cancelled') {
      throw new Error(`Project run ${run.runId} was cancelled, so it cannot be used as evidence. Call run_project again.`);
    }
    if (!run.tests) {
      throw new Error(`Project run ${run.runId} has no individual test results, so it cannot be used as evidence. Jest, Vitest, pytest, go test and cargo test are supported.`);
    }
    return run.tests.map(test => ({ ...test, runId: run.runId }));
  });
}

function findEvidence(claims: EvidenceClaim['tests'], tests: RunTest[]): RequirementEvidence[] {
  const evidence = new Map<string, RequirementEvidence>();
  for (const { name, file } of claims) {
    const matches = tests.filter(test => test.name === name && (file === undefined || test.file === file));
    const found: RequirementEvidence[] = matches.length > 0
      ? matches.map(test => ({ name, file: test.file, runId: test.runId, status: test.status }))
      : [{ name, file, status: 'not_found' }];
    for (const item of found) evidence.set(JSON.stringify([item.runId, item.file, name]), item);
  }
  return Array.from(evidence.values());
}

function judge(evidence: RequirementEvidence[]): Pick<RequirementResult, 'status' | 'reason'> {
  const names = (status: RequirementEvidence['status']) =>
    evidence.filter(item => item.status === status).map(item => item.name);
  const describe = (list: string[]) => list.map(name => `"${name}"`).join(', ');

  if (evidence.length === 0) {
    return { status: 'not_verified', reason: 'No tests were given as evidence' };
  }
  const failed = names('failed');
  if (failed.length > 0) {
    return { status: 'failed', reason: `Failed: ${describe(failed)}` };
  }
  const missing = names('not_found');
  if (missing.length > 0) {
    return { status: 'not_verified', reason: `Not found in the project run: ${describe(missing)}` };
  }
  const skipped = names('skipped');
  if (skipped.length > 0) {
    return { status: 'not_verified', reason: `Skipped, so nothing was checked: ${describe(skipped)}` };
  }
  return {
    status: 'verified',
    reason: `All ${evidence.length} cited test(s) passed. Whether they cover the requirement is for a person to judge.`
  };
}

function findReusedTests(requirements: RequirementResult[]): ReusedTest[] {
  const uses = new Map<string, ReusedTest>();
  for (const { id, evidence } of requirements) {
    for (const { name, file, runId } of evidence) {
      const key = JSON.stringify([runId, file, name]);
      const use = uses.get(key) ?? { name, file, requirementIds: [] };
      use.requirementIds.push(id);
      uses.set(key, use);
    }
  }
  return Array.from(uses.values()).filter(use => use.requirementIds.length > 1);
}

export function verifyRequirements(
  requirements: PRDRequirement[],
  claims: EvidenceClaim[],
  runs: ProjectRun[]
): VerificationReport {
  const tests = collectTests(runs);
  const known = new Set(requirements.map(requirement => requirement.id));
  const unknown = claims.map(claim => claim.requirementId).filter(id => !known.has(id));
  if (unknown.length > 0) {
    throw new Error(`These requirement IDs are not in the PRD: ${unknown.join(', ')}. IDs change when a requirement's text changes. Call this tool without evidence to list the current IDs.`);
  }

  const results = requirements.map((requirement): RequirementResult => {
    const cited = claims.filter(claim => claim.requirementId === requirement.id).flatMap(claim => claim.tests);
    const evidence = findEvidence(cited, tests);
    return { ...requirement, ...judge(evidence), evidence };
  });

  return {
    requirements: results,
    reusedTests: findReusedTests(results),
    failedSteps: runs.filter(run => !runSucceeded(run)).flatMap(run =>
      run.steps.filter(step => step.status !== 'passed').map(step => `${step.name} (${run.path})`)
    )
  };
}

export const summarizeRequirements = (requirements: RequirementResult[]) => {
  const count = (status: RequirementResult['status']) => requirements.filter(r => r.status === status).length;
  return {
    total: requirements.length,
    verified: count('verified'),
    failed: count('failed'),
    notVerified: count('not_verified')
  };
};
