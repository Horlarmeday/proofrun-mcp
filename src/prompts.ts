import { ErrorCode, GetPromptResult, McpError, Prompt } from '@modelcontextprotocol/sdk/types.js';

interface PromptDefinition extends Prompt {
  render: (args: Record<string, string>) => string;
}

const PROMPTS: PromptDefinition[] = [
  {
    name: 'generate_tests',
    description: 'Generate test cases based on code requirements',
    arguments: [
      { name: 'code', description: 'The code to generate tests for', required: true },
      { name: 'requirements', description: 'Requirements or specifications', required: false }
    ],
    render: ({ code, requirements }) => [
      'Write test cases for the code below, covering normal behaviour, edge cases and error handling.',
      'Each test must exit with a non-zero code when it fails; in JavaScript use node:assert, not console.assert.',
      'Submit the code with submit_code, then run the tests with run_tests.',
      ...(requirements ? [`\nRequirements:\n${requirements}`] : []),
      `\nCode:\n${code}`
    ].join('\n')
  },
  {
    name: 'code_review',
    description: 'Generate code review comments and suggestions',
    arguments: [{ name: 'code', description: 'The code to review', required: true }],
    render: ({ code }) => [
      'Review the code below for bugs, security problems and maintainability.',
      'List findings by severity. For each, quote the code, explain the consequence and suggest a fix.',
      `\nCode:\n${code}`
    ].join('\n')
  }
];

export function listPrompts(): Prompt[] {
  return PROMPTS.map(({ name, description, arguments: args }) => ({ name, description, arguments: args }));
}

export function getPrompt(name: string, args: Record<string, string> = {}): GetPromptResult {
  const prompt = PROMPTS.find(candidate => candidate.name === name);
  if (!prompt) {
    throw new McpError(ErrorCode.InvalidParams, `Unknown prompt: ${name}`);
  }
  const missing = (prompt.arguments ?? []).filter(argument => argument.required && !args[argument.name]);
  if (missing.length > 0) {
    throw new McpError(ErrorCode.InvalidParams, `Missing prompt arguments: ${missing.map(a => a.name).join(', ')}`);
  }
  return {
    description: prompt.description,
    messages: [{ role: 'user', content: { type: 'text', text: prompt.render(args) } }]
  };
}
