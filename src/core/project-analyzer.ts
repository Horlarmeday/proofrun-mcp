import { BackendFramework, DatabaseType, FrontendFramework, ProjectFile, ProjectStructure } from '../types/project.js';
import { Logger } from '../utils/logger.js';
import { Manifest, isProjectSource, readManifests } from './manifests.js';
import {
  BACKEND_FRAMEWORKS, BACKEND_TESTS, BUILD_TOOLS, DATABASES, FRONTEND_FRAMEWORKS, FRONTEND_TESTS, ORMS, findDeclared
} from './signatures.js';

const FRONTEND_NAMES = [
  'frontend', 'client', 'web', 'app', 'ui', 'www', 'public-ui',
  'react-app', 'vue-app', 'angular-app', 'next-app', 'nuxt-app'
];
const BACKEND_NAMES = [
  'backend', 'server', 'api', 'service', 'services', 'app-server',
  'express-server', 'node-server', 'django-app', 'flask-app'
];
const SERVER_FILE = /^(server|app|index)\.[jt]s$|^(main|wsgi|asgi)\.py$|^main\.go$/;
const NEXT_API_ROUTES = [
  { directory: 'app/api', route: /\/route\.[jt]sx?$/ },
  { directory: 'src/app/api', route: /\/route\.[jt]sx?$/ },
  { directory: 'pages/api', route: /\.[jt]sx?$/ },
  { directory: 'src/pages/api', route: /\.[jt]sx?$/ }
];
const PRISMA_PROVIDERS: Record<string, DatabaseType['name']> = {
  postgresql: 'postgresql', postgres: 'postgresql', mysql: 'mysql', mongodb: 'mongodb', sqlite: 'sqlite'
};

interface Project {
  files: ProjectFile[];
  directories: string[];
  manifests: Manifest[];
}

const join = (directory: string, name: string): string => directory === '' ? name : `${directory}/${name}`;
const baseName = (file: string): string => file.split('/').pop()?.toLowerCase() ?? '';
const count = (signals: boolean[]): number => signals.filter(Boolean).length;

export class ProjectAnalyzer {
  constructor(private logger: Logger) {}

  analyzeProjectStructure(submitted: ProjectFile[]): ProjectStructure {
    const files = submitted.map(file => ({ ...file, path: file.path.replace(/^(\.\/)+/, '') }));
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

    const project: Project = { files, directories: this.extractDirectories(files), manifests: readManifests(files, this.logger) };
    const frontendDir = this.detectFrontendDirectory(project);
    const backendDir = this.detectBackendDirectory(project, frontendDir);

    // Analyze frontend
    if (frontendDir !== null) {
      structure.frontend = this.analyzeFrontend(project, frontendDir, this.filesIn(frontendDir, files, backendDir));
    }

    // Analyze backend
    if (backendDir !== null) {
      structure.backend = this.analyzeBackend(project, backendDir, this.filesIn(backendDir, files, frontendDir));
    }

    // Analyze database
    structure.database = this.analyzeDatabase(project);

    // Categorize remaining files
    structure.config = this.extractConfigFiles(files);
    structure.tests = this.extractTestFiles(files);
    structure.docs = this.extractDocumentationFiles(files);

    structure.rootPackageJson = project.manifests.find(m => m.directory === '' && m.packageJson)?.packageJson;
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

  private named(directories: string[], names: string[]): string[] {
    const exact = names.filter(name => directories.includes(name));
    const similar = directories.filter(directory => names.some(name => baseName(directory).includes(name)));
    return Array.from(new Set([...exact, ...similar])).filter(directory => isProjectSource(`${directory}/`));
  }

  private own({ manifests }: Project, directory: string): Manifest[] {
    return manifests.filter(manifest => manifest.directory === directory);
  }

  private nearest(project: Project, directory: string, ecosystem?: Manifest['ecosystem']): Manifest[] {
    const found = this.own(project, directory).filter(manifest => !ecosystem || manifest.ecosystem === ecosystem);
    if (found.length > 0 || directory === '') return found;
    return this.nearest(project, directory.split('/').slice(0, -1).join('/'), ecosystem);
  }

  private hasConfig({ files }: Project, directory: string, tool: string): boolean {
    const prefix = join(directory, `${tool}.config.`);
    return files.some(file => file.path.startsWith(prefix) && /^[cm]?[jt]s$/.test(file.path.slice(prefix.length)));
  }

  private filesForSignals({ files }: Project, directory: string): ProjectFile[] {
    return files.filter(file => directory === '' ? !file.path.includes('/') : file.path.startsWith(`${directory}/`));
  }

  private detectFrontendDirectory(project: Project): string | null {
    const named = this.named(project.directories, FRONTEND_NAMES);
    const packages = project.manifests.map(manifest => manifest.directory).sort();
    const declared = ['', ...named, ...packages].find(directory => this.declaresFrontend(project, directory));
    if (declared !== undefined) return declared;

    const rootIsBackend = this.declaresBackend(project, '');
    return [...(rootIsBackend ? [] : ['']), ...named].find(directory => this.looksLikeFrontend(project, directory)) ?? null;
  }

  private declaresFrontend(project: Project, directory: string): boolean {
    return findDeclared(FRONTEND_FRAMEWORKS, this.own(project, directory)).length > 0 ||
      this.hasConfig(project, directory, 'next') || this.hasConfig(project, directory, 'nuxt');
  }

  private looksLikeFrontend(project: Project, directory: string): boolean {
    const files = this.filesForSignals(project, directory);
    const html = files.some(file => file.path.endsWith('.html'));
    const components = files.some(file => /\.(jsx|tsx|vue|svelte)$/.test(file.path));
    const tooling = this.own(project, directory).some(manifest => manifest.ecosystem === 'node') ||
      this.hasConfig(project, directory, 'vite') || this.hasConfig(project, directory, 'webpack');
    return count([html, components, tooling]) >= 2;
  }

  private detectBackendDirectory(project: Project, frontendDir: string | null): string | null {
    const other = (directory: string) => directory !== frontendDir;
    const named = this.named(project.directories, BACKEND_NAMES).filter(other);
    const packages = project.manifests.map(manifest => manifest.directory).filter(other).sort();
    const declares = (directory: string) => this.declaresBackend(project, directory);
    const rootDeclares = declares('');

    return named.find(declares) ??
      this.nextApiDirectory(project) ??
      (rootDeclares ? undefined : packages.find(declares)) ??
      named.find(directory => this.looksLikeBackend(project, directory)) ??
      (other('') && (rootDeclares || this.looksLikeBackend(project, '')) ? '' : undefined) ??
      packages.find(declares) ??
      null;
  }

  private declaresBackend(project: Project, directory: string): boolean {
    return findDeclared(BACKEND_FRAMEWORKS, this.own(project, directory)).length > 0;
  }

  private nextApiDirectory(project: Project): string | undefined {
    for (const directory of ['', ...project.directories]) {
      if (!this.isNextApp(project, directory)) continue;
      const api = NEXT_API_ROUTES.find(({ directory: routes, route }) => project.files.some(file =>
        file.path.startsWith(`${join(directory, routes)}/`) && route.test(file.path)));
      if (api) return join(directory, api.directory);
    }
    return undefined;
  }

  private isNextApp(project: Project, directory: string): boolean {
    return isProjectSource(`${directory}/`) &&
      (findDeclared(FRONTEND_FRAMEWORKS, this.own(project, directory)).includes('nextjs') || this.hasConfig(project, directory, 'next'));
  }

  private looksLikeBackend(project: Project, directory: string): boolean {
    const files = this.filesForSignals(project, directory);
    const own = this.own(project, directory);
    return count([
      files.some(file => SERVER_FILE.test(baseName(file.path))),
      files.some(file => /\/(api|routes|controllers|handlers)\//.test(file.path)),
      files.some(file => /route|controller|handler/.test(baseName(file.path))),
      directory !== '' && own.length > 0,
      findDeclared(DATABASES, own).length > 0,
      findDeclared(BACKEND_FRAMEWORKS, this.nearest(project, directory)).length > 0
    ]) >= 2;
  }

  private analyzeFrontend(project: Project, directory: string, files: ProjectFile[]) {
    const manifests = this.nearest(project, directory, 'node');
    return {
      directory,
      files,
      framework: this.detectFrontendFramework(project, directory, files, manifests),
      packageJson: manifests[0]?.packageJson
    };
  }

  private detectFrontendFramework(
    project: Project, directory: string, files: ProjectFile[], manifests: Manifest[]
  ): FrontendFramework {
    const configured = (tool: string) => this.hasConfig(project, directory, tool);
    const hasFile = (extension: string) => files.some(file => file.path.endsWith(extension));
    const withoutLibraries = manifests.length > 0 &&
      manifests.every(({ packageJson }) => packageJson && Object.keys(packageJson.dependencies ?? {}).length === 0);

    const fromFiles = (): FrontendFramework['name'] => {
      if (hasFile('.vue')) return 'vue';
      if (hasFile('.svelte')) return 'svelte';
      return withoutLibraries && hasFile('.html') && !hasFile('.jsx') && !hasFile('.tsx') ? 'vanilla' : 'unknown';
    };
    const fromConfig = configured('next') ? 'nextjs' : configured('nuxt') ? 'nuxt' : undefined;
    const name = fromConfig ?? findDeclared(FRONTEND_FRAMEWORKS, manifests)[0] ?? fromFiles();

    return {
      name,
      buildTool: findDeclared(BUILD_TOOLS, manifests)[0] ??
        (['vite', 'webpack', 'rollup'] as const).find(configured) ?? 'unknown',
      testFramework: findDeclared(FRONTEND_TESTS, manifests)[0] ?? 'unknown'
    };
  }

  private analyzeBackend(project: Project, directory: string, files: ProjectFile[]) {
    const language = this.detectBackendLanguage(project, directory, files);
    const ecosystem = language === 'javascript' || language === 'typescript' ? 'node' : language;
    const manifests = ecosystem === 'unknown' || ecosystem === 'rust' ? [] : this.nearest(project, directory, ecosystem);
    const declared = findDeclared(BACKEND_FRAMEWORKS, manifests)[0];
    const framework: BackendFramework = {
      name: directory === this.nextApiDirectory(project) ? 'nextjs' : declared ?? 'unknown',
      language,
      testFramework: findDeclared(BACKEND_TESTS, manifests)[0] ?? 'unknown'
    };
    return { directory, files, framework, packageJson: manifests[0]?.packageJson };
  }

  private detectBackendLanguage(project: Project, directory: string, files: ProjectFile[]): BackendFramework['language'] {
    const own = this.own(project, directory);
    const declaring = own.find(manifest => findDeclared(BACKEND_FRAMEWORKS, [manifest]).length > 0);
    const ecosystem = (declaring ?? own.find(manifest => manifest.ecosystem !== 'node'))?.ecosystem;
    if (ecosystem && ecosystem !== 'node') return ecosystem;

    const has = (extension: RegExp) => files.some(file => extension.test(file.path));
    if (has(/(?<!\.d)\.[cm]?tsx?$/)) return 'typescript';
    if (has(/\.[cm]?jsx?$/) || ecosystem === 'node') return 'javascript';
    if (has(/\.py$/)) return 'python';
    if (has(/\.java$/)) return 'java';
    if (has(/\.go$/)) return 'go';
    if (has(/\.rs$/)) return 'rust';
    return 'unknown';
  }

  private analyzeDatabase({ files, manifests }: Project): DatabaseType | null {
    const schemas = files.filter(file => file.path.endsWith('.prisma') && isProjectSource(file.path));
    const providers = new Set(schemas.flatMap(({ content }) => {
      const datasource = content.replace(/\/\/.*$/gm, '').match(/\bdatasource\s+\w+\s*\{([^}]*)\}/)?.[1];
      const provider = datasource?.match(/\bprovider\s*=\s*"(\w+)"/)?.[1];
      return provider ? [PRISMA_PROVIDERS[provider] ?? 'unknown'] : [];
    }));
    const declared = findDeclared(DATABASES, manifests);
    const main = providers.size > 0
      ? DATABASES.map(([database]) => database).find(database => providers.has(database))
      : declared.find(database => database !== 'redis');
    const orms = schemas.length > 0 ? ['prisma' as const] : findDeclared(ORMS, manifests);
    const orm = orms.find(candidate => candidate !== 'mongoose' || main === 'mongodb');

    if (!main && !orm && declared.length === 0) return null;
    const fallback = !orm && declared.includes('redis') ? 'redis' : 'unknown';
    return { name: main ?? fallback, orm: orm ?? 'unknown' };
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
