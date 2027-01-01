import { ProjectFile, ProjectStructure, FrontendFramework, BackendFramework, DatabaseType } from '../types/project.js';
import { Logger } from '../utils/logger.js';

export class ProjectAnalyzer {
  constructor(private logger: Logger) {}

  analyzeProjectStructure(files: ProjectFile[]): ProjectStructure {
    this.logger.info('Starting project structure analysis', { fileCount: files.length });

    const structure: ProjectStructure = {
      frontend: null,
      backend: null,
      database: null,
      config: [],
      tests: [],
      docs: [],
      isFullStack: false,
      rootPackageJson: undefined
    };

    // Detect potential frontend and backend directories
    const directories = this.extractDirectories(files);
    const frontendDir = this.detectFrontendDirectory(directories, files);
    const backendDir = this.detectBackendDirectory(directories, files);

    // Analyze frontend
    if (frontendDir !== null) {
      structure.frontend = this.analyzeFrontend(frontendDir, this.filesIn(frontendDir, files, backendDir));
    }

    // Analyze backend
    if (backendDir !== null) {
      structure.backend = this.analyzeBackend(backendDir, this.filesIn(backendDir, files, frontendDir));
    }

    // Analyze database
    structure.database = this.analyzeDatabase(files);

    // Categorize remaining files
    structure.config = this.extractConfigFiles(files);
    structure.tests = this.extractTestFiles(files);
    structure.docs = this.extractDocumentationFiles(files);

    // Check for root package.json
    const rootPackageJson = files.find(f => f.path === 'package.json' || f.path === './package.json');
    if (rootPackageJson) {
      try {
        structure.rootPackageJson = JSON.parse(rootPackageJson.content);
      } catch (error) {
        this.logger.warn('Failed to parse root package.json', error);
      }
    }

    structure.isFullStack = !!(structure.frontend && structure.backend);

    this.logger.info('Project structure analysis complete', {
      isFullStack: structure.isFullStack,
      frontendDir: structure.frontend?.directory,
      backendDir: structure.backend?.directory,
      hasDatabase: !!structure.database
    });

    return structure;
  }

  private filesIn(directory: string, files: ProjectFile[], otherDirectory: string | null): ProjectFile[] {
    if (directory !== '') return files.filter(f => f.path.startsWith(directory + '/'));
    return otherDirectory ? files.filter(f => !f.path.startsWith(otherDirectory + '/')) : files;
  }

  private extractDirectories(files: ProjectFile[]): string[] {
    const directories = new Set<string>();

    files.forEach(file => {
      const pathParts = file.path.split('/');
      for (let i = 0; i < pathParts.length - 1; i++) {
        const dirPath = pathParts.slice(0, i + 1).join('/');
        directories.add(dirPath);
      }
    });

    return Array.from(directories);
  }

  private detectFrontendDirectory(directories: string[], files: ProjectFile[]): string | null {
    // Check if root directory is a frontend project first
    if (this.isFrontendDirectory('', files)) {
      return '';
    }

    // Common frontend directory names (order matters - more specific first)
    const frontendPatterns = [
      'frontend', 'client', 'web', 'app', 'ui', 'www', 'public-ui',
      'react-app', 'vue-app', 'angular-app', 'next-app', 'nuxt-app'
    ];

    // Look for exact matches first
    for (const pattern of frontendPatterns) {
      if (directories.includes(pattern)) {
        if (this.isFrontendDirectory(pattern, files)) {
          return pattern;
        }
      }
    }

    // Look for subdirectories that might be frontend
    for (const dir of directories) {
      const dirName = dir.split('/').pop()?.toLowerCase() || '';
      if (frontendPatterns.some(pattern => dirName.includes(pattern))) {
        if (this.isFrontendDirectory(dir, files)) {
          return dir;
        }
      }
    }

    return null;
  }

  private detectBackendDirectory(directories: string[], files: ProjectFile[]): string | null {
    // Common backend directory names
    const backendPatterns = [
      'backend', 'server', 'api', 'service', 'services', 'app-server',
      'express-server', 'node-server', 'django-app', 'flask-app'
    ];

    // Look for exact matches first
    for (const pattern of backendPatterns) {
      if (directories.includes(pattern)) {
        if (this.isBackendDirectory(pattern, files)) {
          return pattern;
        }
      }
    }

    // Look for subdirectories that might be backend
    for (const dir of directories) {
      const dirName = dir.split('/').pop()?.toLowerCase() || '';
      if (backendPatterns.some(pattern => dirName.includes(pattern))) {
        if (this.isBackendDirectory(dir, files)) {
          return dir;
        }
      }
    }

    // Check if root directory is a backend project (only if no frontend detected)
    if (this.isBackendDirectory('', files) && !this.isFrontendDirectory('', files)) {
      return '';
    }

    return null;
  }

  private isFrontendDirectory(directory: string, files: ProjectFile[]): boolean {
    const dirFiles = files.filter(f =>
      directory === '' ? !f.path.includes('/') || f.path.startsWith('./')
                      : f.path.startsWith(directory + '/')
    );

    // Check for frontend indicators
    const indicators = {
      packageJson: false,
      htmlFiles: false,
      componentFiles: false,
      frontendDeps: false,
      buildConfig: false
    };

    for (const file of dirFiles) {
      const fileName = file.path.split('/').pop()?.toLowerCase() || '';
      const content = file.content.toLowerCase();

      // Package.json with frontend dependencies
      if (fileName === 'package.json') {
        indicators.packageJson = true;
        const frontendKeywords = ['react', 'vue', 'angular', 'svelte', 'next', 'nuxt', 'vite', 'webpack'];
        if (frontendKeywords.some(keyword => content.includes(keyword))) {
          indicators.frontendDeps = true;
        }
      }

      // HTML files
      if (fileName.endsWith('.html') || fileName === 'index.html') {
        indicators.htmlFiles = true;
      }

      // Component files
      if (fileName.endsWith('.jsx') || fileName.endsWith('.tsx') || fileName.endsWith('.vue') ||
          fileName.endsWith('.svelte') || content.includes('component') || content.includes('import react')) {
        indicators.componentFiles = true;
      }

      // Build configuration files
      if (['vite.config.js', 'webpack.config.js', 'next.config.js', 'nuxt.config.js'].includes(fileName)) {
        indicators.buildConfig = true;
      }
    }

    // Must have at least 2 indicators to be considered frontend
    const indicatorCount = Object.values(indicators).filter(Boolean).length;
    return indicatorCount >= 2;
  }

  private isBackendDirectory(directory: string, files: ProjectFile[]): boolean {
    const dirFiles = files.filter(f =>
      directory === '' ? !f.path.includes('/') || f.path.startsWith('./')
                      : f.path.startsWith(directory + '/')
    );

    // Check for backend indicators
    const indicators = {
      serverFile: false,
      apiFiles: false,
      backendDeps: false,
      dbConnection: false,
      routeFiles: false
    };

    for (const file of dirFiles) {
      const fileName = file.path.split('/').pop()?.toLowerCase() || '';
      const content = file.content.toLowerCase();

      // Server files
      if (['server.js', 'server.ts', 'app.js', 'app.ts', 'main.py', 'wsgi.py', 'main.go'].includes(fileName) ||
          /(?:require\(|from )['"](?:express|fastify|koa|@nestjs\/core)['"]/.test(content)) {
        indicators.serverFile = true;
      }

      // API-related files
      if (file.path.includes('/api/') || file.path.includes('/routes/') ||
          file.path.includes('/controllers/') || file.path.includes('/handlers/')) {
        indicators.apiFiles = true;
      }

      // Route files
      if (fileName.includes('route') || fileName.includes('controller') || fileName.includes('handler')) {
        indicators.routeFiles = true;
      }

      // Package.json with backend dependencies
      if (fileName === 'package.json') {
        const backendKeywords = ['express', 'fastify', 'koa', 'nestjs', 'cors', 'helmet'];
        if (backendKeywords.some(keyword => content.includes(keyword))) {
          indicators.backendDeps = true;
        }
      }

      // Database connections
      if (content.includes('mongoose') || content.includes('prisma') || content.includes('sequelize') ||
          content.includes('database') || content.includes('connection') || content.includes('mongodb') ||
          content.includes('postgresql') || content.includes('mysql')) {
        indicators.dbConnection = true;
      }

      // Python backend indicators
      if (fileName === 'requirements.txt' || fileName === 'pyproject.toml') {
        const pythonBackendKeywords = ['django', 'flask', 'fastapi', 'uvicorn', 'gunicorn'];
        if (pythonBackendKeywords.some(keyword => content.includes(keyword))) {
          indicators.backendDeps = true;
        }
      }

      // Go backend indicators
      if (fileName === 'go.mod') {
        const goBackendKeywords = ['gin', 'echo', 'fiber', 'mux', 'chi'];
        if (goBackendKeywords.some(keyword => content.includes(keyword))) {
          indicators.backendDeps = true;
        }
      }
    }

    // Must have at least 2 indicators to be considered backend
    const indicatorCount = Object.values(indicators).filter(Boolean).length;
    return indicatorCount >= 2;
  }

  private analyzeFrontend(directory: string, frontendFiles: ProjectFile[]) {
    const framework = this.detectFrontendFramework(frontendFiles);
    let packageJson;

    const packageFile = frontendFiles.find(f => f.path.endsWith('package.json'));
    if (packageFile) {
      try {
        packageJson = JSON.parse(packageFile.content);
      } catch (error) {
        this.logger.warn('Failed to parse frontend package.json', error);
      }
    }

    return {
      directory,
      files: frontendFiles,
      framework,
      packageJson
    };
  }

  private analyzeBackend(directory: string, backendFiles: ProjectFile[]) {
    const framework = this.detectBackendFramework(backendFiles);
    let packageJson;

    const packageFile = backendFiles.find(f => f.path.endsWith('package.json'));
    if (packageFile) {
      try {
        packageJson = JSON.parse(packageFile.content);
      } catch (error) {
        this.logger.warn('Failed to parse backend package.json', error);
      }
    }

    return {
      directory,
      files: backendFiles,
      framework,
      packageJson
    };
  }

  private detectFrontendFramework(files: ProjectFile[]): FrontendFramework {
    const framework: FrontendFramework = {
      name: 'unknown',
      buildTool: 'unknown',
      testFramework: 'unknown'
    };

    const packageJson = files.find(f => f.path.endsWith('package.json'));
    let dependencies = '';

    if (packageJson) {
      try {
        const pkg = JSON.parse(packageJson.content);
        dependencies = JSON.stringify({ ...pkg.dependencies, ...pkg.devDependencies });
      } catch (error) {
        this.logger.warn('Failed to parse package.json for framework detection', error);
      }
    }

    // Detect framework
    if (dependencies.includes('"next"') || files.some(f => f.path.includes('next.config'))) {
      framework.name = 'nextjs';
    } else if (dependencies.includes('"nuxt"') || files.some(f => f.path.includes('nuxt.config'))) {
      framework.name = 'nuxt';
    } else if (dependencies.includes('react') || files.some(f => f.content.includes('import React'))) {
      framework.name = 'react';
    } else if (dependencies.includes('vue') || files.some(f => f.path.endsWith('.vue'))) {
      framework.name = 'vue';
    } else if (dependencies.includes('@angular') || files.some(f => f.content.includes('import { Component }'))) {
      framework.name = 'angular';
    } else if (dependencies.includes('svelte') || files.some(f => f.path.endsWith('.svelte'))) {
      framework.name = 'svelte';
    } else if (files.some(f => f.path.endsWith('.html') && f.content.includes('<script>'))) {
      framework.name = 'vanilla';
    }

    // Detect build tool
    if (dependencies.includes('vite') || files.some(f => f.path.includes('vite.config'))) {
      framework.buildTool = 'vite';
    } else if (dependencies.includes('webpack') || files.some(f => f.path.includes('webpack.config'))) {
      framework.buildTool = 'webpack';
    } else if (dependencies.includes('parcel')) {
      framework.buildTool = 'parcel';
    } else if (dependencies.includes('rollup')) {
      framework.buildTool = 'rollup';
    }

    // Detect test framework
    if (dependencies.includes('vitest')) {
      framework.testFramework = 'vitest';
    } else if (dependencies.includes('jest')) {
      framework.testFramework = 'jest';
    } else if (dependencies.includes('cypress')) {
      framework.testFramework = 'cypress';
    } else if (dependencies.includes('playwright')) {
      framework.testFramework = 'playwright';
    }

    return framework;
  }

  private detectBackendFramework(files: ProjectFile[]): BackendFramework {
    const framework: BackendFramework = {
      name: 'unknown',
      language: 'unknown',
      testFramework: 'unknown'
    };

    // Detect language first
    const hasJs = files.some(f => f.path.endsWith('.js'));
    const hasTs = files.some(f => f.path.endsWith('.ts'));
    const hasPy = files.some(f => f.path.endsWith('.py'));
    const hasJava = files.some(f => f.path.endsWith('.java'));
    const hasGo = files.some(f => f.path.endsWith('.go'));
    const hasRust = files.some(f => f.path.endsWith('.rs'));

    if (hasTs) framework.language = 'typescript';
    else if (hasJs) framework.language = 'javascript';
    else if (hasPy) framework.language = 'python';
    else if (hasJava) framework.language = 'java';
    else if (hasGo) framework.language = 'go';
    else if (hasRust) framework.language = 'rust';

    // Detect framework based on language
    if (framework.language === 'javascript' || framework.language === 'typescript') {
      const packageJson = files.find(f => f.path.endsWith('package.json'));
      if (packageJson) {
        try {
          const pkg = JSON.parse(packageJson.content);
          const deps = JSON.stringify({ ...pkg.dependencies, ...pkg.devDependencies });

          if (deps.includes('@nestjs')) framework.name = 'nestjs';
          else if (deps.includes('fastify')) framework.name = 'fastify';
          else if (deps.includes('koa')) framework.name = 'koa';
          else if (deps.includes('express')) framework.name = 'express';
        } catch (error) {
          this.logger.warn('Failed to parse package.json for backend framework detection', error);
        }
      }
    } else if (framework.language === 'python') {
      const hasRequirements = files.some(f => f.path.includes('requirements.txt') || f.path.includes('pyproject.toml'));
      if (hasRequirements) {
        const reqFile = files.find(f => f.path.includes('requirements.txt') || f.path.includes('pyproject.toml'));
        if (reqFile) {
          if (reqFile.content.includes('django')) framework.name = 'django';
          else if (reqFile.content.includes('flask')) framework.name = 'flask';
          else if (reqFile.content.includes('fastapi')) framework.name = 'fastapi';
        }
      }
    } else if (framework.language === 'go') {
      const goMod = files.find(f => f.path.includes('go.mod'));
      if (goMod) {
        if (goMod.content.includes('gin')) framework.name = 'gin';
        else if (goMod.content.includes('echo')) framework.name = 'echo';
        else if (goMod.content.includes('fiber')) framework.name = 'fiber';
      }
    } else if (framework.language === 'java') {
      const hasMaven = files.some(f => f.path.includes('pom.xml'));
      const hasGradle = files.some(f => f.path.includes('build.gradle'));
      if (hasMaven || hasGradle) {
        framework.name = 'spring'; // Assume Spring for Java projects
      }
    }

    return framework;
  }

  private analyzeDatabase(files: ProjectFile[]): DatabaseType | null {
    const dbType: DatabaseType = {
      name: 'unknown',
      orm: 'unknown'
    };

    let hasDbIndicators = false;

    for (const file of files) {
      const content = file.content.toLowerCase();

      // Detect database type
      if (content.includes('mongodb') || content.includes('mongoose')) {
        dbType.name = 'mongodb';
        dbType.orm = 'mongoose';
        hasDbIndicators = true;
      } else if (content.includes('postgresql') || content.includes('pg')) {
        dbType.name = 'postgresql';
        hasDbIndicators = true;
      } else if (content.includes('mysql')) {
        dbType.name = 'mysql';
        hasDbIndicators = true;
      } else if (content.includes('sqlite')) {
        dbType.name = 'sqlite';
        hasDbIndicators = true;
      } else if (content.includes('redis')) {
        dbType.name = 'redis';
        hasDbIndicators = true;
      }

      // Detect ORM
      if (content.includes('prisma')) {
        dbType.orm = 'prisma';
        hasDbIndicators = true;
      } else if (content.includes('typeorm')) {
        dbType.orm = 'typeorm';
        hasDbIndicators = true;
      } else if (content.includes('sequelize')) {
        dbType.orm = 'sequelize';
        hasDbIndicators = true;
      } else if (content.includes('sqlalchemy')) {
        dbType.orm = 'sqlalchemy';
        hasDbIndicators = true;
      }
    }

    return hasDbIndicators ? dbType : null;
  }

  private extractConfigFiles(files: ProjectFile[]): ProjectFile[] {
    return files.filter(f => {
      const fileName = f.path.split('/').pop()?.toLowerCase() || '';
      return fileName.includes('config') ||
             fileName.includes('.env') ||
             fileName.includes('docker') ||
             ['package.json', 'tsconfig.json', 'babel.config.js', 'webpack.config.js',
              'vite.config.js', 'next.config.js', 'nuxt.config.js'].includes(fileName);
    });
  }

  private extractTestFiles(files: ProjectFile[]): ProjectFile[] {
    return files.filter(f => {
      return f.path.includes('test') ||
             f.path.includes('spec') ||
             f.path.endsWith('.test.js') ||
             f.path.endsWith('.test.ts') ||
             f.path.endsWith('.spec.js') ||
             f.path.endsWith('.spec.ts');
    });
  }

  private extractDocumentationFiles(files: ProjectFile[]): ProjectFile[] {
    return files.filter(f => {
      const fileName = f.path.split('/').pop()?.toLowerCase() || '';
      return fileName.endsWith('.md') ||
             fileName.endsWith('.rst') ||
             fileName.includes('readme') ||
             fileName.includes('doc') ||
             f.path.includes('/docs/');
    });
  }
}