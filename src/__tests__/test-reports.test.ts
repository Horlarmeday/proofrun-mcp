import { parseCargoOutput, parseGoEvents, parseJestReport } from '../core/test-reports';

describe('test reports', () => {
  it('reads Jest results and files that could not run', () => {
    const { tests } = parseJestReport(JSON.stringify({
      testResults: [
        {
          name: '/work/project/a.test.js',
          status: 'failed',
          assertionResults: [
            { fullName: 'adds', status: 'passed', failureMessages: [] },
            { fullName: 'breaks', status: 'failed', failureMessages: ['boom'] },
            { fullName: 'later', status: 'pending' }
          ]
        },
        { name: '/work/project/b.test.js', status: 'failed', message: 'SyntaxError', assertionResults: [] }
      ]
    }));
    expect(tests).toEqual([
      { name: 'adds', file: 'a.test.js', status: 'passed', message: undefined },
      { name: 'breaks', file: 'a.test.js', status: 'failed', message: 'boom' },
      { name: 'later', file: 'a.test.js', status: 'skipped', message: undefined },
      { name: 'Test file could not run', file: 'b.test.js', status: 'failed', message: 'SyntaxError' }
    ]);
  });

  it('reads Go events and ignores package-level results', () => {
    const { tests, output } = parseGoEvents([
      { Action: 'output', Package: 'ex', Test: 'TestBad', Output: 'bad value\n' },
      { Action: 'fail', Package: 'ex', Test: 'TestBad' },
      { Action: 'pass', Package: 'ex', Test: 'TestGood' },
      { Action: 'fail', Package: 'ex' }
    ].map(event => JSON.stringify(event)).join('\n'));
    expect(tests).toEqual([
      { name: 'TestBad', file: 'ex', status: 'failed', message: 'bad value\n' },
      { name: 'TestGood', file: 'ex', status: 'passed', message: undefined }
    ]);
    expect(output).toBe('bad value\n');
  });

  it('reads Cargo results', () => {
    const { tests } = parseCargoOutput(
      'test good ... ok\ntest bad ... FAILED\ntest slow ... ignored\n\nfailures:\n\n---- bad stdout ----\npanicked\n\nfailures:\n    bad\n'
    );
    expect(tests).toEqual([
      { name: 'good', status: 'passed', message: undefined },
      { name: 'bad', status: 'failed', message: 'panicked' },
      { name: 'slow', status: 'skipped', message: undefined }
    ]);
  });
});
