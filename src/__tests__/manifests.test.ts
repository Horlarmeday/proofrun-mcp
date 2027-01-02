import { jest } from '@jest/globals';
import { Ecosystem, readManifests } from '../core/manifests';
import { Logger } from '../utils/logger';

const logger = new Logger('error');
const read = (path: string, content: string) => readManifests([{ path, content, language: '' }], logger);
const names = (path: string, content: string) => Array.from(read(path, content)[0].dependencies).sort();

describe('readManifests', () => {
  it('reads every dependency group of package.json, except optional peers', () => {
    expect(names('package.json', JSON.stringify({
      name: 'react-free', description: 'uses express', keywords: ['vue'],
      dependencies: { a: '1' }, devDependencies: { b: '1' }, optionalDependencies: { c: '1' },
      peerDependencies: { d: '1', e: '1' }, peerDependenciesMeta: { e: { optional: true } }
    }))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('reads requirements files without comments, options or URLs', () => {
    expect(names('requirements-dev.txt', [
      '# moved from django', 'Flask==3.0  # not fastapi', 'psycopg[binary]>=3', 'Flask_SQLAlchemy', '-r base.txt',
      '--index-url https://example.com', 'https://example.com/koa.whl', 'mytool @ https://example.com/x.whl',
      'pytest; python_version > "3.8"', 'requests==2.0 \\', '    --hash=sha256:abc'
    ].join('\r\n'))).toEqual(['flask', 'flask-sqlalchemy', 'mytool', 'psycopg', 'pytest', 'requests']);
  });

  it('treats a requirements folder as belonging to its parent', () => {
    expect(read('backend/requirements/base.txt', 'django')[0]).toMatchObject({ directory: 'backend', ecosystem: 'python' });
  });

  it('reads standard, grouped and Poetry dependencies from pyproject.toml', () => {
    expect(names('pyproject.toml', `
[project]
name = "django-free"
dependencies = [
  "FastAPI[all]>=0.1", # not flask
]
[project.optional-dependencies]
db = ["asyncpg"]
[dependency-groups]
dev = ["pytest", { include-group = "lint" }]
lint = ["ruff"]
[tool.poetry.dependencies]
SQLAlchemy = "^2"
[tool.poetry.group.test.dependencies]
httpx = { version = "1" }
`)).toEqual(['asyncpg', 'fastapi', 'httpx', 'pytest', 'ruff', 'sqlalchemy']);
  });

  it('reads direct requirements from go.mod', () => {
    expect(names('go.mod', `module github.com/gin-gonic/gin-like
go 1.22
// require github.com/labstack/echo v4
require github.com/go-chi/chi/v5 v5.0.0
require (
	github.com/lib/pq v1.10.0
	go.mongodb.org/mongo-driver v1.0.0 // indirect
)
replace github.com/a/b => github.com/gofiber/fiber v1.0.0
`)).toEqual(['github.com/go-chi/chi', 'github.com/lib/pq']);
  });

  it('reads the parent and dependencies from pom.xml', () => {
    expect(names('pom.xml', `<project>
<groupId>org.springframework.fake</groupId>
<parent><groupId>com.acme</groupId><artifactId>base</artifactId></parent>
<!-- <dependency><groupId>org.springframework</groupId><artifactId>core</artifactId></dependency> -->
<dependencyManagement><dependencies><dependency><groupId>x</groupId><artifactId>managed</artifactId></dependency></dependencies></dependencyManagement>
<dependencies><dependency>
  <exclusions><exclusion><groupId>x</groupId><artifactId>excluded</artifactId></exclusion></exclusions>
  <groupId> org.postgresql </groupId><artifactId>postgresql</artifactId>
</dependency></dependencies></project>`)).toEqual(['com.acme:base', 'org.postgresql:postgresql']);
  });

  it('reads plugins and dependencies from Gradle files', () => {
    expect(names('build.gradle.kts', `
plugins { id("org.springframework.boot") version "3.2.0" }
repositories { maven { url = uri("https://repo.example.com/x") } }
/* implementation("a:blocked:1") */
dependencies {
  // implementation("a:commented:1")
  implementation("redis.clients:jedis:5.0.0")
  implementation(group = "org.xerial", name = "sqlite-jdbc", version = "3")
}`)).toEqual(['org.springframework.boot', 'org.xerial:sqlite-jdbc', 'redis.clients:jedis']);
    expect(names('build.gradle', "dependencies { implementation group: 'g', name: 'n'\n implementation 'a:b' }")).toEqual(['a:b', 'g:n']);
  });

  it.each<[string, string, Ecosystem]>([
    ['package.json', '{"dependencies": {"react": "1"}', 'node'],
    ['package.json', 'null', 'node'],
    ['package.json', '{"dependencies": ["react"]}', 'node'],
    ['pyproject.toml', '[project\ndependencies = ["flask"]', 'python'],
    ['pyproject.toml', 'project = "flask"', 'python']
  ])('reads nothing from a malformed %s: %s', (path, content, ecosystem) => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const [manifest] = read(path, content);
    expect(manifest.ecosystem).toBe(ecosystem);
    expect(manifest.dependencies.size).toBe(0);
    warn.mockRestore();
  });

  it('warns about a manifest it cannot parse', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    read('package.json', '{');
    read('pyproject.toml', '[');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('ignores manifests of installed packages, tests and examples', () => {
    for (const directory of ['node_modules/x', 'vendor/x', 'tests/fixtures/app', 'examples/react', 'docs']) {
      expect(read(`${directory}/package.json`, '{"dependencies": {"react": "1"}}')).toEqual([]);
    }
  });
});
