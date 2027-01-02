import { ProjectAnalyzer } from '../core/project-analyzer';
import { Logger } from '../utils/logger';

const analyzer = new ProjectAnalyzer(new Logger('error'));
const pkg = (dependencies: string[], devDependencies: string[] = []) => JSON.stringify({
  dependencies: Object.fromEntries(dependencies.map(name => [name, '1'])),
  devDependencies: Object.fromEntries(devDependencies.map(name => [name, '1']))
});

function detect(files: Record<string, string>, reverse = false) {
  const entries = Object.entries(files).map(([path, content]) => ({ path, content, language: '' }));
  const { frontend, backend, database } = analyzer.analyzeProjectStructure(reverse ? entries.reverse() : entries);
  return {
    frontend: frontend && [frontend.directory, frontend.framework.name, frontend.framework.buildTool],
    backend: backend && [backend.directory, backend.framework.name, backend.framework.language],
    database: database && [database.name, database.orm]
  };
}

describe('framework detection', () => {
  describe('frontend', () => {
    it('does not mistake Preact for React or Vitest for Vite', () => {
      const files = { 'package.json': pkg(['preact'], ['vitest']), 'index.html': '<script></script>', 'src/a.jsx': '' };
      expect(detect(files).frontend).toEqual(['', 'unknown', 'unknown']);
    });

    it('ignores package names that contain a framework name', () => {
      const files = { 'package.json': pkg(['vue', 'react-to-vue'], ['@vitest/ui']), 'index.html': '' };
      expect(detect(files).frontend).toEqual(['', 'vue', 'unknown']);
    });

    it('does not treat a command-line tool as a frontend', () => {
      expect(detect({
        'package.json': JSON.stringify({ name: 'react-free-cli', description: 'express yourself' }),
        'index.js': '// component; database connection; import React'
      })).toEqual({ frontend: null, backend: null, database: null });
    });

    it('does not treat a library with a Vite config as a frontend', () => {
      expect(detect({ 'package.json': pkg([], ['vite']), 'vite.config.ts': '', 'src/index.ts': '' }).frontend).toBeNull();
    });

    it('names tools from their config files', () => {
      expect(detect({ 'web/next.config.mjs': '', 'web/webpack.config.js': '' }).frontend).toEqual(['web', 'nextjs', 'webpack']);
    });

    it('recognises plain HTML projects', () => {
      expect(detect({ 'package.json': pkg([], ['vite']), 'index.html': '' }).frontend).toEqual(['', 'vanilla', 'vite']);
    });
  });

  describe('backend', () => {
    it.each<[string, Record<string, string>, unknown]>([
      ['Koa with fastify-plugin', { 'server/package.json': pkg(['koa', 'fastify-plugin']), 'server/app.js': '' }, ['server', 'koa', 'javascript']],
      ['chi in a module named engine', { 'api/go.mod': 'module engine\nrequire github.com/go-chi/chi/v5 v5.0.0', 'api/main.go': '' }, ['api', 'unknown', 'go']],
      ['Echo with a version suffix', { 'go.mod': 'module x\nrequire github.com/labstack/echo/v4 v4.1.0', 'main.go': '' }, ['', 'echo', 'go']],
      ['Flask moved from Django', { 'backend/requirements.txt': '# moved from django\nflask==3', 'backend/main.py': '' }, ['backend', 'flask', 'python']],
      ['Django with JavaScript assets', { 'backend/pyproject.toml': '[project]\ndependencies = ["Django"]', 'backend/static/a.js': '' }, ['backend', 'django', 'python']],
      ['Java without Spring', { 'server/pom.xml': '<project/>', 'server/x/controllers/A.java': '' }, ['server', 'unknown', 'java']],
      ['Java with Spring', { 'build.gradle': "plugins { id 'org.springframework.boot' version '3' }", 'src/A.java': '' }, ['', 'spring', 'java']],
      ['Express with a root HTML file', { 'package.json': pkg(['express']), 'index.html': '', 'index.js': '' }, ['', 'express', 'javascript']]
    ])('detects %s', (_name, files, expected) => {
      expect(detect(files)).toMatchObject({ frontend: null, backend: expected });
    });

    it('does not treat a Go command-line tool as a backend', () => {
      expect(detect({ 'go.mod': 'module engine', 'main.go': '' }).backend).toBeNull();
    });

    it.each([
      ['src/app/api', 'src/app/api/users/route.ts'],
      ['pages/api', 'pages/api/users.ts']
    ])('names the API routes of a Next.js app in %s', (directory, route) => {
      expect(detect({ 'package.json': pkg(['next', 'react']), 'src/lib/api/client.ts': '', [route]: '' })).toMatchObject({
        frontend: ['', 'nextjs', 'unknown'], backend: [directory, 'nextjs', 'typescript']
      });
    });

    it('finds a server folder that shares the root manifest', () => {
      expect(detect({ 'package.json': pkg(['react', 'express']), 'src/App.jsx': '', 'server/index.js': '' })).toMatchObject({
        frontend: ['', 'react', 'unknown'], backend: ['server', 'express', 'javascript']
      });
    });
  });

  describe('workspaces', () => {
    const files = {
      'package.json': pkg([], ['vite', 'vitest', 'typescript']),
      'vite.config.ts': '',
      'packages/core/package.json': pkg(['fastify']),
      'packages/core/src/index.ts': '',
      'packages/shop/package.json': pkg(['vue'], ['webpack']),
      'packages/shop/src/main.ts': '',
      'examples/demo/package.json': pkg(['react', 'express', 'mysql2'])
    };

    it.each([false, true])('uses the manifest of each package (files reversed: %s)', reverse => {
      expect(detect(files, reverse)).toEqual({
        frontend: ['packages/shop', 'vue', 'webpack'],
        backend: ['packages/core', 'fastify', 'typescript'],
        database: null
      });
    });
  });

  describe('database', () => {
    const schema = (provider: string) =>
      `generator client {\n provider = "prisma-client"\n}\ndatasource db {\n // provider = "mysql"\n provider = "${provider}"\n}`;

    it.each<[string, Record<string, string>, unknown]>([
      ['nothing from text', { 'README.md': 'See the jpg', 'a.js': '// postgresql, prisma, redis' }, null],
      ['the Prisma schema', { 'package.json': pkg(['@prisma/client', 'ioredis']), 'prisma/schema.prisma': schema('postgresql'), 'docs/x.md': 'we dropped mongodb' }, ['postgresql', 'prisma']],
      ['a Prisma driver adapter', { 'package.json': pkg(['@prisma/client', '@prisma/adapter-pg']) }, ['postgresql', 'prisma']],
      ['an unsupported Prisma provider', { 'package.json': pkg(['@prisma/client', 'redis']), 'prisma/schema.prisma': schema('sqlserver') }, ['unknown', 'prisma']],
      ['an ORM without a driver', { 'package.json': pkg(['typeorm', 'ioredis']) }, ['unknown', 'typeorm']],
      ['Redis alone', { 'package.json': pkg(['ioredis']) }, ['redis', 'unknown']],
      ['a Go driver', { 'go.mod': 'module x\nrequire github.com/jackc/pgx/v5 v5.0.0' }, ['postgresql', 'unknown']],
      ['a Python driver', { 'requirements.txt': 'SQLAlchemy\npsycopg2-binary' }, ['postgresql', 'sqlalchemy']]
    ])('reads %s', (_name, files, expected) => {
      expect(detect(files).database).toEqual(expected);
      expect(detect(files, true).database).toEqual(expected);
    });

    it('does not name Mongoose as the ORM of another database', () => {
      expect(detect({ 'package.json': pkg(['mongoose', 'pg']) }).database).toEqual(['postgresql', 'unknown']);
    });
  });
});
