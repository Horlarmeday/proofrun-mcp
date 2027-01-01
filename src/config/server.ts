import { ServerConfig } from '../types/index.js';
import path from 'path';
import os from 'os';

export const defaultConfig: ServerConfig = {
  port: 5678,
  host: 'localhost',
  maxConcurrentExecutions: 5,
  executionTimeout: 30000, // 30 seconds
  workspaceDir: path.join(os.tmpdir(), 'mcp-test-suite'),
  logLevel: 'info'
};

export function loadConfig(): ServerConfig {
  const config = { ...defaultConfig };

  // Override with environment variables if present
  if (process.env.MCP_PORT) config.port = parseInt(process.env.MCP_PORT);
  if (process.env.MCP_HOST) config.host = process.env.MCP_HOST;
  if (process.env.MCP_TIMEOUT) config.executionTimeout = parseInt(process.env.MCP_TIMEOUT);
  if (process.env.MCP_WORKSPACE) config.workspaceDir = process.env.MCP_WORKSPACE;
  if (process.env.MCP_LOG_LEVEL) config.logLevel = process.env.MCP_LOG_LEVEL as any;
  if (process.env.MCP_ENABLE_DOCKER === 'true') {
    throw new Error('MCP_ENABLE_DOCKER=true is not supported yet: submitted code would run directly on this machine, not in a container');
  }

  return config;
}