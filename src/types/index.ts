export interface CodeSubmission {
  id: string;
  files: Array<{
    path: string;
    content: string;
    language: string;
  }>;
  metadata?: {
    description?: string;
    requirements?: string;
    testFramework?: string;
  };
  timestamp: Date;
}

export interface TestCase {
  id: string;
  name: string;
  description?: string;
  input?: any;
  expectedOutput?: any;
  testCode: string;
  language: string;
  timeout?: number;
}

export interface ExecutionResult {
  id: string;
  submissionId: string;
  testCaseId?: string;
  success: boolean;
  output: string;
  error?: string;
  executionTime: number;
  memoryUsage?: number;
  exitCode?: number;
  timestamp: Date;
}

export interface PerformanceMetrics {
  submissionId: string;
  totalExecutionTime: number;
  averageExecutionTime: number;
  memoryPeak: number;
  successRate: number;
  testResults: ExecutionResult[];
  codeQuality?: {
    complexity: number;
    maintainability: number;
    coverage?: number;
  };
}

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: any;
}

export interface MCPResource {
  uri: string;
  name: string;
  description?: string;
  mimeType?: string;
}

export interface MCPPrompt {
  name: string;
  description?: string;
  arguments?: Array<{
    name: string;
    description?: string;
    required?: boolean;
  }>;
}

export interface ServerConfig {
  port: number;
  host: string;
  maxConcurrentExecutions: number;
  executionTimeout: number;
  workspaceDir: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  enableDocker: boolean;
}

// Re-export project types for backward compatibility
export * from './project.js';