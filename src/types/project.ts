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
    packageJson?: any;
  } | null;
  backend: {
    directory: string;
    files: ProjectFile[];
    framework: BackendFramework;
    packageJson?: any;
  } | null;
  database: DatabaseType | null;
  config: ProjectFile[];
  tests: ProjectFile[];
  docs: ProjectFile[];
  isFullStack: boolean;
  rootPackageJson?: any;
}

export interface FrontendFramework {
  name: 'react' | 'vue' | 'angular' | 'svelte' | 'nextjs' | 'nuxt' | 'vanilla' | 'unknown';
  version?: string;
  buildTool?: 'vite' | 'webpack' | 'parcel' | 'rollup' | 'unknown';
  testFramework?: 'jest' | 'vitest' | 'cypress' | 'playwright' | 'unknown';
}

export interface BackendFramework {
  name: 'express' | 'fastify' | 'koa' | 'nestjs' | 'django' | 'flask' | 'fastapi' | 'spring' | 'gin' | 'echo' | 'fiber' | 'unknown';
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
  metadata: {
    version?: string;
    author?: string;
    lastUpdated?: Date;
  };
}

export interface FullStackTestResult {
  submissionId: string;
  projectStructure: ProjectStructure;
  prdCompliance: {
    overall: number; // percentage
    frontend: number;
    backend: number;
    integration: number;
  };
  testResults: {
    frontend: FullStackExecutionResult[];
    backend: FullStackExecutionResult[];
    integration: FullStackExecutionResult[];
    database?: FullStackExecutionResult[];
  };
  recommendations: string[];
  issues: string[];
}

export interface FullStackExecutionResult {
  id: string;
  submissionId: string;
  testCaseId?: string;
  requirementId?: string;
  success: boolean;
  output: string;
  error?: string;
  executionTime: number;
  memoryUsage?: number;
  exitCode?: number;
  timestamp: Date;
  category: 'frontend' | 'backend' | 'integration' | 'database';
}