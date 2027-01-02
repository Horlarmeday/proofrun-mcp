import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from './core/languages.js';

const MAX_TIMEOUT_MS = 300000;

const files = z.array(z.object({
  path: z.string().min(1).describe('Path relative to the project root, with forward slashes'),
  content: z.string(),
  language: z.string().optional()
})).min(1);

const executionResult = z.object({
  id: z.string(),
  submissionId: z.string(),
  testCaseId: z.string().optional(),
  testName: z.string().optional(),
  success: z.boolean(),
  output: z.string(),
  error: z.string().optional(),
  stderr: z.string().optional(),
  exitCode: z.number().optional(),
  executionTime: z.number().describe('Milliseconds, excluding container startup and compilation'),
  timestamp: z.string()
});

const requirements = z.array(z.object({
  id: z.string(),
  type: z.string(),
  category: z.string(),
  description: z.string(),
  acceptance: z.array(z.string()),
  priority: z.string(),
  testable: z.boolean(),
  status: z.enum(['verified', 'failed', 'not_verified']),
  reason: z.string(),
  evidence: z.array(z.object({
    name: z.string(),
    file: z.string().optional(),
    runId: z.string().optional(),
    status: z.enum(['passed', 'failed', 'skipped', 'not_found'])
  }))
}));

const ignoredSections = z.array(z.string())
  .describe('PRD sections that were not read as requirements. Check that nothing important is listed here');

const requirementSummary = z.object({
  total: z.number(),
  verified: z.number(),
  failed: z.number(),
  notVerified: z.number()
});

const name = z.string().nullable();

export const submitCode = {
  input: {
    files,
    metadata: z.object({
      description: z.string().optional(),
      requirements: z.string().optional(),
      testFramework: z.string().optional()
    }).optional()
  },
  output: { submissionId: z.string(), files: z.number() }
};

export const runTests = {
  input: {
    submissionId: z.string(),
    testCases: z.array(z.object({
      name: z.string().min(1),
      testCode: z.string(),
      language: z.string().describe(`One of: ${SUPPORTED_LANGUAGES.join(', ')}`),
      timeout: z.number().int().positive().max(MAX_TIMEOUT_MS).optional().describe('Milliseconds')
    })).min(1)
  },
  output: {
    success: z.boolean().describe('True only when every test passed'),
    results: z.array(executionResult),
    summary: z.object({ total: z.number(), passed: z.number(), failed: z.number() })
  }
};

export const getResults = {
  input: { submissionId: z.string() },
  output: {
    results: z.array(executionResult),
    metrics: z.object({
      totalExecutionTime: z.number(),
      averageExecutionTime: z.number(),
      successRate: z.number()
    }).nullable()
  }
};

export const validateCode = {
  input: {
    code: z.string(),
    language: z.string().describe(`One of: ${SUPPORTED_LANGUAGES.join(', ')}`)
  },
  output: { valid: z.boolean(), errors: z.array(z.string()) }
};

export const evaluateProject = {
  input: { files, prd: z.string().optional().describe('Product requirements document, in Markdown') },
  output: {
    evaluationId: z.string(),
    projectStructure: z.object({ isFullStack: z.boolean(), frontend: name, backend: name, database: name }),
    syntax: z.object({
      checked: z.number(),
      problems: z.array(z.object({ path: z.string(), errors: z.array(z.string()) })),
      unchecked: z.array(z.string())
    }),
    requirements,
    ignoredSections,
    requirementSummary,
    recommendations: z.array(z.string())
  }
};

const projectRunOutput = {
  runId: z.string(),
  status: z.enum(['running', 'finished', 'cancelled', 'error']).describe('Call get_project_run while this is running'),
  error: z.string().optional(),
  ecosystem: z.string(),
  success: z.boolean().nullable().describe('True when every step passed; null while running'),
  withheldFiles: z.array(z.string()).describe('Files that look like secrets and were not copied into the sandbox'),
  placeholderEnv: z.array(z.string()).describe('Names of the environment variables that were given placeholder values'),
  steps: z.array(z.object({
    name: z.string(),
    command: z.string(),
    status: z.enum(['passed', 'failed', 'timeout', 'out_of_memory', 'skipped']),
    exitCode: z.number().optional(),
    durationMs: z.number(),
    output: z.string(),
    note: z.string().optional()
  })),
  tests: z.object({
    total: z.number(),
    passed: z.number(),
    failed: z.number(),
    skipped: z.number(),
    failures: z.array(z.object({
      name: z.string(),
      file: z.string().optional(),
      message: z.string().optional()
    })),
    all: z.array(z.object({
      name: z.string(),
      file: z.string().optional(),
      status: z.enum(['passed', 'failed', 'skipped'])
    })).optional().describe('Every test, when includeTests is true')
  }).nullable().describe('Null when no test report could be read')
};

export const runProject = {
  input: {
    path: z.string().min(1).describe('Absolute path of the project folder'),
    allowBuildNetwork: z.boolean().optional()
      .describe('Keep the network on during the build step, for builds that download files. Off by default. Ask the user first'),
    env: z.record(z.string(), z.string()).optional()
      .describe('Placeholder environment variables for every step except install, such as a fake DATABASE_URL. Never pass real secrets')
  },
  output: projectRunOutput
};

export const getProjectRun = {
  input: {
    runId: z.string(),
    includeTests: z.boolean().optional().describe('List every test by name, which verify_requirements needs')
  },
  output: projectRunOutput
};

export const cancelProjectRun = {
  input: { runId: z.string() },
  output: projectRunOutput
};

export const verifyRequirements = {
  input: {
    prd: z.string().min(1).describe('Product requirements document, in Markdown'),
    runIds: z.array(z.string()).min(1).describe('Finished run_project runs whose tests are the evidence'),
    evidence: z.array(z.object({
      requirementId: z.string(),
      tests: z.array(z.object({
        name: z.string().describe('Exact test name from get_project_run'),
        file: z.string().optional().describe('Needed only when several files have a test with this name')
      })).min(1)
    })).optional().describe('Leave out to list the requirements and their IDs')
  },
  output: {
    requirements,
    ignoredSections,
    requirementSummary,
    reusedTests: z.array(z.object({
      name: z.string(),
      file: z.string().optional(),
      requirementIds: z.array(z.string())
    })).describe('Tests cited for more than one requirement, which may be weak evidence'),
    failedSteps: z.array(z.string()).describe('Build, lint, typecheck or test steps that did not pass in these runs')
  }
};

export const analyzeStructure = {
  input: { files },
  output: {
    isFullStack: z.boolean(),
    frontend: z.object({
      directory: z.string(),
      framework: z.string(),
      buildTool: z.string().optional(),
      fileCount: z.number()
    }).nullable(),
    backend: z.object({
      directory: z.string(),
      framework: z.string(),
      language: z.string(),
      fileCount: z.number()
    }).nullable(),
    database: z.object({ type: z.string(), orm: z.string().optional() }).nullable(),
    summary: z.object({
      totalFiles: z.number(),
      configFiles: z.number(),
      testFiles: z.number(),
      docFiles: z.number()
    })
  }
};
