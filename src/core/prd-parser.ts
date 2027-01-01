import { PRDDocument, PRDRequirement } from '../types/project.js';
import { Logger } from '../utils/logger.js';
import { createHash } from 'crypto';

const mentions = (text: string, words: string[]): boolean =>
  new RegExp(`\\b(?:${words.join('|')})s?\\b`, 'i').test(text);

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

    return this.assignIds(requirements);
  }

  private assignIds(requirements: PRDRequirement[]): PRDRequirement[] {
    const seen = new Map<string, number>();
    return requirements.map(requirement => {
      const text = `${requirement.category}\n${requirement.description.replace(/\s+/g, ' ').toLowerCase()}`;
      const hash = createHash('sha256').update(text).digest('hex').slice(0, 8);
      const occurrence = (seen.get(hash) ?? 0) + 1;
      seen.set(hash, occurrence);
      return { ...requirement, id: occurrence === 1 ? `REQ-${hash}` : `REQ-${hash}-${occurrence}` };
    });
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

    if (mentions(sectionHeader, integrationKeywords)) return 'fullstack';
    if (mentions(sectionHeader, frontendKeywords)) return 'frontend';
    if (mentions(sectionHeader, backendKeywords)) return 'backend';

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

    const listItem = line.match(/^(?:\d+[.)]|[-*])\s*(.+)$/);
    const isStatement = /\b(should|must|will|shall)\b/i.test(line);
    const description = listItem ? listItem[1] : isStatement ? line : '';
    if (!description) return null;

    // Determine requirement type based on content
    const type = this.determineRequirementType(description);
    const priority = this.determinePriority(description);
    const testable = this.isTestable(description, type);
    const acceptance = this.extractAcceptanceCriteria(description);

    return {
      id: '',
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

    if (/\b(GET|POST|PUT|DELETE|PATCH)\b/.test(description) || mentions(desc, ['endpoint', 'api', 'route'])) {
      return 'api-endpoint';
    }
    if (mentions(desc, ['form', 'page']) || /\b(component|button|display|show|render|interface)/.test(desc)) {
      return 'ui-component';
    }
    if (/\b(database|stor(e|es|ed|age|ing)\b|persist|save|quer(y|ies)|schema)/.test(desc)) {
      return 'database';
    }
    if (/\b(performance|speed|fast|faster)\b|\b(load|response) time|\d+\s*(ms|seconds?|minutes?)\b/.test(desc)) {
      return 'performance';
    }
    if (mentions(desc, ['frontend']) && mentions(desc, ['backend'])) {
      return 'integration';
    }
    if (/\b(security|secure|authenticat|authoriz|validat|sanitiz|encrypt)/.test(desc)) {
      return 'security';
    }
    if (/\b(integrat|connect|communicat|between\b)/.test(desc)) {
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

    // ! 'should' or 'must' alone does not make a requirement measurable
    if (type === 'general') {
      return /\b(return|respond|reject|redirect|send|log)|\d/.test(desc);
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