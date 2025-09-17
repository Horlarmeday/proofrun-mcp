#!/usr/bin/env node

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
import { TestManager } from './core/test-manager.js';
import { MetricsCollector } from './core/metrics.js';
import { FullStackEvaluator } from './core/fullstack-evaluator.js';

class MCPTestSuiteServer {
  private server: Server;
  private config = loadConfig();
  private logger = new Logger(this.config.logLevel);
  private evaluator = new CodeEvaluator(this.config, this.logger);
  private testManager = new TestManager(this.logger);
  private metricsCollector = new MetricsCollector();
  private fullStackEvaluator = new FullStackEvaluator(this.config, this.logger);

  constructor() {
    this.server = new Server(
      {
        name: 'test-suite',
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
          description: 'Execute tests for submitted code',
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
            required: ['submissionId']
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
          description: 'Validate code syntax and structure',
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
          description: 'Evaluate full-stack project with PRD compliance checking',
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
      prompts: [
        {
          name: 'generate_tests',
          description: 'Generate test cases based on code requirements',
          arguments: [
            {
              name: 'code',
              description: 'The code to generate tests for',
              required: true
            },
            {
              name: 'requirements',
              description: 'Requirements or specifications',
              required: false
            }
          ]
        },
        {
          name: 'code_review',
          description: 'Generate code review comments and suggestions',
          arguments: [
            {
              name: 'code',
              description: 'The code to review',
              required: true
            }
          ]
        }
      ]
    }));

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
        throw new McpError(
          ErrorCode.InternalError,
          `Tool execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        );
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
    const result = await this.evaluator.submitCode(args);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            submissionId: result.id,
            message: 'Code submitted successfully',
            files: result.files.length
          }, null, 2)
        }
      ]
    };
  }

  private async handleRunTests(args: any): Promise<any> {
    this.logger.info('Handling test execution', { submissionId: args.submissionId });
    const results = await this.evaluator.runTests(args.submissionId, args.testCases || []);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            results,
            summary: {
              total: results.length,
              passed: results.filter(r => r.success).length,
              failed: results.filter(r => !r.success).length
            }
          }, null, 2)
        }
      ]
    };
  }

  private async handleGetResults(args: any): Promise<any> {
    this.logger.info('Handling results request', { submissionId: args.submissionId });
    const results = this.evaluator.getResults(args.submissionId);
    const metrics = this.metricsCollector.getMetrics(args.submissionId);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            results,
            metrics
          }, null, 2)
        }
      ]
    };
  }

  private async handleValidateCode(args: any): Promise<any> {
    this.logger.info('Handling code validation', { language: args.language });
    const validation = await this.evaluator.validateCode(args.code, args.language);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            success: true,
            validation
          }, null, 2)
        }
      ]
    };
  }

  private async handleEvaluateFullStackProject(args: any): Promise<any> {
    this.logger.info('Handling full-stack project evaluation', {
      fileCount: args.files?.length,
      hasPRD: !!args.prd
    });

    try {
      const result = await this.fullStackEvaluator.evaluateFullStackProject(
        'fullstack-' + Date.now(),
        args.files,
        args.prd
      );

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              success: true,
              submissionId: result.submissionId,
              projectStructure: {
                isFullStack: result.projectStructure.isFullStack,
                frontend: result.projectStructure.frontend?.framework.name || 'none',
                backend: result.projectStructure.backend?.framework.name || 'none',
                database: result.projectStructure.database?.name || 'none'
              },
              prdCompliance: result.prdCompliance,
              testSummary: {
                frontend: {
                  total: result.testResults.frontend.length,
                  passed: result.testResults.frontend.filter(r => r.success).length
                },
                backend: {
                  total: result.testResults.backend.length,
                  passed: result.testResults.backend.filter(r => r.success).length
                },
                integration: {
                  total: result.testResults.integration.length,
                  passed: result.testResults.integration.filter(r => r.success).length
                }
              },
              recommendations: result.recommendations.slice(0, 5), // Limit recommendations
              issues: result.issues.slice(0, 10) // Limit issues
            }, null, 2)
          }
        ]
      };
    } catch (error) {
      this.logger.error('Full-stack evaluation failed', error);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : 'Unknown error',
              message: 'Full-stack project evaluation failed'
            }, null, 2)
          }
        ]
      };
    }
  }

  private async handleAnalyzeProjectStructure(args: any): Promise<any> {
    this.logger.info('Handling project structure analysis', { fileCount: args.files?.length });

    try {
      const projectAnalyzer = this.fullStackEvaluator['projectAnalyzer'];
      const structure = projectAnalyzer.analyzeProjectStructure(args.files);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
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
            }, null, 2)
          }
        ]
      };
    } catch (error) {
      this.logger.error('Project structure analysis failed', error);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              success: false,
              error: error instanceof Error ? error.message : 'Unknown error',
              message: 'Project structure analysis failed'
            }, null, 2)
          }
        ]
      };
    }
  }

  async start(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    this.logger.info(`MCP Test Suite Server started on ${this.config.host}:${this.config.port}`);
  }
}

// Start the server
async function main(): Promise<void> {
  const server = new MCPTestSuiteServer();
  await server.start();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error('Failed to start server:', error);
    process.exit(1);
  });
}