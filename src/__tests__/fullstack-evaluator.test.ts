import { FullStackEvaluator } from '../core/fullstack-evaluator';
import { Logger } from '../utils/logger';
import { ProjectFile } from '../types';

const file = (path: string, content: string, language = 'javascript'): ProjectFile => ({ path, content, language });

const PRD = `# Shop
## Backend API
- POST /api/checkout must charge the card
- GET /api/orders must return orders
## Frontend UI
- Page must display the user's cart
## Integration
- The system should be scalable
`;

describe('FullStackEvaluator', () => {
  const evaluator = new FullStackEvaluator(new Logger('error'));

  it('evaluates a React and Express project', async () => {
    const result = await evaluator.evaluateFullStackProject('test-123', [
      file('frontend/package.json', '{"dependencies": {"react": "^18.0.0"}}', 'json'),
      file('frontend/src/App.jsx', 'import React from "react"; export default function App() { return <div>Hello</div>; }'),
      file('backend/package.json', '{"dependencies": {"express": "^4.18.0"}}', 'json'),
      file('backend/server.js', 'const express = require("express"); const app = express(); app.listen(3001);')
    ]);

    expect(result.evaluationId).toBe('test-123');
    expect(result.projectStructure.isFullStack).toBe(true);
    expect(result.projectStructure.frontend?.framework.name).toBe('react');
    expect(result.projectStructure.backend?.framework.name).toBe('express');
    expect(result.syntax).toEqual({ checked: 4, problems: [], unchecked: [] });
    expect(result.recommendations).toContain('No test files were found: add tests');
  });

  it('never reports a requirement as met without evidence', async () => {
    const result = await evaluator.evaluateFullStackProject('broken', [
      file('frontend/package.json', '{"dependencies": {"react": "^18"}}', 'json'),
      file('frontend/src/App.jsx', 'this is (not valid <<< jsx'),
      file('backend/package.json', '{"dependencies": {"express": "^4"}', 'json'),
      file('backend/routes/users.js', 'syntax error here {{{'),
      file('backend/tool.py', 'def broken(:', 'python')
    ], PRD);

    expect(result.requirementSummary).toEqual({ total: 4, verified: 0, failed: 0, notVerified: 4 });
    expect(result.requirements.every(r => r.status === 'not_verified' && r.reason)).toBe(true);
    expect(result.syntax.problems.map(p => p.path).sort()).toEqual([
      'backend/package.json', 'backend/routes/users.js', 'backend/tool.py', 'frontend/src/App.jsx'
    ]);
    expect(result.recommendations).toContain('Fix syntax errors in 4 file(s)');
    expect(result.recommendations).toContain('Reword 1 requirement(s) that have no measurable outcome');
  });

  it('accepts valid files of every checked type and lists the rest as unchecked', async () => {
    const { syntax } = await evaluator.evaluateFullStackProject('valid', [
      file('a.ts', 'enum A { B } export const x = <T,>(y: T): T => y;'),
      file('b.tsx', 'export const B = () => <p>hi</p>;'),
      file('c.js', 'module.exports = () => <p>jsx in js</p>;'),
      file('d.mjs', 'export default await Promise.resolve(1);'),
      file('e.cjs', 'return;'),
      file('tsconfig.json', '{ /* comment */ "compilerOptions": {}, }', 'json'),
      file('f.py', 'print("ok")', 'python'),
      file('g.vue', '<template></template>'),
      file('README.md', '# hi')
    ]);
    expect(syntax).toEqual({ checked: 7, problems: [], unchecked: ['g.vue', 'README.md'] });
  });

  it('detects a frontend-only project in the root directory', async () => {
    const { projectStructure } = await evaluator.evaluateFullStackProject('frontend-only', [
      file('src/App.js', 'function App() { return React.createElement("div", null, "Hello"); }'),
      file('package.json', '{"dependencies": {"react": "^18.0.0"}}', 'json')
    ]);
    expect(projectStructure.isFullStack).toBe(false);
    expect(projectStructure.frontend?.framework.name).toBe('react');
    expect(projectStructure.backend).toBeNull();
  });

  it('detects a backend-only project in the root directory', async () => {
    const { projectStructure } = await evaluator.evaluateFullStackProject('backend-only', [
      file('index.js', 'const express = require("express"); const app = express(); module.exports = app;'),
      file('package.json', '{"dependencies": {"express": "^4.18.0"}}', 'json')
    ]);
    expect(projectStructure.isFullStack).toBe(false);
    expect(projectStructure.backend?.framework.name).toBe('express');
    expect(projectStructure.frontend).toBeNull();
  });

  it('detects the database', async () => {
    const { projectStructure } = await evaluator.evaluateFullStackProject('db-test', [
      file('server.js', "const mongoose = require('mongoose'); mongoose.connect('mongodb://localhost:27017/test');"),
      file('package.json', '{"dependencies": {"express": "^4.18.0", "mongoose": "^6.0.0"}}', 'json')
    ]);
    expect(projectStructure.database).toEqual({ name: 'mongodb', orm: 'mongoose' });
  });

  it('handles alternative directory names', async () => {
    const { projectStructure } = await evaluator.evaluateFullStackProject('alt-dirs', [
      file('client/package.json', '{"dependencies": {"vue": "^3.0.0"}}', 'json'),
      file('client/src/App.vue', '<template><div>Hello Vue</div></template>'),
      file('api/main.go', 'package main\nimport "github.com/gin-gonic/gin"\nfunc main() {}', 'go'),
      file('api/go.mod', 'module api\nrequire github.com/gin-gonic/gin v1.9.0', 'text')
    ]);
    expect(projectStructure.isFullStack).toBe(true);
    expect(projectStructure.frontend).toMatchObject({ directory: 'client', framework: { name: 'vue' } });
    expect(projectStructure.backend).toMatchObject({ directory: 'api', framework: { name: 'gin', language: 'go' } });
  });
});
