import { PRDDocument, PRDRequirement } from '../types/project.js';
import { Logger } from '../utils/logger.js';
import { v4 as uuidv4 } from 'uuid';

export class PRDParser {
  constructor(private logger: Logger) {}

  parsePRD(prdContent: string): PRDDocument {
    this.logger.info('Parsing PRD document');

    const requirements = this.extractRequirements(prdContent);
    const title = this.extractTitle(prdContent);
    const metadata = this.extractMetadata(prdContent);

    const document: PRDDocument = {
      title,
      requirements,
      metadata
    };

    this.logger.info('PRD parsing complete', {
      title,
      requirementCount: requirements.length,
      testableCount: requirements.filter(r => r.testable).length
    });

    return document;
  }

  private extractTitle(content: string): string {
    // Look for markdown title or first line
    const lines = content.split('\n').map(line => line.trim()).filter(line => line);

    for (const line of lines) {
      if (line.startsWith('# ')) {
        return line.substring(2).trim();
      }
    }

    // Fallback to first non-empty line
    return lines[0] || 'Untitled PRD';
  }

  private extractMetadata(content: string): { version?: string; author?: string; lastUpdated?: Date } {
    const metadata: { version?: string; author?: string; lastUpdated?: Date } = {};

    const versionMatch = content.match(/version:\s*([^\n]+)/i);
    if (versionMatch) metadata.version = versionMatch[1].trim();

    const authorMatch = content.match(/author:\s*([^\n]+)/i);
    if (authorMatch) metadata.author = authorMatch[1].trim();

    return metadata;
  }

  private extractRequirements(content: string): PRDRequirement[] {
    const requirements: PRDRequirement[] = [];
    const lines = content.split('\n');

    // Parse different sections
    const sections = this.identifySections(lines);

    for (const section of sections) {
      const sectionRequirements = this.parseSection(section);
      requirements.push(...sectionRequirements);
    }

    return requirements;
  }

  private identifySections(lines: string[]): Array<{ type: string; content: string; category: 'frontend' | 'backend' | 'fullstack' }> {
    const sections: Array<{ type: string; content: string; category: 'frontend' | 'backend' | 'fullstack' }> = [];
    let currentSection: { type: string; content: string; category: 'frontend' | 'backend' | 'fullstack' } | null = null;

    for (const line of lines) {
      const trimmed = line.trim().toLowerCase();

      // Detect section headers
      if (trimmed.startsWith('#') || trimmed.startsWith('##')) {
        // Save previous section
        if (currentSection && currentSection.content.trim()) {
          sections.push(currentSection);
        }

        // Start new section
        const category = this.categorizeSection(trimmed);
        currentSection = {
          type: trimmed,
          content: '',
          category
        };
      } else if (currentSection) {
        currentSection.content += line + '\n';
      }
    }

    // Add last section
    if (currentSection && currentSection.content.trim()) {
      sections.push(currentSection);
    }

    return sections;
  }

  private categorizeSection(sectionHeader: string): 'frontend' | 'backend' | 'fullstack' {
    const frontendKeywords = ['frontend', 'client', 'ui', 'ux', 'interface', 'component', 'page', 'view', 'react', 'vue', 'angular'];
    const backendKeywords = ['backend', 'server', 'api', 'database', 'service', 'endpoint', 'route', 'controller'];
    const integrationKeywords = ['integration', 'fullstack', 'full-stack', 'end-to-end', 'system', 'architecture'];

    const header = sectionHeader.toLowerCase();

    if (integrationKeywords.some(keyword => header.includes(keyword))) {
      return 'fullstack';
    } else if (frontendKeywords.some(keyword => header.includes(keyword))) {
      return 'frontend';
    } else if (backendKeywords.some(keyword => header.includes(keyword))) {
      return 'backend';
    }

    return 'fullstack'; // Default to fullstack if unclear
  }

  private parseSection(section: { type: string; content: string; category: 'frontend' | 'backend' | 'fullstack' }): PRDRequirement[] {
    const requirements: PRDRequirement[] = [];
    const lines = section.content.split('\n').map(line => line.trim()).filter(line => line);

    for (const line of lines) {
      const requirement = this.parseRequirementLine(line, section.category);
      if (requirement) {
        requirements.push(requirement);
      }
    }

    return requirements;
  }

  private parseRequirementLine(line: string, category: 'frontend' | 'backend' | 'fullstack'): PRDRequirement | null {
    // Skip empty lines and headers
    if (!line || line.startsWith('#')) return null;

    // Look for numbered lists, bullets, or requirement patterns
    const patterns = [
      /^\d+\.\s*(.+)$/, // 1. requirement
      /^[\-\*]\s*(.+)$/, // - requirement or * requirement
      /^(.+)\s+(should|must|will|shall)\s+(.+)$/i, // "System should do X"
      /^(.+)$/  // Fallback: treat any line as potential requirement
    ];

    let description = '';
    let match = null;

    for (const pattern of patterns) {
      match = line.match(pattern);
      if (match) {
        description = match[1] || match[0];
        break;
      }
    }

    if (!description) return null;

    // Determine requirement type based on content
    const type = this.determineRequirementType(description);
    const priority = this.determinePriority(description);
    const testable = this.isTestable(description, type);
    const acceptance = this.extractAcceptanceCriteria(description);

    return {
      id: uuidv4(),
      type,
      category,
      description: description.trim(),
      acceptance,
      priority,
      testable
    };
  }

  private determineRequirementType(description: string): PRDRequirement['type'] {
    const desc = description.toLowerCase();

    // API endpoint patterns
    if (desc.includes('endpoint') || desc.includes('api') ||
        desc.match(/get|post|put|delete|patch/i) ||
        desc.includes('route') || desc.includes('/api/')) {
      return 'api-endpoint';
    }

    // UI component patterns
    if (desc.includes('component') || desc.includes('button') || desc.includes('form') ||
        desc.includes('display') || desc.includes('show') || desc.includes('render') ||
        desc.includes('page') || desc.includes('interface')) {
      return 'ui-component';
    }

    // Database patterns
    if (desc.includes('database') || desc.includes('store') || desc.includes('persist') ||
        desc.includes('save') || desc.includes('query') || desc.includes('schema')) {
      return 'database';
    }

    // Performance patterns
    if (desc.includes('performance') || desc.includes('speed') || desc.includes('fast') ||
        desc.includes('load time') || desc.includes('response time') ||
        desc.match(/\d+\s*(ms|seconds?|minutes?)/)) {
      return 'performance';
    }

    // Security patterns
    if (desc.includes('security') || desc.includes('authentication') || desc.includes('authorization') ||
        desc.includes('validate') || desc.includes('sanitize') || desc.includes('secure')) {
      return 'security';
    }

    // Integration patterns
    if (desc.includes('integrate') || desc.includes('connect') || desc.includes('communicate') ||
        desc.includes('between') || desc.includes('frontend') && desc.includes('backend')) {
      return 'integration';
    }

    return 'general';
  }

  private determinePriority(description: string): 'high' | 'medium' | 'low' {
    const desc = description.toLowerCase();

    if (desc.includes('critical') || desc.includes('must') || desc.includes('essential') ||
        desc.includes('required') || desc.includes('mandatory')) {
      return 'high';
    }

    if (desc.includes('should') || desc.includes('important') || desc.includes('needed')) {
      return 'medium';
    }

    return 'low';
  }

  private isTestable(description: string, type: PRDRequirement['type']): boolean {
    const desc = description.toLowerCase();

    // Always testable types
    if (['api-endpoint', 'performance', 'database'].includes(type)) {
      return true;
    }

    // UI components are testable if they have specific behaviors
    if (type === 'ui-component') {
      return desc.includes('display') || desc.includes('show') || desc.includes('click') ||
             desc.includes('submit') || desc.includes('validate') || desc.includes('render');
    }

    // Integration requirements are usually testable
    if (type === 'integration') {
      return true;
    }

    // Security requirements with specific criteria are testable
    if (type === 'security') {
      return desc.includes('validate') || desc.includes('prevent') || desc.includes('allow') ||
             desc.includes('deny') || desc.includes('authenticate');
    }

    // General requirements need specific verifiable criteria
    if (type === 'general') {
      return desc.includes('return') || desc.includes('display') || desc.includes('should') ||
             desc.includes('must') || desc.includes('will') || desc.includes('respond');
    }

    return false;
  }

  private extractAcceptanceCriteria(description: string): string[] {
    const criteria: string[] = [];
    const desc = description.toLowerCase();

    // Extract specific criteria from description
    if (desc.includes('return')) {
      const returnMatch = description.match(/return[s]?\s+([^.]+)/i);
      if (returnMatch) criteria.push(`Should return ${returnMatch[1].trim()}`);
    }

    if (desc.includes('display')) {
      const displayMatch = description.match(/display[s]?\s+([^.]+)/i);
      if (displayMatch) criteria.push(`Should display ${displayMatch[1].trim()}`);
    }

    if (desc.includes('status')) {
      const statusMatch = description.match(/status\s+(\d+)/i);
      if (statusMatch) criteria.push(`Should return HTTP status ${statusMatch[1]}`);
    }

    if (desc.includes('time') && desc.includes('second')) {
      const timeMatch = description.match(/(\d+)\s*seconds?/i);
      if (timeMatch) criteria.push(`Should complete within ${timeMatch[1]} seconds`);
    }

    // If no specific criteria found, create generic one
    if (criteria.length === 0) {
      criteria.push(`Verify: ${description}`);
    }

    return criteria;
  }

  generateTestableRequirements(document: PRDDocument): PRDRequirement[] {
    return document.requirements.filter(req => req.testable);
  }

  groupRequirementsByCategory(requirements: PRDRequirement[]): Record<string, PRDRequirement[]> {
    return requirements.reduce((groups, req) => {
      if (!groups[req.category]) groups[req.category] = [];
      groups[req.category].push(req);
      return groups;
    }, {} as Record<string, PRDRequirement[]>);
  }

  generateRequirementSummary(document: PRDDocument): {
    total: number;
    testable: number;
    byCategory: Record<string, number>;
    byType: Record<string, number>;
    byPriority: Record<string, number>;
  } {
    const summary = {
      total: document.requirements.length,
      testable: document.requirements.filter(r => r.testable).length,
      byCategory: {} as Record<string, number>,
      byType: {} as Record<string, number>,
      byPriority: {} as Record<string, number>
    };

    document.requirements.forEach(req => {
      // Count by category
      summary.byCategory[req.category] = (summary.byCategory[req.category] || 0) + 1;

      // Count by type
      summary.byType[req.type] = (summary.byType[req.type] || 0) + 1;

      // Count by priority
      summary.byPriority[req.priority] = (summary.byPriority[req.priority] || 0) + 1;
    });

    return summary;
  }
}