# Setup guide

## 1. Install

You need Node.js 20 or later, and Docker running.

```bash
git clone https://github.com/Horlarmeday/proofrun-mcp.git
cd proofrun-mcp
npm install
npm run build
node dist/server.js setup javascript python
```

Name the languages you need: `javascript`, `typescript`, `python`, `java`, `go`, `rust`, `c`, `cpp`. With no names, `setup` installs them all, about 4 GB.

## 2. Connect your MCP client

Use the absolute path to `dist/server.js` in every case, then restart the client.

**Claude Code**

```bash
claude mcp add proofrun -- node /absolute/path/to/proofrun-mcp/dist/server.js
```

**Claude Desktop** and **Cursor**

Copy the `proofrun` entry from [configs/claude-desktop.json](../configs/claude-desktop.json) into:

- Claude Desktop on macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Claude Desktop on Windows: `%APPDATA%\Claude\claude_desktop_config.json`
- Cursor: `~/.cursor/mcp.json`, or `.cursor/mcp.json` inside a project

**VS Code**

Create `.vscode/mcp.json` in your project:

```json
{
  "servers": {
    "proofrun": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/proofrun-mcp/dist/server.js"]
    }
  }
}
```

## 3. Try it

Ask your assistant:

> Run the project in /absolute/path/to/my-project with proofrun and tell me which tests fail.

To check a project against a requirements document, use the `verify_prd` prompt. The [README](../README.md) describes every tool and setting.

## Troubleshooting

| Message | What to do |
|---|---|
| `Docker is required to run code` | Install Docker, and make sure your MCP client can find the `docker` command |
| `Docker is not responding` | Start Docker |
| `The container image for … is not installed` | Run the `setup` command shown in the message |
| `No supported project was found` | Point to the folder that contains the project's manifest, such as `package.json` |
| `The project could not be copied into the sandbox` | In Docker Desktop, allow file sharing for that folder. On Linux, do not run the server as root |

Logs go to stderr. Set `MCP_LOG_LEVEL=debug` in the client's `env` block for more detail.
