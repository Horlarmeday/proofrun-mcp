import { ExecutionResult, PerformanceMetrics } from '../types/index.js';

export class MetricsCollector {
  private metrics = new Map<string, PerformanceMetrics>();

  collectMetrics(submissionId: string, results: ExecutionResult[]): PerformanceMetrics {
    const totalExecutionTime = results.reduce((sum, result) => sum + result.executionTime, 0);
    const averageExecutionTime = results.length > 0 ? totalExecutionTime / results.length : 0;
    const successfulResults = results.filter(result => result.success);
    const successRate = results.length > 0 ? successfulResults.length / results.length : 0;

    const metrics: PerformanceMetrics = {
      submissionId,
      totalExecutionTime,
      averageExecutionTime,
      successRate,
      testResults: results
    };

    this.metrics.set(submissionId, metrics);
    return metrics;
  }

  getMetrics(submissionId: string): PerformanceMetrics | undefined {
    return this.metrics.get(submissionId);
  }

  getAllMetrics(): Record<string, PerformanceMetrics> {
    const allMetrics: Record<string, PerformanceMetrics> = {};
    for (const [submissionId, metrics] of this.metrics.entries()) {
      allMetrics[submissionId] = metrics;
    }
    return allMetrics;
  }

  generateReport(submissionId: string): string {
    const metrics = this.metrics.get(submissionId);
    if (!metrics) {
      return `No metrics found for submission: ${submissionId}`;
    }

    const report = `
# Performance Report for Submission: ${submissionId}

## Execution Metrics
- **Total Execution Time**: ${metrics.totalExecutionTime}ms
- **Average Execution Time**: ${metrics.averageExecutionTime.toFixed(2)}ms
- **Success Rate**: ${(metrics.successRate * 100).toFixed(1)}%

## Test Results Summary
- **Total Tests**: ${metrics.testResults.length}
- **Passed**: ${metrics.testResults.filter(r => r.success).length}
- **Failed**: ${metrics.testResults.filter(r => !r.success).length}

## Detailed Test Results
${metrics.testResults.map(result => `
### Test ${result.id}
- **Status**: ${result.success ? '✅ PASS' : '❌ FAIL'}
- **Execution Time**: ${result.executionTime}ms
- **Exit Code**: ${result.exitCode ?? 'N/A'}
${result.error ? `- **Error**: ${result.error}` : ''}
${result.output ? `- **Output**: ${result.output.substring(0, 200)}${result.output.length > 200 ? '...' : ''}` : ''}
`).join('\n')}

## Recommendations
${this.generateRecommendations(metrics)}
    `;

    return report.trim();
  }

  private generateRecommendations(metrics: PerformanceMetrics): string {
    const recommendations: string[] = [];

    // Performance recommendations
    if (metrics.averageExecutionTime > 1000) {
      recommendations.push('- Consider optimizing algorithms for better performance (average execution time > 1s)');
    }

    // Success rate recommendations
    if (metrics.successRate < 0.8) {
      recommendations.push('- Fix failing tests to improve success rate (currently below 80%)');
    } else if (metrics.successRate === 1.0) {
      recommendations.push('- Great job! All tests are passing');
    }

    // Error analysis
    const failedTests = metrics.testResults.filter(r => !r.success);
    if (failedTests.length > 0) {
      const commonErrors = this.analyzeCommonErrors(failedTests);
      if (commonErrors.length > 0) {
        recommendations.push(`- Common issues found: ${commonErrors.join(', ')}`);
      }
    }

    return recommendations.length > 0
      ? recommendations.join('\n')
      : '- No recommendations from the recorded results.';
  }

  private analyzeCommonErrors(failedResults: ExecutionResult[]): string[] {
    const commonErrors: string[] = [];
    const errors = failedResults
      .map(r => r.error)
      .filter((error): error is string => error !== undefined);

    // Look for common error patterns
    if (errors.some(err => err.toLowerCase().includes('syntax'))) {
      commonErrors.push('syntax errors');
    }

    if (errors.some(err => err.toLowerCase().includes('timed out'))) {
      commonErrors.push('execution timeouts');
    }

    if (errors.some(err => err.toLowerCase().includes('memory'))) {
      commonErrors.push('memory issues');
    }

    if (errors.some(err => err.toLowerCase().includes('undefined'))) {
      commonErrors.push('undefined references');
    }

    return commonErrors;
  }

  compareMetrics(submissionId1: string, submissionId2: string): string {
    const metrics1 = this.metrics.get(submissionId1);
    const metrics2 = this.metrics.get(submissionId2);

    if (!metrics1 || !metrics2) {
      return 'Cannot compare: one or both submissions not found';
    }

    const comparison = `
# Metrics Comparison

## Submission 1: ${submissionId1}
- Success Rate: ${(metrics1.successRate * 100).toFixed(1)}%
- Average Execution Time: ${metrics1.averageExecutionTime.toFixed(2)}ms

## Submission 2: ${submissionId2}
- Success Rate: ${(metrics2.successRate * 100).toFixed(1)}%
- Average Execution Time: ${metrics2.averageExecutionTime.toFixed(2)}ms

## Analysis
${this.generateComparisonAnalysis(metrics1, metrics2)}
    `;

    return comparison.trim();
  }

  private generateComparisonAnalysis(metrics1: PerformanceMetrics, metrics2: PerformanceMetrics): string {
    const analysis: string[] = [];

    // Success rate comparison
    const successRateDiff = metrics2.successRate - metrics1.successRate;
    if (Math.abs(successRateDiff) > 0.1) {
      const better = successRateDiff > 0 ? 'Submission 2' : 'Submission 1';
      analysis.push(`- ${better} has a significantly better success rate (+${Math.abs(successRateDiff * 100).toFixed(1)}%)`);
    } else {
      analysis.push('- Success rates are similar');
    }

    // Performance comparison
    const timeDiff = metrics2.averageExecutionTime - metrics1.averageExecutionTime;
    if (Math.abs(timeDiff) > 100) { // 100ms difference
      const faster = timeDiff < 0 ? 'Submission 2' : 'Submission 1';
      analysis.push(`- ${faster} is faster by ${Math.abs(timeDiff).toFixed(2)}ms on average`);
    } else {
      analysis.push('- Execution times are similar');
    }

    return analysis.join('\n');
  }

  clearMetrics(submissionId?: string): void {
    if (submissionId) {
      this.metrics.delete(submissionId);
    } else {
      this.metrics.clear();
    }
  }
}