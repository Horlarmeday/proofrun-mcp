import { MetricsCollector } from '../core/metrics';
import { ExecutionResult } from '../types';

describe('MetricsCollector', () => {
  let metricsCollector: MetricsCollector;

  beforeEach(() => {
    metricsCollector = new MetricsCollector();
  });

  describe('collectMetrics', () => {
    it('should calculate metrics correctly for successful results', () => {
      const submissionId = 'test-submission-1';
      const results: ExecutionResult[] = [
        {
          id: 'result-1',
          submissionId,
          success: true,
          output: 'Test passed',
          executionTime: 100,
          timestamp: new Date()
        },
        {
          id: 'result-2',
          submissionId,
          success: true,
          output: 'Test passed',
          executionTime: 200,
          timestamp: new Date()
        }
      ];

      const metrics = metricsCollector.collectMetrics(submissionId, results);

      expect(metrics.submissionId).toBe(submissionId);
      expect(metrics.totalExecutionTime).toBe(300);
      expect(metrics.averageExecutionTime).toBe(150);
      expect(metrics.successRate).toBe(1.0);
      expect(metrics.testResults).toBe(results);
      expect(metrics).not.toHaveProperty('codeQuality');
    });

    it('should calculate metrics correctly for mixed results', () => {
      const submissionId = 'test-submission-2';
      const results: ExecutionResult[] = [
        {
          id: 'result-1',
          submissionId,
          success: true,
          output: 'Test passed',
          executionTime: 100,
          timestamp: new Date()
        },
        {
          id: 'result-2',
          submissionId,
          success: false,
          output: '',
          error: 'Test failed',
          executionTime: 50,
          timestamp: new Date()
        }
      ];

      const metrics = metricsCollector.collectMetrics(submissionId, results);

      expect(metrics.successRate).toBe(0.5);
      expect(metrics.totalExecutionTime).toBe(150);
      expect(metrics.averageExecutionTime).toBe(75);
    });

    it('should handle empty results array', () => {
      const submissionId = 'test-submission-3';
      const results: ExecutionResult[] = [];

      const metrics = metricsCollector.collectMetrics(submissionId, results);

      expect(metrics.successRate).toBe(0);
      expect(metrics.totalExecutionTime).toBe(0);
      expect(metrics.averageExecutionTime).toBe(0);
    });
  });

  describe('generateReport', () => {
    it('should generate a comprehensive report', () => {
      const submissionId = 'test-submission-1';
      const results: ExecutionResult[] = [
        {
          id: 'result-1',
          submissionId,
          success: true,
          output: 'Test passed successfully',
          executionTime: 150,
          timestamp: new Date()
        }
      ];

      metricsCollector.collectMetrics(submissionId, results);
      const report = metricsCollector.generateReport(submissionId);

      expect(report).toContain('Performance Report for Submission');
      expect(report).toContain('**Total Execution Time**: 150ms');
      expect(report).toContain('**Success Rate**: 100.0%');
      expect(report).toContain('✅ PASS');
    });

    it('should return error message for non-existent submission', () => {
      const report = metricsCollector.generateReport('non-existent');
      expect(report).toContain('No metrics found for submission');
    });
  });

  describe('compareMetrics', () => {
    it('should compare two submissions correctly', () => {
      const submission1 = 'test-1';
      const submission2 = 'test-2';

      const results1: ExecutionResult[] = [{
        id: 'r1',
        submissionId: submission1,
        success: true,
        output: 'Test passed',
        executionTime: 100,
        timestamp: new Date()
      }];

      const results2: ExecutionResult[] = [{
        id: 'r2',
        submissionId: submission2,
        success: true,
        output: 'Test passed',
        executionTime: 200,
        timestamp: new Date()
      }];

      metricsCollector.collectMetrics(submission1, results1);
      metricsCollector.collectMetrics(submission2, results2);

      const comparison = metricsCollector.compareMetrics(submission1, submission2);

      expect(comparison).toContain('Metrics Comparison');
      expect(comparison).toContain('Execution times are similar');
    });

    it('should handle non-existent submissions in comparison', () => {
      const comparison = metricsCollector.compareMetrics('non-existent-1', 'non-existent-2');
      expect(comparison).toContain('Cannot compare: one or both submissions not found');
    });
  });

  describe('clearMetrics', () => {
    it('should clear specific submission metrics', () => {
      const submissionId = 'test-clear';
      const results: ExecutionResult[] = [{
        id: 'result-1',
        submissionId,
        success: true,
        output: 'Test',
        executionTime: 100,
        timestamp: new Date()
      }];

      metricsCollector.collectMetrics(submissionId, results);
      expect(metricsCollector.getMetrics(submissionId)).toBeDefined();

      metricsCollector.clearMetrics(submissionId);
      expect(metricsCollector.getMetrics(submissionId)).toBeUndefined();
    });

    it('should clear all metrics when no submission ID provided', () => {
      const submissionId = 'test-clear-all';
      const results: ExecutionResult[] = [{
        id: 'result-1',
        submissionId,
        success: true,
        output: 'Test',
        executionTime: 100,
        timestamp: new Date()
      }];

      metricsCollector.collectMetrics(submissionId, results);
      expect(metricsCollector.getMetrics(submissionId)).toBeDefined();

      metricsCollector.clearMetrics();
      expect(metricsCollector.getMetrics(submissionId)).toBeUndefined();
    });
  });
});