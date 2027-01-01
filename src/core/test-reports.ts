export interface TestOutcome {
  name: string;
  file?: string;
  status: 'passed' | 'failed' | 'skipped';
  message?: string;
}

export interface TestReport {
  tests: TestOutcome[];
  output?: string;
}

interface JestReport {
  testResults: Array<{
    name: string;
    status: string;
    message?: string;
    assertionResults: Array<{ fullName: string; status: string; failureMessages?: string[] | null }>;
  }>;
}

export function parseJestReport(report: string, root = '/work/project/'): TestReport {
  const { testResults } = JSON.parse(report) as JestReport;
  const tests = testResults.flatMap((suite): TestOutcome[] => {
    const file = suite.name.startsWith(root) ? suite.name.slice(root.length) : suite.name;
    if (suite.assertionResults.length === 0 && suite.status === 'failed') {
      return [{ name: 'Test file could not run', file, status: 'failed', message: suite.message }];
    }
    return suite.assertionResults.map(({ fullName, status, failureMessages }) => ({
      name: fullName.trim(),
      file,
      status: status === 'passed' || status === 'failed' ? status : 'skipped',
      message: failureMessages?.join('\n') || undefined
    }));
  });
  return { tests };
}

export function parsePytestReport(report: string): TestReport {
  const cases = JSON.parse(report) as Array<Omit<TestOutcome, 'message'> & { message: string | null }>;
  return { tests: cases.map(({ message, ...test }) => ({ ...test, message: message ?? undefined })) };
}

interface GoEvent {
  Action: string;
  Package?: string;
  Test?: string;
  Output?: string;
}

const GO_STATUS: Record<string, TestOutcome['status']> = { pass: 'passed', fail: 'failed', skip: 'skipped' };

export function parseGoEvents(report: string): TestReport {
  const tests: TestOutcome[] = [];
  const messages = new Map<string, string>();
  let output = '';

  for (const line of report.split('\n')) {
    if (!line.startsWith('{')) continue;
    const event = JSON.parse(line) as GoEvent;
    const key = `${event.Package} ${event.Test ?? ''}`;
    if (event.Output) {
      output += event.Output;
      messages.set(key, (messages.get(key) ?? '') + event.Output);
    }
    const status = GO_STATUS[event.Action];
    if (status && event.Test) {
      tests.push({
        name: event.Test,
        file: event.Package,
        status,
        message: status === 'failed' ? messages.get(key) : undefined
      });
    }
  }
  return { tests, output };
}

const CARGO_STATUS: Record<string, TestOutcome['status']> = { ok: 'passed', FAILED: 'failed', ignored: 'skipped' };

export function parseCargoOutput(report: string): TestReport {
  const messages = new Map(
    Array.from(report.matchAll(/^---- (.+?) stdout ----\n([\s\S]*?)(?=^---- |^failures:)/gm), match => [match[1], match[2].trim()])
  );
  const tests = Array.from(
    report.matchAll(/^test (.+?) \.\.\. (ok|FAILED|ignored)/gm),
    ([, name, status]): TestOutcome => ({ name, status: CARGO_STATUS[status], message: messages.get(name) })
  );
  return { tests };
}
