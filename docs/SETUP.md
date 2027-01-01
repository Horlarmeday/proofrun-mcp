# MCP Test Suite Setup Guide

This guide will help you set up the MCP Test Suite server for local development and IDE integration.

## Prerequisites

- Node.js 18.19+
- npm or yarn
- Git
- Docker, which runs all submitted code

## Installation Steps

### 1. Clone and Setup

```bash
git clone <your-repo-url>
cd test-suite
npm install
npm run build
node dist/server.js setup javascript python
```

### 2. Configuration

All settings are optional. Set them in the `env` block of your MCP client configuration; the README lists them.

### 3. Test the Server

```bash
# Run in development mode
npm run dev

# Or build and run
npm run build
npm start
```

The server logs to stderr and then waits for an MCP client on stdin:
```
[2024-01-15T10:00:00.000Z] [INFO] proofrun-mcp ready on stdio
```

## IDE Integration

### Cursor IDE Integration

1. **Open the Cursor config**: `~/.cursor/mcp.json`, or `.cursor/mcp.json` inside a project

2. **Add MCP Server Configuration**:
   ```json
   {
     "mcpServers": {
       "test-suite": {
         "command": "node",
         "args": ["/full/path/to/test-suite/dist/server.js"],
         "env": {
           "NODE_ENV": "development",
           "MCP_LOG_LEVEL": "info"
         }
       }
     }
   }
   ```

3. **Update the Path**: Replace `/full/path/to/test-suite` with your actual project path

4. **Restart Cursor IDE**

### Claude Desktop Integration

1. **Find Claude Desktop Config**:
   - macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
   - Windows: `%APPDATA%\Claude\claude_desktop_config.json`

2. **Add Configuration**:
   ```json
   {
     "mcpServers": {
       "test-suite": {
         "command": "node",
         "args": ["/full/path/to/test-suite/dist/server.js"],
         "env": {
           "MCP_LOG_LEVEL": "info"
         }
       }
     }
   }
   ```

3. **Restart Claude Desktop**

### VS Code with MCP Extension

If using VS Code with an MCP extension:

1. Install MCP extension from marketplace
2. Add server configuration to settings:
   ```json
   {
     "mcp.servers": {
       "test-suite": {
         "command": "node",
         "args": ["dist/server.js"],
         "cwd": "/full/path/to/test-suite"
       }
     }
   }
   ```

## Verification

### Test MCP Tools

After integration, you should see these tools available in your IDE:

- `run_project` - Install and test a local project in a container
- `get_project_run` - Get the progress or result of a project run
- `verify_requirements` - Check PRD requirements against tests that ran
- `submit_code` - Submit code for evaluation
- `run_tests` - Execute tests on code
- `get_results` - Get execution results
- `validate_code` - Validate code syntax
- `evaluate_fullstack_project` - Check project structure and syntax, and list PRD requirements
- `analyze_project_structure` - Analyze project structure and frameworks

### Test MCP Resources

These resources should be accessible:

- `code://submissions` - Code submissions list
- `code://results` - Test execution results
- `code://metrics` - Performance metrics

### Sample Test

Try this sample interaction in your IDE:

```
User: "Can you help me evaluate this JavaScript function?"