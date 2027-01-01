import { ProjectAnalyzer } from '../core/project-analyzer';
import { Logger } from '../utils/logger';
import { ProjectFile } from '../types/project';

describe('ProjectAnalyzer', () => {
  let analyzer: ProjectAnalyzer;
  let logger: Logger;

  beforeEach(() => {
    logger = new Logger('error'); // Suppress logs in tests
    analyzer = new ProjectAnalyzer(logger);
  });

  describe('analyzeProjectStructure', () => {
    it('should detect a React frontend project', () => {
      const files: ProjectFile[] = [
        {
          path: 'frontend/package.json',
          content: '{"dependencies": {"react": "^18.0.0"}}',
          language: 'json'
        },
        {
          path: 'frontend/src/App.jsx',
          content: 'import React from "react"; export default function App() { return <div>Hello</div>; }',
          language: 'javascript'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.frontend).not.toBeNull();
      expect(structure.frontend?.directory).toBe('frontend');
      expect(structure.frontend?.framework.name).toBe('react');
      expect(structure.backend).toBeNull();
      expect(structure.isFullStack).toBe(false);
    });

    it('should detect an Express backend project', () => {
      const files: ProjectFile[] = [
        {
          path: 'server/package.json',
          content: '{"dependencies": {"express": "^4.18.0"}}',
          language: 'json'
        },
        {
          path: 'server/app.js',
          content: 'const express = require("express"); const app = express();',
          language: 'javascript'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.backend).not.toBeNull();
      expect(structure.backend?.directory).toBe('server');
      expect(structure.backend?.framework.name).toBe('express');
      expect(structure.frontend).toBeNull();
      expect(structure.isFullStack).toBe(false);
    });

    it('should detect a full-stack project with client and server folders', () => {
      const files: ProjectFile[] = [
        {
          path: 'client/package.json',
          content: '{"dependencies": {"react": "^18.0.0", "vite": "^4.0.0"}}',
          language: 'json'
        },
        {
          path: 'client/src/App.jsx',
          content: 'import React from "react"; export default function App() { return <div>Hello</div>; }',
          language: 'javascript'
        },
        {
          path: 'server/package.json',
          content: '{"dependencies": {"express": "^4.18.0", "mongoose": "^6.0.0"}}',
          language: 'json'
        },
        {
          path: 'server/index.js',
          content: 'const express = require("express"); const mongoose = require("mongoose");',
          language: 'javascript'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.isFullStack).toBe(true);
      expect(structure.frontend?.directory).toBe('client');
      expect(structure.frontend?.framework.name).toBe('react');
      expect(structure.frontend?.framework.buildTool).toBe('vite');
      expect(structure.backend?.directory).toBe('server');
      expect(structure.backend?.framework.name).toBe('express');
      expect(structure.database?.name).toBe('mongodb');
      expect(structure.database?.orm).toBe('mongoose');
    });

    it('should detect Next.js as frontend framework', () => {
      const files: ProjectFile[] = [
        {
          path: 'package.json',
          content: '{"dependencies": {"next": "^13.0.0", "react": "^18.0.0"}}',
          language: 'json'
        },
        {
          path: 'next.config.js',
          content: 'module.exports = { reactStrictMode: true };',
          language: 'javascript'
        },
        {
          path: 'pages/index.js',
          content: 'export default function Home() { return <div>Hello Next.js</div>; }',
          language: 'javascript'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.frontend?.framework.name).toBe('nextjs');
    });

    it('should detect Python Django backend', () => {
      const files: ProjectFile[] = [
        {
          path: 'backend/requirements.txt',
          content: 'django==4.2.0\npsycopg2==2.9.0',
          language: 'text'
        },
        {
          path: 'backend/manage.py',
          content: 'import django; from django.core.management import execute_from_command_line',
          language: 'python'
        },
        {
          path: 'backend/settings.py',
          content: 'DATABASES = {"default": {"ENGINE": "django.db.backends.postgresql"}}',
          language: 'python'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.backend?.framework.name).toBe('django');
      expect(structure.backend?.framework.language).toBe('python');
      expect(structure.database?.name).toBe('postgresql');
    });

    it('should detect Go backend with Gin framework', () => {
      const files: ProjectFile[] = [
        {
          path: 'api/go.mod',
          content: 'module myapi\n\nrequire github.com/gin-gonic/gin v1.9.0',
          language: 'text'
        },
        {
          path: 'api/main.go',
          content: 'package main\nimport "github.com/gin-gonic/gin"\nfunc main() { r := gin.Default() }',
          language: 'go'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.backend?.framework.name).toBe('gin');
      expect(structure.backend?.framework.language).toBe('go');
      expect(structure.backend?.directory).toBe('api');
    });

    it('should categorize config, test, and doc files correctly', () => {
      const files: ProjectFile[] = [
        {
          path: 'package.json',
          content: '{"name": "test"}',
          language: 'json'
        },
        {
          path: 'tsconfig.json',
          content: '{"compilerOptions": {}}',
          language: 'json'
        },
        {
          path: 'src/utils.test.js',
          content: 'test("should work", () => {})',
          language: 'javascript'
        },
        {
          path: '__tests__/integration.spec.js',
          content: 'describe("integration", () => {})',
          language: 'javascript'
        },
        {
          path: 'README.md',
          content: '# My Project',
          language: 'markdown'
        },
        {
          path: 'docs/api.md',
          content: '# API Documentation',
          language: 'markdown'
        },
        {
          path: '.env',
          content: 'NODE_ENV=development',
          language: 'text'
        }
      ];

      const structure = analyzer.analyzeProjectStructure(files);

      expect(structure.config.length).toBeGreaterThan(0);
      expect(structure.tests.length).toBe(2);
      expect(structure.docs.length).toBe(2);

      // Check specific files are categorized correctly
      expect(structure.config.some(f => f.path === 'package.json')).toBe(true);
      expect(structure.config.some(f => f.path === 'tsconfig.json')).toBe(true);
      expect(structure.config.some(f => f.path === '.env')).toBe(true);
      expect(structure.tests.some(f => f.path.includes('test'))).toBe(true);
      expect(structure.docs.some(f => f.path === 'README.md')).toBe(true);
    });

    it('includes nested files when the project is in the root directory', () => {
      const structure = analyzer.analyzeProjectStructure([
        { path: 'package.json', content: '{"dependencies": {"react": "^18.0.0"}}', language: 'json' },
        { path: 'src/App.jsx', content: 'export default () => null;', language: 'javascript' },
        { path: 'server/package.json', content: '{"dependencies": {"express": "^4.18.0"}}', language: 'json' },
        { path: 'server/index.js', content: 'const express = require("express");', language: 'javascript' }
      ]);

      expect(structure.frontend?.directory).toBe('');
      expect(structure.frontend?.files.map(f => f.path)).toEqual(['package.json', 'src/App.jsx']);
      expect(structure.backend?.directory).toBe('server');
      expect(structure.isFullStack).toBe(true);
    });

    it('should handle empty file list gracefully', () => {
      const structure = analyzer.analyzeProjectStructure([]);

      expect(structure.frontend).toBeNull();
      expect(structure.backend).toBeNull();
      expect(structure.database).toBeNull();
      expect(structure.isFullStack).toBe(false);
      expect(structure.config).toHaveLength(0);
      expect(structure.tests).toHaveLength(0);
      expect(structure.docs).toHaveLength(0);
    });
  });
});