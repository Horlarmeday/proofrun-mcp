import { PRDParser } from '../core/prd-parser';
import { Logger } from '../utils/logger';

describe('PRDParser', () => {
  let parser: PRDParser;
  let logger: Logger;

  beforeEach(() => {
    logger = new Logger('error'); // Suppress logs in tests
    parser = new PRDParser(logger);
  });

  describe('parsePRD', () => {
    it('should parse a basic PRD with frontend and backend requirements', () => {
      const prdContent = `
# User Management System

## Frontend Requirements
1. The application should display a list of users in a table
2. Users should be able to add new users via a form
3. The form must validate email addresses
4. Loading states should be shown while fetching data

## Backend Requirements
1. GET /api/users endpoint should return all users
2. POST /api/users endpoint must create a new user
3. The API should return 400 for invalid email formats
4. Response time should be less than 2 seconds

## Integration Requirements
1. Frontend should communicate with backend API
2. Real-time updates after user creation
      `;

      const document = parser.parsePRD(prdContent);

      expect(document.title).toBe('User Management System');
      expect(document.requirements.length).toBeGreaterThan(0);

      // Check frontend requirements
      const frontendReqs = document.requirements.filter(r => r.category === 'frontend');
      expect(frontendReqs.length).toBeGreaterThan(0);
      expect(frontendReqs.some(r => r.description.includes('table'))).toBe(true);
      expect(frontendReqs.some(r => r.type === 'ui-component')).toBe(true);

      // Check backend requirements
      const backendReqs = document.requirements.filter(r => r.category === 'backend');
      expect(backendReqs.length).toBeGreaterThan(0);
      expect(backendReqs.some(r => r.type === 'api-endpoint')).toBe(true);
      expect(backendReqs.some(r => r.type === 'performance')).toBe(true);

      // Check integration requirements
      const integrationReqs = document.requirements.filter(r => r.category === 'fullstack');
      expect(integrationReqs.length).toBeGreaterThan(0);
    });

    it('should correctly identify different requirement types', () => {
      const prdContent = `
# Test PRD

## Requirements
1. GET /api/users endpoint should return users
2. The login form should validate passwords
3. Data should be stored in PostgreSQL database
4. Response time must be under 500ms
5. Users must authenticate before accessing data
6. Frontend and backend should communicate securely
      `;

      const document = parser.parsePRD(prdContent);
      const requirements = document.requirements;

      // Check API endpoint detection
      expect(requirements.some(r => r.type === 'api-endpoint' && r.description.includes('GET'))).toBe(true);

      // Check UI component detection
      expect(requirements.some(r => r.type === 'ui-component' && r.description.includes('form'))).toBe(true);

      // Check database detection
      expect(requirements.some(r => r.type === 'database' && r.description.includes('PostgreSQL'))).toBe(true);

      // Check performance detection
      expect(requirements.some(r => r.type === 'performance' && r.description.includes('500ms'))).toBe(true);

      // Check security detection
      expect(requirements.some(r => r.type === 'security' && r.description.includes('authenticate'))).toBe(true);

      // Check integration detection
      expect(requirements.some(r => r.type === 'integration' && r.description.includes('communicate'))).toBe(true);
    });

    it('should determine requirement priority correctly', () => {
      const prdContent = `
# Priority Test

## Requirements
1. The system must authenticate users (critical)
2. Users should see loading indicators
3. It would be nice to have dark mode
4. The API is required to return JSON
5. Performance is essential for user experience
      `;

      const document = parser.parsePRD(prdContent);
      const requirements = document.requirements;

      // High priority requirements
      const highPriority = requirements.filter(r => r.priority === 'high');
      expect(highPriority.length).toBeGreaterThan(0);
      expect(highPriority.some(r => r.description.includes('must') || r.description.includes('required'))).toBe(true);

      // Medium priority requirements
      const mediumPriority = requirements.filter(r => r.priority === 'medium');
      expect(mediumPriority.length).toBeGreaterThan(0);
      expect(mediumPriority.some(r => r.description.includes('should'))).toBe(true);

      // Low priority requirements
      const lowPriority = requirements.filter(r => r.priority === 'low');
      expect(lowPriority.length).toBeGreaterThan(0);
    });

    it('should identify testable vs non-testable requirements', () => {
      const prdContent = `
# Testability Test

## Requirements
1. GET /api/users should return user data
2. The interface should be user-friendly
3. The form should validate email format
4. The design should look modern
5. Response time should be less than 1 second
6. The system should be scalable
      `;

      const document = parser.parsePRD(prdContent);
      const testableReqs = parser.generateTestableRequirements(document);

      // API endpoints are testable
      expect(testableReqs.some(r => r.description.includes('GET /api/users'))).toBe(true);

      // Specific UI behaviors are testable
      expect(testableReqs.some(r => r.description.includes('validate email'))).toBe(true);

      // Performance requirements are testable
      expect(testableReqs.some(r => r.description.includes('1 second'))).toBe(true);

      // Vague requirements should be marked as non-testable
      const nonTestableReqs = document.requirements.filter(r => !r.testable);
      expect(nonTestableReqs.some(r => r.description.includes('user-friendly'))).toBe(true);
      expect(nonTestableReqs.some(r => r.description.includes('modern'))).toBe(true);
    });

    it('should extract acceptance criteria from requirements', () => {
      const prdContent = `
# Acceptance Criteria Test

## Requirements
1. API should return status 200 for valid requests
2. Form should display error messages for invalid data
3. Loading should complete within 3 seconds
      `;

      const document = parser.parsePRD(prdContent);

      // Check that acceptance criteria are extracted
      const statusReq = document.requirements.find(r => r.description.includes('status 200'));
      expect(statusReq?.acceptance.some(a => a.includes('200'))).toBe(true);

      const timeReq = document.requirements.find(r => r.description.includes('3 seconds'));
      expect(timeReq?.acceptance.some(a => a.includes('3 seconds'))).toBe(true);
    });

    it('keeps whole sentences and ignores prose', () => {
      const { requirements } = parser.parsePRD(
        '# Shop\n## Requirements\nThis section was written by the platform team.\nThe cart must keep its items.'
      );
      expect(requirements.map(r => r.description)).toEqual(['The cart must keep its items.']);
    });

    it('gives each requirement an ID that changes only with its own text', () => {
      const ids = (...lines: string[]) =>
        parser.parsePRD(['# P', '## Backend', ...lines].join('\n')).requirements.map(r => r.id);
      const [first, second] = ids('- Must log in', '- Must log out');
      expect(first).toMatch(/^REQ-[0-9a-f]{8}$/);
      expect(ids('- New rule must apply', '- Must  log out', '- Must log in').slice(1)).toEqual([second, first]);
      expect(ids('- Must log in with SSO')).not.toContain(first);
      expect(ids('- Must log in', '- Must log in')).toEqual([first, `${first}-2`]);
    });

    it('reads a wrapped user story as one requirement', () => {
      const { requirements } = parser.parsePRD([
        '# PRD', '## User Stories', '### Billing',
        '1. As a user, I want a **monthly', '   invoice**, so that I can', '   claim expenses.',
        '2. As a user, I want receipts.', '', '- Nested bullets count too'
      ].join('\n'));
      expect(requirements.map(r => r.description)).toEqual([
        'As a user, I want a **monthly invoice**, so that I can claim expenses.',
        'As a user, I want receipts.',
        'Nested bullets count too'
      ]);
    });

    it('reads only requirement sections when there are any, and lists the rest', () => {
      const { requirements, ignoredSections } = parser.parsePRD([
        '# Requirements for Shop', '## Problem', 'Orders must not get lost.', '## User Stories', '- I want a cart',
        '## Architecture', '- Postgres', '## Out of Scope', '### Payment features', '- Refunds'
      ].join('\n'));
      expect(requirements.map(r => r.description)).toEqual(['I want a cart']);
      expect(ignoredSections).toEqual(['Problem', 'Architecture', 'Payment features']);
    });

    it('does not read bold text, tables, quotes or code as requirements', () => {
      const { requirements } = parser.parsePRD([
        '# Shop', '## Backend', '**Note** nothing here', '', '| must | table |', '', '> Quotes must not count', '',
        '```', '- must not count', '```', 'Intro text. Orders must be saved', 'forever. That is all.'
      ].join('\n'));
      expect(requirements.map(r => r.description)).toEqual(['Orders must be saved forever.']);
    });

    it('matches whole words when classifying', () => {
      const { requirements } = parser.parsePRD(
        '# P\n## Backend Requirements\n- Widgets must perform well on the platform\n- Users should see updates together'
      );
      expect(requirements.map(r => [r.category, r.type])).toEqual([['backend', 'general'], ['backend', 'general']]);
    });

    it('should handle malformed PRD gracefully', () => {
      const prdContent = `
This is not a properly formatted PRD.
It has no clear structure or requirements.
Just random text.
      `;

      const document = parser.parsePRD(prdContent);

      expect(document.title).toBeDefined();
      expect(document.requirements).toBeDefined();
      expect(Array.isArray(document.requirements)).toBe(true);
    });

    it('should generate requirement summary correctly', () => {
      const prdContent = `
# Summary Test PRD

## Frontend Requirements
1. Display user list
2. Add user form

## Backend Requirements
1. GET /api/users endpoint
2. POST /api/users endpoint
3. Validate input data
      `;

      const document = parser.parsePRD(prdContent);
      const summary = parser.generateRequirementSummary(document);

      expect(summary.total).toBe(document.requirements.length);
      expect(summary.testable).toBeLessThanOrEqual(summary.total);
      expect(summary.byCategory.frontend).toBeGreaterThan(0);
      expect(summary.byCategory.backend).toBeGreaterThan(0);
      expect(Object.keys(summary.byType).length).toBeGreaterThan(0);
      expect(Object.keys(summary.byPriority).length).toBeGreaterThan(0);
    });
  });
});