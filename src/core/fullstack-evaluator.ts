import { PRDRequirement, ProjectEvaluation, ProjectFile, ProjectStructure, RequirementResult, SyntaxReport } from '../types/project.js';
import { Logger } from '../utils/logger.js';
import { PRDParser } from './prd-parser.js';
import { ProjectAnalyzer } from './project-analyzer.js';
import { checkProjectSyntax } from './syntax-checker.js';

const NOT_VERIFIED_REASON = 'This version checks syntax and structure only. It does not run the project, so it has no evidence for this requirement.';

export class FullStackEvaluator {
  private projectAnalyzer: ProjectAnalyzer;
  private prdParser: PRDParser;

  constructor(private logger: Logger) {
    this.projectAnalyzer = new ProjectAnalyzer(logger);
    this.prdParser = new PRDParser(logger);
  }

  analyzeStructure(files: ProjectFile[]): ProjectStructure {
    return this.projectAnalyzer.analyzeProjectStructure(files);
  }

  async evaluateFullStackProject(
    evaluationId: string,
    files: ProjectFile[],
    prdContent?: string
  ): Promise<ProjectEvaluation> {
    const projectStructure = this.analyzeStructure(files);
    const syntax = await checkProjectSyntax(files);
    const requirements = prdContent
      ? this.prdParser.parsePRD(prdContent).requirements.map(requirement => this.assess(requirement))
      : [];
    const count = (status: RequirementResult['status']) => requirements.filter(r => r.status === status).length;

    this.logger.info('Project evaluation complete', {
      evaluationId,
      syntaxProblems: syntax.problems.length,
      requirements: requirements.length
    });

    return {
      evaluationId,
      projectStructure,
      syntax,
      requirements,
      requirementSummary: {
        total: requirements.length,
        verified: count('verified'),
        failed: count('failed'),
        notVerified: count('not_verified')
      },
      recommendations: this.recommend(projectStructure, syntax, requirements)
    };
  }

  private assess(requirement: PRDRequirement): RequirementResult {
    return { ...requirement, status: 'not_verified', reason: NOT_VERIFIED_REASON };
  }

  private recommend(structure: ProjectStructure, syntax: SyntaxReport, requirements: RequirementResult[]): string[] {
    const recommendations: string[] = [];
    if (syntax.problems.length > 0) {
      recommendations.push(`Fix syntax errors in ${syntax.problems.length} file(s)`);
    }
    if (structure.tests.length === 0) {
      recommendations.push('No test files were found: add tests');
    }
    const vague = requirements.filter(requirement => !requirement.testable).length;
    if (vague > 0) {
      recommendations.push(`Reword ${vague} requirement(s) that have no measurable outcome`);
    }
    return recommendations;
  }
}
