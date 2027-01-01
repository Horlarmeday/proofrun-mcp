import { PRDRequirement, ProjectEvaluation, ProjectFile, ProjectStructure, RequirementResult, SyntaxReport } from '../types/project.js';
import { Logger } from '../utils/logger.js';
import { PRDParser } from './prd-parser.js';
import { ProjectAnalyzer } from './project-analyzer.js';
import { summarizeRequirements } from './requirement-verifier.js';
import { checkProjectSyntax } from './syntax-checker.js';

const NOT_VERIFIED_REASON = 'This tool does not run the project. Use run_project, then verify_requirements.';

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
    const prd = prdContent ? this.prdParser.parsePRD(prdContent) : undefined;
    const requirements = (prd?.requirements ?? []).map(requirement => this.assess(requirement));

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
      ignoredSections: prd?.ignoredSections ?? [],
      requirementSummary: summarizeRequirements(requirements),
      recommendations: this.recommend(projectStructure, syntax, requirements)
    };
  }

  private assess(requirement: PRDRequirement): RequirementResult {
    return { ...requirement, status: 'not_verified', reason: NOT_VERIFIED_REASON, evidence: [] };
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
