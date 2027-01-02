import { PRDParser } from '../core/prd-parser';
import { ProjectRun } from '../core/project-runner';
import { EvidenceClaim, verifyRequirements } from '../core/requirement-verifier';
import { TestOutcome } from '../core/test-reports';
import { Logger } from '../utils/logger';

const { requirements } = new PRDParser(new Logger('error')).parsePRD(
  '# Shop\n## Backend\n- Orders must be saved\n- Refunds must be logged'
);
const [orders, refunds] = requirements.map(requirement => requirement.id);

const run = (tests: TestOutcome[] | null, overrides: Partial<ProjectRun> = {}): ProjectRun => ({
  runId: 'run-1',
  path: '/shop',
  status: 'finished',
  ecosystem: 'node',
  withheldFiles: [],
  placeholderEnv: [],
  steps: [{ name: 'test', command: 'npm test', status: 'passed', durationMs: 1, output: '' }],
  tests,
  ...overrides
});
const passing: TestOutcome = { name: 'saves orders', file: 'a.test.js', status: 'passed' };

describe('verifyRequirements', () => {
  const verifyOrders = (tests: TestOutcome[], cited: EvidenceClaim['tests']) =>
    verifyRequirements(requirements, [{ requirementId: orders, tests: cited }], [run(tests)]).requirements[0];

  it('verifies only requirements whose cited tests all passed', () => {
    const report = verifyRequirements(requirements, [{ requirementId: orders, tests: [{ name: 'saves orders' }] }], [run([passing])]);
    expect(report.requirements.map(r => r.status)).toEqual(['verified', 'not_verified']);
    expect(report.requirements[0].evidence).toEqual([
      { name: 'saves orders', file: 'a.test.js', runId: 'run-1', status: 'passed' }
    ]);
    expect(report.requirements[1].reason).toBe('No tests were given as evidence');
  });

  it.each([
    ['failed', [{ name: 'other', status: 'failed' }], 'failed'],
    ['skipped', [{ name: 'other', status: 'skipped' }], 'not_verified'],
    ['missing', [], 'not_verified']
  ] as Array<[string, TestOutcome[], string]>)('does not verify when one cited test is %s', (_, others, status) => {
    const result = verifyOrders([passing, ...others], [{ name: 'saves orders' }, { name: 'other' }]);
    expect(result.status).toBe(status);
    expect(result.reason).toContain('"other"');
  });

  it('requires exact names', () => {
    expect(verifyOrders([passing], [{ name: 'orders' }]).status).toBe('not_verified');
    expect(verifyOrders([passing], [{ name: 'saves orders', file: 'b.test.js' }]).status).toBe('not_verified');
  });

  it('counts every test that shares a cited name unless a file is given', () => {
    const tests: TestOutcome[] = [passing, { ...passing, file: 'b.test.js', status: 'failed' }];
    expect(verifyOrders(tests, [{ name: 'saves orders' }]).status).toBe('failed');
    expect(verifyOrders(tests, [{ name: 'saves orders', file: 'a.test.js' }]).status).toBe('verified');
  });

  it('flags tests cited for several requirements, and failed steps', () => {
    const tests = [{ name: 'saves orders' }, { name: 'saves orders' }];
    const report = verifyRequirements(
      requirements,
      [{ requirementId: orders, tests }, { requirementId: refunds, tests }],
      [run([passing], { steps: [{ name: 'build', command: 'tsc', status: 'failed', durationMs: 1, output: '' }] })]
    );
    expect(report.requirements[0].evidence).toHaveLength(1);
    expect(report.reusedTests).toEqual([{ name: 'saves orders', file: 'a.test.js', requirementIds: [orders, refunds] }]);
    expect(report.failedSteps).toEqual(['build (/shop)']);
  });

  it('rejects unknown requirements and unusable runs', () => {
    expect(() => verifyRequirements(requirements, [{ requirementId: 'REQ-0', tests: [] }], [run([])])).toThrow('not in the PRD: REQ-0');
    expect(() => verifyRequirements(requirements, [], [run(null)])).toThrow('no individual test results');
    expect(() => verifyRequirements(requirements, [], [run(null, { status: 'running' })])).toThrow('has not finished');
    expect(() => verifyRequirements(requirements, [], [run([passing], { status: 'cancelled' })])).toThrow('was cancelled');
  });
});
