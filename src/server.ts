#!/usr/bin/env node

import { randomUUID } from 'crypto';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema
} from '@modelcontextprotocol/sdk/types.js';
import { loadConfig } from './config/server.js';
import { Logger } from './utils/logger.js';
import { CodeEvaluator } from './core/evaluator.js';
import { MetricsCollector } from './core/metrics.js';
import { FullStackEvaluator } from './core/fullstack-evaluator.js';
import { getPrompt, listPrompts } from './prompts.js';

class MCPTestSuiteServer {
  private server: Server;
  private config = loadConfig();
  private logger = new Logger(this.config.logLevel);
  private evaluator = new CodeEvaluator(this.config, this.logger);
  private metricsCollector = new MetricsCollector();
  private fullStackEvaluator = new FullStackEvaluator(this.logger);

  constructor() {
    this.server = new Server(
      {
        name: 'proofrun-mcp',
        version: '1.0.0'
      },
      {
        capabilities: {
          tools: {},
          resources: {},
          prompts: {}
        }
      }
    );

    this.setupHandlers();
    this.logger.info('MCP Test Suite Server initialized');
  }

  private setupHandlers(): void {
    // List available tools
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'submit_code',
          description: 'Submit code for evaluation and testing',
          inputSchema: {
            type: 'object',
            properties: {
              files: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    path: { type: 'string' },
                    content: { type: 'string' },
                    language: { type: 'string' }
                  },
                  required: ['path', 'content', 'language']
                }
              },
              metadata: {
                type: 'object',
                properties: {
                  description: { type: 'string' },
                  requirements: { type: 'string' },
                  testFramework: { type: 'string' }
                }
              }
            },
            required: ['files']
          }
        },
        {
          name: 'run_tests',
          description: 'Run test programs against submitted code. A test passes when it exits with code 0, so use node:assert rather than console.assert in JavaScript. Code runs directly on this machine without a sandbox.',
          inputSchema: {
            type: 'object',
            properties: {
              submissionId: { type: 'string' },
              testCases: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    testCode: { type: 'string' },
                    language: { type: 'string' },
                    timeout: { type: 'number' }
                  },
                  required: ['name', 'testCode', 'language']
                }
              }
            },
            required: ['submissionId', 'testCases']
          }
        },
        {
          name: 'get_results',
          description: 'Get execution results and metrics',
          inputSchema: {
            type: 'object',
            properties: {
              submissionId: { type: 'string' }
            },
            required: ['submissionId']
          }
        },
        {
          name: 'validate_code',
          description: 'Check code syntax without running it',
          inputSchema: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              language: { type: 'string' }
            },
            required: ['code', 'language']
          }
        },
        {
          name: 'evaluate_fullstack_project',
          description: 'Detect the project structure, check file syntax and list the PRD requirements. It does not run the project, so requirements are reported as not_verified.',
          inputSchema: {
            type: 'object',
            properties: {
              files: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    path: { type: 'string' },
                    content: { type: 'string' },
                    language: { type: 'string' }
                  },
                  required: ['path', 'content', 'language']
                }
              },
              prd: { type: 'string', description: 'Product Requirements Document content' },
              metadata: {
                type: 'object',
                properties: {
                  description: { type: 'string' },
                  projectType: { type: 'string' },
                  expectedStructure: { type: 'string' }
                }
              }
            },
            required: ['files']
          }
        },
        {
          name: 'analyze_project_structure',
          description: 'Analyze project structure and detect frameworks',
          inputSchema: {
            type: 'object',
            properties: {
              files: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    path: { type: 'string' },
                    content: { type: 'string' },
                    language: { type: 'string' }
                  },
                  required: ['path', 'content', 'language']
                }
              }
            },
            required: ['files']
          }
        }
      ]
    }));

    // List available resources
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [
        {
          uri: 'code://submissions',
          name: 'Code Submissions',
          description: 'List of all code submissions',
          mimeType: 'application/json'
        },
        {
          uri: 'code://results',
          name: 'Test Results',
          description: 'Test execution results and logs',
          mimeType: 'application/json'
        },
        {
          uri: 'code://metrics',
          name: 'Performance Metrics',
          description: 'Performance and quality metrics',
          mimeType: 'application/json'
        }
      ]
    }));

    // List available prompts
    this.server.setRequestHandler(ListPromptsRequestSchema, async () => ({
      prompts: listPrompts()
    }));

    this.server.setRequestHandler(GetPromptRequestSchema, async (request) =>
      getPrompt(request.params.name, request.params.arguments)
    );

    // Handle tool calls
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        switch (name) {
          case 'submit_code':
            return await this.handleSubmitCode(args);
          case 'run_tests':
            return await this.handleRunTests(args);
          case 'get_results':
            return await this.handleGetResults(args);
          case 'validate_code':
            return await this.handleValidateCode(args);
          case 'evaluate_fullstack_project':
            return await this.handleEvaluateFullStackProject(args);
          case 'analyze_project_structure':
            return await this.handleAnalyzeProjectStructure(args);
          default:
            throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
        }
      } catch (error) {
        this.logger.error(`Tool execution error: ${name}`, error);
        if (error instanceof McpError) throw error;
        return this.jsonResult({
          success: false,
          error: error instanceof Error ? error.message : String(error)
        }, true);
      }
    });

    // Handle resource reads
    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      const { uri } = request.params;

      try {
        switch (uri) {
          case 'code://submissions':
            return {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(this.evaluator.getSubmissions(), null, 2)
                }
              ]
            };
          case 'code://results':
            return {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(this.evaluator.getAllResults(), null, 2)
                }
              ]
            };
          case 'code://metrics':
            return {
              contents: [
                {
                  uri,
                  mimeType: 'application/json',
                  text: JSON.stringify(this.metricsCollector.getAllMetrics(), null, 2)
                }
              ]
            };
          default:
            throw new McpError(ErrorCode.InvalidRequest, `Unknown resource: ${uri}`);
        }
      } catch (error) {
        this.logger.error(`Resource read error: ${uri}`, error);
        throw new McpError(ErrorCode.InternalError, 'Failed to read resource');
      }
    });
  }

  private async handleSubmitCode(args: any): Promise<any> {
    this.logger.info('Handling code submission', { fileCount: args.files?.length });
    const submission = await this.evaluator.submitCode(args);
    return this.jsonResult({
      success: true,
      submissionId: submission.id,
      message: 'Code submitted successfully',
      files: submission.files.length
    });
  }

  private async handleRunTests(args: any): Promise<any> {
    this.logger.info('Handling test execution', { submissionId: args.submissionId });
    const results = await this.evaluator.runTests(args.submissionId, args.testCases ?? []);
    this.metricsCollector.collectMetrics(args.submissionId, this.evaluator.getResults(args.submissionId));
    const passed = results.filter(result => result.success).length;

    return this.jsonResult({
      success: passed === results.length,
      results,
      summary: { total: results.length, passed, failed: results.length - passed }
    });
  }

  private async handleGetResults(args: any): Promise<any> {
    this.logger.info('Handling results request', { submissionId: args.submissionId });
    return this.jsonResult({
      success: true,
      results: this.evaluator.getResults(args.submissionId),
      metrics: this.metricsCollector.getMetrics(args.submissionId) ?? null
    });
  }

  private async handleValidateCode(args: any): Promise<any> {
    this.logger.info('Handling code validation', { language: args.language });
    return this.jsonResult({
      success: true,
      validation: await this.evaluator.validateCode(args.code, args.language)
    });
  }

  private async handleEvaluateFullStackProject(args: any): Promise<any> {
    this.logger.info('Handling full-stack project evaluation', {
      fileCount: args.files?.length,
      hasPRD: !!args.prd
    });
    const { projectStructure, ...evaluation } = await this.fullStackEvaluator.evaluateFullStackProject(
      randomUUID(),
      args.files,
      args.prd
    );

    return this.jsonResult({
      ...evaluation,
      projectStructure: {
        isFullStack: projectStructure.isFullStack,
        frontend: projectStructure.frontend?.framework.name ?? null,
        backend: projectStructure.backend?.framework.name ?? null,
        database: projectStructure.database?.name ?? null
      }
    });
  }

  private async handleAnalyzeProjectStructure(args: any): Promise<any> {
    this.logger.info('Handling project structure analysis', { fileCount: args.files?.length });
    const structure = this.fullStackEvaluator.analyzeStructure(args.files);

    return this.jsonResult({
      success: true,
      structure: {
        isFullStack: structure.isFullStack,
        frontend: structure.frontend ? {
          directory: structure.frontend.directory,
          framework: structure.frontend.framework.name,
          buildTool: structure.frontend.framework.buildTool,
          fileCount: structure.frontend.files.length
        } : null,
        backend: structure.backend ? {
          directory: structure.backend.directory,
          framework: structure.backend.framework.name,
          language: structure.backend.framework.language,
          fileCount: structure.backend.files.length
        } : null,
        database: structure.database ? {
          type: structure.database.name,
          orm: structure.database.orm
        } : null,
        summary: {
          totalFiles: args.files.length,
          configFiles: structure.config.length,
          testFiles: structure.tests.length,
          docFiles: structure.docs.length
        }
      }
    });
  }

  private jsonResult(payload: unknown, isError = false) {
    return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError };
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    this.logger.info('MCP Test Suite Server started on stdio');
  }
}

// Start the server
async function main(): Promise<void> {
  const server = new MCPTestSuiteServer();
  await server.start();
}

main().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
