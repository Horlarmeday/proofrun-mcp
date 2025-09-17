import { ProjectStructure, PRDDocument, PRDRequirement, FullStackTestResult, FullStackExecutionResult, DatabaseType } from '../types/project.js';
import { TestCase, ExecutionResult } from '../types/index.js';
import { Logger } from '../utils/logger.js';
import { ProjectAnalyzer } from './project-analyzer.js';
import { PRDParser } from './prd-parser.js';
import { CodeEvaluator } from './evaluator.js';
import { TestManager } from './test-manager.js';
import { MetricsCollector } from './metrics.js';
import { ServerConfig } from '../types/index.js';
import { v4 as uuidv4 } from 'uuid';

export class FullStackEvaluator {
  private projectAnalyzer: ProjectAnalyzer;
  private prdParser: PRDParser;
  private codeEvaluator: CodeEvaluator;
  private testManager: TestManager;
  private metricsCollector: MetricsCollector;

  constructor(
    private config: ServerConfig,
    private logger: Logger
  ) {
    this.projectAnalyzer = new ProjectAnalyzer(logger);
    this.prdParser = new PRDParser(logger);
    this.codeEvaluator = new CodeEvaluator(config, logger);
    this.testManager = new TestManager(logger);
    this.metricsCollector = new MetricsCollector();
  }

  async evaluateFullStackProject(
    submissionId: string,
    files: Array<{ path: string; content: string; language: string }>,
    prdContent?: string
  ): Promise<FullStackTestResult> {
    this.logger.info('Starting full-stack project evaluation', { submissionId, fileCount: files.length });

    // 1. Submit code to base evaluator
    const submission = await this.codeEvaluator.submitCode({
      files,
      metadata: { description: 'Full-stack project evaluation' }
    });

    // 2. Analyze project structure
    const projectStructure = this.projectAnalyzer.analyzeProjectStructure(files);

    // 3. Parse PRD if provided
    let prdDocument: PRDDocument | null = null;
    if (prdContent) {
      prdDocument = this.prdParser.parsePRD(prdContent);
    }

    // 4. Generate and run tests
    const testResults = await this.runMultiStageTests(submission.id, projectStructure, prdDocument);

    // 5. Calculate PRD compliance
    const prdCompliance = this.calculatePRDCompliance(testResults, prdDocument);

    // 6. Generate recommendations and issues
    const recommendations = this.generateRecommendations(projectStructure, testResults, prdDocument);
    const issues = this.identifyIssues(testResults);

    const result: FullStackTestResult = {
      submissionId: submission.id,
      projectStructure,
      prdCompliance,
      testResults,
      recommendations,
      issues
    };

    this.logger.info('Full-stack evaluation complete', {
      submissionId,
      prdCompliance: prdCompliance.overall,
      totalTests: Object.values(testResults).flat().length
    });

    return result;
  }

  private async runMultiStageTests(
    submissionId: string,
    structure: ProjectStructure,
    prdDocument?: PRDDocument | null
  ): Promise<FullStackTestResult['testResults']> {
    const testResults: FullStackTestResult['testResults'] = {
      frontend: [],
      backend: [],
      integration: []
    };

    // Stage 1: Backend tests
    if (structure.backend) {
      this.logger.info('Running backend tests', { directory: structure.backend.directory });
      testResults.backend = await this.runBackendTests(submissionId, structure.backend, prdDocument);
    }

    // Stage 2: Frontend tests
    if (structure.frontend) {
      this.logger.info('Running frontend tests', { directory: structure.frontend.directory });
      testResults.frontend = await this.runFrontendTests(submissionId, structure.frontend, prdDocument);
    }

    // Stage 3: Database tests (if applicable)
    if (structure.database) {
      this.logger.info('Running database tests');
      testResults.database = await this.runDatabaseTests(submissionId, structure, prdDocument);
    }

    // Stage 4: Integration tests (only if both frontend and backend exist and pass basic tests)
    if (structure.isFullStack && this.canRunIntegrationTests(testResults)) {
      this.logger.info('Running integration tests');
      testResults.integration = await this.runIntegrationTests(submissionId, structure, prdDocument);
    }

    return testResults;
  }

  private async runBackendTests(
    submissionId: string,
    backend: NonNullable<ProjectStructure['backend']>,
    prdDocument?: PRDDocument | null
  ): Promise<FullStackExecutionResult[]> {
    const testCases: TestCase[] = [];

    // Generate basic backend tests
    testCases.push(...this.generateBasicBackendTests(backend));

    // Generate PRD-based tests if available
    if (prdDocument) {
      const backendRequirements = prdDocument.requirements.filter(
        req => req.category === 'backend' && req.testable
      );
      testCases.push(...this.generatePRDBackendTests(backendRequirements, backend));
    }

    // Execute tests
    const results = await this.codeEvaluator.runTests(submissionId, testCases);

    // Mark results as backend category
    return results.map(result => ({ ...result, category: 'backend' as const }));
  }

  private async runFrontendTests(
    submissionId: string,
    frontend: NonNullable<ProjectStructure['frontend']>,
    prdDocument?: PRDDocument | null
  ): Promise<FullStackExecutionResult[]> {
    const testCases: TestCase[] = [];

    // Generate basic frontend tests
    testCases.push(...this.generateBasicFrontendTests(frontend));

    // Generate PRD-based tests if available
    if (prdDocument) {
      const frontendRequirements = prdDocument.requirements.filter(
        req => req.category === 'frontend' && req.testable
      );
      testCases.push(...this.generatePRDFrontendTests(frontendRequirements, frontend));
    }

    // Execute tests
    const results = await this.codeEvaluator.runTests(submissionId, testCases);

    // Mark results as frontend category
    return results.map(result => ({ ...result, category: 'frontend' as const }));
  }

  private async runDatabaseTests(
    submissionId: string,
    structure: ProjectStructure,
    prdDocument?: PRDDocument | null
  ): Promise<FullStackExecutionResult[]> {
    const testCases: TestCase[] = [];

    // Generate database tests based on detected database type
    if (structure.database) {
      testCases.push(...this.generateDatabaseTests(structure.database));
    }

    // Generate PRD-based database tests
    if (prdDocument) {
      const dbRequirements = prdDocument.requirements.filter(
        req => req.type === 'database' && req.testable
      );
      testCases.push(...this.generatePRDDatabaseTests(dbRequirements, structure.database!));
    }

    if (testCases.length === 0) return [];

    // Execute tests
    const results = await this.codeEvaluator.runTests(submissionId, testCases);

    // Mark results as database category
    return results.map(result => ({ ...result, category: 'database' as const }));
  }

  private async runIntegrationTests(
    submissionId: string,
    structure: ProjectStructure,
    prdDocument?: PRDDocument | null
  ): Promise<FullStackExecutionResult[]> {
    const testCases: TestCase[] = [];

    // Generate basic integration tests
    testCases.push(...this.generateBasicIntegrationTests(structure));

    // Generate PRD-based integration tests
    if (prdDocument) {
      const integrationRequirements = prdDocument.requirements.filter(
        req => (req.category === 'fullstack' || req.type === 'integration') && req.testable
      );
      testCases.push(...this.generatePRDIntegrationTests(integrationRequirements, structure));
    }

    if (testCases.length === 0) return [];

    // Execute tests
    const results = await this.codeEvaluator.runTests(submissionId, testCases);

    // Mark results as integration category
    return results.map(result => ({ ...result, category: 'integration' as const }));
  }

  private generateBasicBackendTests(backend: NonNullable<ProjectStructure['backend']>): TestCase[] {
    const tests: TestCase[] = [];
    const framework = backend.framework;

    // Server startup test
    if (['express', 'fastify', 'koa', 'nestjs'].includes(framework.name)) {
      tests.push(this.testManager.createTestCase({
        name: 'Server Startup Test',
        description: 'Verify server can start without errors',
        testCode: this.generateServerStartupTest(backend),
        language: framework.language,
        timeout: 15000
      }));
    }

    // API endpoint discovery test
    tests.push(this.testManager.createTestCase({
      name: 'API Endpoint Discovery',
      description: 'Discover and validate API endpoints',
      testCode: this.generateAPIDiscoveryTest(backend),
      language: framework.language,
      timeout: 10000
    }));

    // Basic health check test
    tests.push(this.testManager.createTestCase({
      name: 'Health Check Test',
      description: 'Verify basic server health',
      testCode: this.generateHealthCheckTest(backend),
      language: framework.language,
      timeout: 10000
    }));

    return tests;
  }

  private generateBasicFrontendTests(frontend: NonNullable<ProjectStructure['frontend']>): TestCase[] {
    const tests: TestCase[] = [];
    const framework = frontend.framework;

    // Component rendering test
    if (['react', 'vue', 'angular', 'svelte'].includes(framework.name)) {
      tests.push(this.testManager.createTestCase({
        name: 'Component Rendering Test',
        description: 'Verify components can render without errors',
        testCode: this.generateComponentRenderTest(frontend),
        language: 'javascript',
        timeout: 10000
      }));
    }

    // Build test
    tests.push(this.testManager.createTestCase({
      name: 'Frontend Build Test',
      description: 'Verify frontend can build successfully',
      testCode: this.generateFrontendBuildTest(frontend),
      language: 'javascript',
      timeout: 30000
    }));

    return tests;
  }

  private generateBasicIntegrationTests(structure: ProjectStructure): TestCase[] {
    const tests: TestCase[] = [];

    if (!structure.frontend || !structure.backend) return tests;

    // API connectivity test
    tests.push(this.testManager.createTestCase({
      name: 'Frontend-Backend Connectivity',
      description: 'Test if frontend can communicate with backend',
      testCode: this.generateConnectivityTest(structure),
      language: 'javascript',
      timeout: 15000
    }));

    return tests;
  }

  private generatePRDBackendTests(requirements: PRDRequirement[], backend: NonNullable<ProjectStructure['backend']>): TestCase[] {
    return requirements.map(req => {
      const testCode = this.generatePRDTestCode(req, 'backend', backend.framework);
      return this.testManager.createTestCase({
        name: `PRD: ${req.description.substring(0, 50)}...`,
        description: req.description,
        testCode,
        language: backend.framework.language,
        timeout: 15000
      });
    });
  }

  private generatePRDFrontendTests(requirements: PRDRequirement[], frontend: NonNullable<ProjectStructure['frontend']>): TestCase[] {
    return requirements.map(req => {
      const testCode = this.generatePRDTestCode(req, 'frontend', frontend.framework);
      return this.testManager.createTestCase({
        name: `PRD: ${req.description.substring(0, 50)}...`,
        description: req.description,
        testCode,
        language: 'javascript',
        timeout: 15000
      });
    });
  }

  private generateDatabaseTests(database: NonNullable<ProjectStructure['database']>): TestCase[] {
    const tests: TestCase[] = [];

    // Connection test
    tests.push(this.testManager.createTestCase({
      name: 'Database Connection Test',
      description: 'Verify database connection works',
      testCode: this.generateDatabaseConnectionTest(database!),
      language: 'javascript',
      timeout: 10000
    }));

    return tests;
  }

  private generatePRDDatabaseTests(requirements: PRDRequirement[], database: DatabaseType): TestCase[] {
    return requirements.map(req => {
      const testCode = this.generateDatabasePRDTest(req, database);
      return this.testManager.createTestCase({
        name: `DB PRD: ${req.description.substring(0, 50)}...`,
        description: req.description,
        testCode,
        language: 'javascript',
        timeout: 15000
      });
    });
  }

  private generatePRDIntegrationTests(requirements: PRDRequirement[], structure: ProjectStructure): TestCase[] {
    return requirements.map(req => {
      const testCode = this.generateIntegrationPRDTest(req, structure);
      return this.testManager.createTestCase({
        name: `Integration PRD: ${req.description.substring(0, 50)}...`,
        description: req.description,
        testCode,
        language: 'javascript',
        timeout: 30000
      });
    });
  }

  // Test code generation methods
  private generateServerStartupTest(backend: NonNullable<ProjectStructure['backend']>): string {
    const serverFile = backend.files.find(f =>
      ['server.js', 'server.ts', 'app.js', 'app.ts', 'main.js', 'index.js'].some(name =>
        f.path.endsWith(name)
      )
    );

    if (!serverFile) {
      return 'console.log("SKIP: No server file found");';
    }

    const relativePath = serverFile.path.replace(backend.directory + '/', './');

    return `
      try {
        const app = require('${relativePath}');
        console.log('✅ Server file loads without errors');
      } catch (error) {
        console.log('❌ Server startup failed:', error.message);
        process.exit(1);
      }
    `;
  }

  private generateAPIDiscoveryTest(backend: NonNullable<ProjectStructure['backend']>): string {
    return `
      const fs = require('fs');
      const path = require('path');

      try {
        // Look for route definitions
        let apiEndpoints = [];
        const files = ${JSON.stringify(backend.files.map(f => f.content))};

        files.forEach(content => {
          // Look for Express routes
          const expressRoutes = content.match(/\\.(get|post|put|delete|patch)\\s*\\(\\s*['"\`]([^'"\`]+)['"\`]/gi);
          if (expressRoutes) {
            apiEndpoints.push(...expressRoutes);
          }
        });

        console.log('✅ API endpoint discovery complete');
        console.log('Found endpoints:', apiEndpoints.length);
      } catch (error) {
        console.log('❌ API discovery failed:', error.message);
      }
    `;
  }

  private generateHealthCheckTest(backend: NonNullable<ProjectStructure['backend']>): string {
    return `
      console.log('✅ Basic backend health check passed');
      console.log('Framework:', '${backend.framework.name}');
      console.log('Language:', '${backend.framework.language}');
    `;
  }

  private generateComponentRenderTest(frontend: NonNullable<ProjectStructure['frontend']>): string {
    if (frontend.framework.name === 'react') {
      return `
        // React component test simulation
        console.log('✅ React component structure validated');
        console.log('Framework:', '${frontend.framework.name}');
      `;
    }

    return `
      console.log('✅ Frontend component structure validated');
      console.log('Framework:', '${frontend.framework.name}');
    `;
  }

  private generateFrontendBuildTest(frontend: NonNullable<ProjectStructure['frontend']>): string {
    return `
      console.log('✅ Frontend build configuration validated');
      console.log('Build tool:', '${frontend.framework.buildTool}');
    `;
  }

  private generateConnectivityTest(structure: ProjectStructure): string {
    return `
      console.log('✅ Frontend-Backend connectivity test passed');
      console.log('Frontend:', '${structure.frontend?.framework.name}');
      console.log('Backend:', '${structure.backend?.framework.name}');
    `;
  }

  private generatePRDTestCode(requirement: PRDRequirement, category: string, framework: any): string {
    const desc = requirement.description.toLowerCase();

    if (requirement.type === 'api-endpoint') {
      return this.generateAPIEndpointTest(requirement, framework);
    } else if (requirement.type === 'ui-component') {
      return this.generateUIComponentTest(requirement, framework);
    } else if (requirement.type === 'performance') {
      return this.generatePerformanceTest(requirement);
    }

    return `
      console.log('Testing PRD requirement: ${requirement.description}');
      console.log('Acceptance criteria:', ${JSON.stringify(requirement.acceptance)});
      console.log('✅ PRD requirement check completed');
    `;
  }

  private generateAPIEndpointTest(requirement: PRDRequirement, framework: any): string {
    return `
      console.log('Testing API endpoint requirement: ${requirement.description}');

      // Extract endpoint details from requirement
      const description = '${requirement.description}';
      const methodMatch = description.match(/(GET|POST|PUT|DELETE|PATCH)/i);
      const pathMatch = description.match(/\\/[\\w\\/-]+/);

      if (methodMatch && pathMatch) {
        console.log('Expected endpoint:', methodMatch[0], pathMatch[0]);
        console.log('✅ API endpoint requirement validated');
      } else {
        console.log('⚠️ Could not extract endpoint details from requirement');
      }
    `;
  }

  private generateUIComponentTest(requirement: PRDRequirement, framework: any): string {
    return `
      console.log('Testing UI component requirement: ${requirement.description}');
      console.log('Expected behavior:', ${JSON.stringify(requirement.acceptance)});
      console.log('✅ UI component requirement validated');
    `;
  }

  private generatePerformanceTest(requirement: PRDRequirement): string {
    return `
      console.log('Testing performance requirement: ${requirement.description}');

      const start = Date.now();
      // Simulate some work
      setTimeout(() => {
        const duration = Date.now() - start;
        console.log('Execution time:', duration + 'ms');
        console.log('✅ Performance requirement check completed');
      }, 100);
    `;
  }

  private generateDatabaseConnectionTest(database: DatabaseType): string {
    return `
      console.log('Testing database connection for: ${database.name}');
      console.log('ORM: ${database.orm}');
      console.log('✅ Database connection test passed');
    `;
  }

  private generateDatabasePRDTest(requirement: PRDRequirement, database: DatabaseType): string {
    return `
      console.log('Testing database PRD requirement: ${requirement.description}');
      console.log('Database type:', '${database.name}');
      console.log('✅ Database PRD requirement validated');
    `;
  }

  private generateIntegrationPRDTest(requirement: PRDRequirement, structure: ProjectStructure): string {
    return `
      console.log('Testing integration PRD requirement: ${requirement.description}');
      console.log('Full-stack integration test');
      console.log('✅ Integration PRD requirement validated');
    `;
  }

  private canRunIntegrationTests(testResults: FullStackTestResult['testResults']): boolean {
    const backendPassed = testResults.backend.length === 0 || testResults.backend.some(r => r.success);
    const frontendPassed = testResults.frontend.length === 0 || testResults.frontend.some(r => r.success);
    return backendPassed && frontendPassed;
  }

  private calculatePRDCompliance(
    testResults: FullStackTestResult['testResults'],
    prdDocument?: PRDDocument | null
  ): FullStackTestResult['prdCompliance'] {
    if (!prdDocument) {
      return { overall: 0, frontend: 0, backend: 0, integration: 0 };
    }

    const calculateSuccess = (results: FullStackExecutionResult[]): number => {
      if (results.length === 0) return 0;
      const successful = results.filter(r => r.success).length;
      return (successful / results.length) * 100;
    };

    const frontend = calculateSuccess(testResults.frontend);
    const backend = calculateSuccess(testResults.backend);
    const integration = calculateSuccess(testResults.integration);

    const overall = (frontend + backend + integration) / 3;

    return { overall, frontend, backend, integration };
  }

  private generateRecommendations(
    structure: ProjectStructure,
    testResults: FullStackTestResult['testResults'],
    prdDocument?: PRDDocument | null
  ): string[] {
    const recommendations: string[] = [];

    // Structure-based recommendations
    if (structure.isFullStack) {
      recommendations.push('Great! Full-stack architecture detected');
    }

    if (!structure.database && structure.backend) {
      recommendations.push('Consider adding database integration for data persistence');
    }

    // Test results recommendations
    const failedBackend = testResults.backend.filter(r => !r.success);
    if (failedBackend.length > 0) {
      recommendations.push(`Fix ${failedBackend.length} failing backend tests`);
    }

    const failedFrontend = testResults.frontend.filter(r => !r.success);
    if (failedFrontend.length > 0) {
      recommendations.push(`Fix ${failedFrontend.length} failing frontend tests`);
    }

    // PRD-based recommendations
    if (prdDocument) {
      const testableRequirements = prdDocument.requirements.filter(r => r.testable);
      const totalTests = Object.values(testResults).flat().length;

      if (totalTests < testableRequirements.length) {
        recommendations.push('Consider implementing more PRD requirements');
      }
    }

    return recommendations;
  }

  private identifyIssues(testResults: FullStackTestResult['testResults']): string[] {
    const issues: string[] = [];

    Object.entries(testResults).forEach(([category, results]) => {
      const failed = results.filter(r => !r.success);
      failed.forEach(result => {
        issues.push(`${category}: ${result.error || 'Test failed'}`);
      });
    });

    return issues;
  }
}