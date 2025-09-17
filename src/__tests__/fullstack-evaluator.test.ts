import { FullStackEvaluator } from '../core/fullstack-evaluator';
import { Logger } from '../utils/logger';
import { ServerConfig } from '../types';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';

describe('FullStackEvaluator', () => {
  let evaluator: FullStackEvaluator;
  let logger: Logger;
  let config: ServerConfig;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mcp-fullstack-test-'));
    logger = new Logger('error'); // Suppress logs in tests
    config = {
      port: 3000,
      host: 'localhost',
      maxConcurrentExecutions: 5,
      executionTimeout: 10000,
      workspaceDir: tempDir,
      logLevel: 'error',
      enableDocker: false
    };
    evaluator = new FullStackEvaluator(config, logger);
  });

  afterEach(async () => {
    await fs.remove(tempDir);
  });

  describe('evaluateFullStackProject', () => {
    it('should evaluate a simple React + Express full-stack project', async () => {
      const files = [
        {
          path: 'frontend/package.json',
          content: '{"dependencies": {"react": "^18.0.0"}}',
          language: 'json'
        },
        {
          path: 'frontend/src/App.jsx',
          content: 'import React from "react"; export default function App() { return <div>Hello</div>; }',
          language: 'javascript'
        },
        {
          path: 'backend/package.json',
          content: '{"dependencies": {"express": "^4.18.0"}}',
          language: 'json'
        },
        {
          path: 'backend/server.js',
          content: 'const express = require("express"); const app = express(); app.listen(3001);',
          language: 'javascript'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('test-123', files);

      expect(result.submissionId).toBe('test-123');
      expect(result.projectStructure.isFullStack).toBe(true);
      expect(result.projectStructure.frontend?.framework.name).toBe('react');
      expect(result.projectStructure.backend?.framework.name).toBe('express');

      // Should have test results for both frontend and backend
      expect(result.testResults.frontend.length).toBeGreaterThan(0);
      expect(result.testResults.backend.length).toBeGreaterThan(0);

      // Should have some recommendations
      expect(result.recommendations.length).toBeGreaterThan(0);
    }, 15000);

    it('should evaluate project with PRD compliance', async () => {
      const files = [
        {
          path: 'server/app.js',
          content: `
            const express = require('express');
            const app = express();
            app.get('/api/users', (req, res) => res.json([]));
            app.listen(3000);
          `,
          language: 'javascript'
        },
        {
          path: 'client/index.html',
          content: '<html><body><div id="app"></div></body></html>',
          language: 'html'
        }
      ];

      const prd = `
# User Management API

## Backend Requirements
1. GET /api/users endpoint should return user array
2. Server should start on port 3000

## Frontend Requirements
1. Application should have a main container
2. HTML should be valid
      `;

      const result = await evaluator.evaluateFullStackProject('prd-test', files, prd);

      expect(result.submissionId).toBe('prd-test');
      expect(result.prdCompliance.overall).toBeGreaterThan(0);
      expect(result.testResults.backend.some(r => r.requirementId)).toBe(true);
    }, 15000);

    it('should handle frontend-only project', async () => {
      const files = [
        {
          path: 'src/App.js',
          content: 'function App() { return React.createElement("div", null, "Hello"); }',
          language: 'javascript'
        },
        {
          path: 'package.json',
          content: '{"dependencies": {"react": "^18.0.0"}}',
          language: 'json'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('frontend-only', files);

      expect(result.projectStructure.isFullStack).toBe(false);
      expect(result.projectStructure.frontend).not.toBeNull();
      expect(result.projectStructure.backend).toBeNull();
      expect(result.testResults.frontend.length).toBeGreaterThan(0);
      expect(result.testResults.backend.length).toBe(0);
      expect(result.testResults.integration.length).toBe(0);
    }, 10000);

    it('should handle backend-only project', async () => {
      const files = [
        {
          path: 'index.js',
          content: 'const express = require("express"); const app = express(); module.exports = app;',
          language: 'javascript'
        },
        {
          path: 'package.json',
          content: '{"dependencies": {"express": "^4.18.0"}}',
          language: 'json'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('backend-only', files);

      expect(result.projectStructure.isFullStack).toBe(false);
      expect(result.projectStructure.backend).not.toBeNull();
      expect(result.projectStructure.frontend).toBeNull();
      expect(result.testResults.backend.length).toBeGreaterThan(0);
      expect(result.testResults.frontend.length).toBe(0);
      expect(result.testResults.integration.length).toBe(0);
    }, 10000);

    it('should detect and test database integration', async () => {
      const files = [
        {
          path: 'server.js',
          content: `
            const express = require('express');
            const mongoose = require('mongoose');
            mongoose.connect('mongodb://localhost:27017/test');
            const app = express();
          `,
          language: 'javascript'
        },
        {
          path: 'package.json',
          content: '{"dependencies": {"express": "^4.18.0", "mongoose": "^6.0.0"}}',
          language: 'json'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('db-test', files);

      expect(result.projectStructure.database).not.toBeNull();
      expect(result.projectStructure.database?.name).toBe('mongodb');
      expect(result.projectStructure.database?.orm).toBe('mongoose');
    }, 10000);

    it('should provide meaningful recommendations', async () => {
      const files = [
        {
          path: 'frontend/src/App.js',
          content: 'function App() { return "Hello"; }',
          language: 'javascript'
        },
        {
          path: 'backend/server.js',
          content: 'console.log("Server started");',
          language: 'javascript'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('recommendations-test', files);

      expect(result.recommendations.length).toBeGreaterThan(0);
      expect(result.recommendations.some(r => r.includes('database'))).toBe(true);
    }, 10000);

    it('should handle projects with alternative directory names', async () => {
      const files = [
        {
          path: 'client/package.json',
          content: '{"dependencies": {"vue": "^3.0.0"}}',
          language: 'json'
        },
        {
          path: 'client/src/App.vue',
          content: '<template><div>Hello Vue</div></template>',
          language: 'javascript'
        },
        {
          path: 'api/main.go',
          content: 'package main\nimport "github.com/gin-gonic/gin"\nfunc main() {}',
          language: 'go'
        },
        {
          path: 'api/go.mod',
          content: 'module api\nrequire github.com/gin-gonic/gin v1.9.0',
          language: 'text'
        }
      ];

      const result = await evaluator.evaluateFullStackProject('alt-dirs', files);

      expect(result.projectStructure.isFullStack).toBe(true);
      expect(result.projectStructure.frontend?.directory).toBe('client');
      expect(result.projectStructure.frontend?.framework.name).toBe('vue');
      expect(result.projectStructure.backend?.directory).toBe('api');
      expect(result.projectStructure.backend?.framework.name).toBe('gin');
      expect(result.projectStructure.backend?.framework.language).toBe('go');
    }, 10000);

    it('should calculate PRD compliance accurately', async () => {
      const files = [
        {
          path: 'app.js',
          content: 'const express = require("express"); module.exports = express();',
          language: 'javascript'
        }
      ];

      const prd = `
# Simple API

## Requirements
1. Should use Express framework
2. Should export the app
3. Should be ready for extensions
      `;

      const result = await evaluator.evaluateFullStackProject('compliance-test', files, prd);

      expect(result.prdCompliance.overall).toBeGreaterThan(0);
      expect(result.prdCompliance.backend).toBeGreaterThan(0);
    }, 10000);
  });
});