export interface ProjectFile {
  path: string;
  content: string;
  language: string;
}

export interface ProjectStructure {
  frontend: {
    directory: string;
    files: ProjectFile[];
    framework: FrontendFramework;
    packageJson?: Record<string, unknown>;
  } | null;
  backend: {
    directory: string;
    files: ProjectFile[];
    framework: BackendFramework;
    packageJson?: Record<string, unknown>;
  } | null;
  database: DatabaseType | null;
  config: ProjectFile[];
  tests: ProjectFile[];
  docs: ProjectFile[];
  isFullStack: boolean;
  rootPackageJson?: Record<string, unknown>;
}

export interface FrontendFramework {
  name: 'react' | 'vue' | 'angular' | 'svelte' | 'nextjs' | 'nuxt' | 'vanilla' | 'unknown';
  version?: string;
  buildTool?: 'vite' | 'webpack' | 'parcel' | 'rollup' | 'unknown';
  testFramework?: 'jest' | 'vitest' | 'cypress' | 'playwright' | 'unknown';
}

export interface BackendFramework {
  name: 'nextjs' | 'express' | 'fastify' | 'koa' | 'nestjs' | 'django' | 'flask' | 'fastapi' | 'spring' | 'gin' | 'echo' | 'fiber' | 'unknown';
  version?: string;
  language: 'javascript' | 'typescript' | 'python' | 'java' | 'go' | 'rust' | 'unknown';
  testFramework?: 'jest' | 'mocha' | 'pytest' | 'junit' | 'go-test' | 'unknown';
}

export interface DatabaseType {
  name: 'mongodb' | 'postgresql' | 'mysql' | 'sqlite' | 'redis' | 'unknown';
  orm?: 'mongoose' | 'prisma' | 'typeorm' | 'sequelize' | 'sqlalchemy' | 'unknown';
}

export interface PRDRequirement {
  id: string;
  type: 'api-endpoint' | 'ui-component' | 'database' | 'integration' | 'performance' | 'security' | 'general';
  category: 'frontend' | 'backend' | 'fullstack';
  description: string;
  acceptance: string[];
  priority: 'high' | 'medium' | 'low';
  testable: boolean;
}

export interface PRDDocument {
  title: string;
  requirements: PRDRequirement[];
  ignoredSections: string[];
  metadata: {
    version?: string;
    author?: string;
    lastUpdated?: Date;
  };
}

export interface SyntaxReport {
  checked: number;
  problems: Array<{ path: string; errors: string[] }>;
  unchecked: string[];
}

export interface RequirementEvidence {
  name: string;
  file?: string;
  runId?: string;
  status: 'passed' | 'failed' | 'skipped' | 'not_found';
}

export interface RequirementResult extends PRDRequirement {
  status: 'verified' | 'failed' | 'not_verified';
  reason: string;
  evidence: RequirementEvidence[];
}

export interface ProjectEvaluation {
  evaluationId: string;
  projectStructure: ProjectStructure;
  syntax: SyntaxReport;
  requirements: RequirementResult[];
  ignoredSections: string[];
  requirementSummary: {
    total: number;
    verified: number;
    failed: number;
    notVerified: number;
  };
  recommendations: string[];
}
