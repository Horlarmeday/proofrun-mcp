import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const userMessage = (lines: string[]) => ({
  messages: [{ role: 'user' as const, content: { type: 'text' as const, text: lines.join('\n') } }]
});

export function registerPrompts(server: McpServer): void {
  server.registerPrompt('generate_tests', {
    description: 'Generate test cases based on code requirements',
    argsSchema: {
      code: z.string().min(1).describe('The code to generate tests for'),
      requirements: z.string().optional().describe('Requirements or specifications')
    }
  }, ({ code, requirements }) => userMessage([
    'Write test cases for the code below, covering normal behaviour, edge cases and error handling.',
    'Each test must exit with a non-zero code when it fails; in JavaScript use node:assert, not console.assert.',
    'Submit the code with submit_code, then run the tests with run_tests.',
    ...(requirements ? [`\nRequirements:\n${requirements}`] : []),
    `\nCode:\n${code}`
  ]));

  server.registerPrompt('code_review', {
    description: 'Generate code review comments and suggestions',
    argsSchema: { code: z.string().min(1).describe('The code to review') }
  }, ({ code }) => userMessage([
    'Review the code below for bugs, security problems and maintainability.',
    'List findings by severity. For each, quote the code, explain the consequence and suggest a fix.',
    `\nCode:\n${code}`
  ]));
}
