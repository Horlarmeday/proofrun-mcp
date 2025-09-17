# MCP Test Suite Setup Guide

This guide will help you set up the MCP Test Suite server for local development and IDE integration.

## Prerequisites

- Node.js 18+
- npm or yarn
- Git
- Supported languages installed locally (Python 3, Java, Go, Rust, etc.)

## Installation Steps

### 1. Clone and Setup

```bash
git clone <your-repo-url>
cd test-suite
npm install
npm run build
```

### 2. Environment Configuration

Create a `.env` file in the root directory:

```bash
# Server Configuration
MCP_PORT=3000
MCP_HOST=localhost
MCP_LOG_LEVEL=info

# Execution Settings
MCP_TIMEOUT=30000
MCP_WORKSPACE=/tmp/mcp-test-suite
MCP_ENABLE_DOCKER=false

# Development Settings
NODE_ENV=development
```

### 3. Test the Server

```bash
# Run in development mode
npm run dev

# Or build and run
npm run build
npm start
```

The server should start and display:
```
[2024-01-15T10:00:00.000Z] [INFO] MCP Test Suite Server initialized
[2024-01-15T10:00:00.000Z] [INFO] Workspace directory ensured {"dir":"/tmp/mcp-test-suite"}
[2024-01-15T10:00:00.000Z] [INFO] MCP Test Suite Server started on localhost:3000
```

## IDE Integration

### Cursor IDE Integration

1. **Find Cursor Config Directory**:
   - macOS: `~/Library/Application Support/Cursor/User/globalStorage/rooveterinaryinc.cursor-mcp/settings.json`
   - Windows: `%APPDATA%\Cursor\User\globalStorage\rooveterinaryinc.cursor-mcp\settings.json`
   - Linux: `~/.config/Cursor/User/globalStorage/rooveterinaryinc.cursor-mcp/settings.json`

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

- `submit_code` - Submit code for evaluation
- `run_tests` - Execute tests on code
- `get_results` - Get execution results
- `validate_code` - Validate code syntax
- `evaluate_fullstack_project` - Evaluate full-stack projects with PRD compliance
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