import { BackendFramework, DatabaseType, FrontendFramework } from '../types/project.js';
import { Ecosystem, Manifest } from './manifests.js';

type Packages = Partial<Record<Ecosystem, string[]>>;
export type Signatures<Name extends string> = Array<[Name, Packages]>;
type Known<Name> = Exclude<Name, 'unknown' | undefined>;

// ! Order matters: when several entries match, the first one is reported

export const FRONTEND_FRAMEWORKS: Signatures<Known<FrontendFramework['name']>> = [
  ['nextjs', { node: ['next'] }],
  ['nuxt', { node: ['nuxt', 'nuxt3'] }],
  ['angular', { node: ['@angular/core'] }],
  ['vue', { node: ['vue'] }],
  ['svelte', { node: ['svelte', '@sveltejs/kit'] }],
  ['react', { node: ['react', 'react-dom'] }]
];

export const BUILD_TOOLS: Signatures<Known<FrontendFramework['buildTool']>> = [
  ['vite', { node: ['vite'] }],
  ['webpack', { node: ['webpack'] }],
  ['parcel', { node: ['parcel', 'parcel-bundler'] }],
  ['rollup', { node: ['rollup'] }]
];

export const FRONTEND_TESTS: Signatures<Known<FrontendFramework['testFramework']>> = [
  ['vitest', { node: ['vitest'] }],
  ['jest', { node: ['jest'] }],
  ['cypress', { node: ['cypress'] }],
  ['playwright', { node: ['@playwright/test', 'playwright'] }]
];

export const BACKEND_FRAMEWORKS: Signatures<Known<BackendFramework['name']>> = [
  ['nestjs', { node: ['@nestjs/core'] }],
  ['fastify', { node: ['fastify'] }],
  ['koa', { node: ['koa'] }],
  ['express', { node: ['express'] }],
  ['django', { python: ['django'] }],
  ['flask', { python: ['flask'] }],
  ['fastapi', { python: ['fastapi'] }],
  ['gin', { go: ['github.com/gin-gonic/gin'] }],
  ['echo', { go: ['github.com/labstack/echo'] }],
  ['fiber', { go: ['github.com/gofiber/fiber'] }],
  ['spring', { java: ['org.springframework.*'] }]
];

export const BACKEND_TESTS: Signatures<Known<BackendFramework['testFramework']>> = [
  ['jest', { node: ['jest'] }],
  ['mocha', { node: ['mocha'] }],
  ['pytest', { python: ['pytest'] }],
  ['junit', { java: ['org.junit.*', 'junit:junit'] }]
];

export const DATABASES: Signatures<Known<DatabaseType['name']>> = [
  ['postgresql', {
    node: ['pg', 'postgres', 'pg-promise', '@prisma/adapter-pg', '@prisma/adapter-neon', '@neondatabase/serverless', '@vercel/postgres'],
    python: ['psycopg', 'psycopg2', 'psycopg2-binary', 'asyncpg'],
    go: ['github.com/lib/pq', 'github.com/jackc/pgx', 'gorm.io/driver/postgres'],
    java: ['org.postgresql:postgresql']
  }],
  ['mysql', {
    node: ['mysql', 'mysql2', '@prisma/adapter-mariadb'],
    python: ['mysqlclient', 'pymysql', 'aiomysql', 'mysql-connector-python'],
    go: ['github.com/go-sql-driver/mysql', 'gorm.io/driver/mysql'],
    java: ['com.mysql:mysql-connector-j', 'mysql:mysql-connector-java']
  }],
  ['mongodb', {
    node: ['mongodb', 'mongoose'],
    python: ['pymongo', 'motor', 'mongoengine'],
    go: ['go.mongodb.org/mongo-driver'],
    java: ['org.mongodb.*', 'org.springframework.boot:spring-boot-starter-data-mongodb']
  }],
  ['sqlite', {
    node: ['sqlite3', 'better-sqlite3', '@prisma/adapter-better-sqlite3'],
    python: ['aiosqlite'],
    go: ['github.com/mattn/go-sqlite3', 'modernc.org/sqlite', 'gorm.io/driver/sqlite'],
    java: ['org.xerial:sqlite-jdbc']
  }],
  ['redis', {
    node: ['redis', 'ioredis', '@redis/client', '@upstash/redis'],
    python: ['redis'],
    go: ['github.com/redis/go-redis', 'github.com/go-redis/redis'],
    java: ['redis.clients:jedis', 'io.lettuce:lettuce-core', 'org.springframework.boot:spring-boot-starter-data-redis']
  }]
];

export const ORMS: Signatures<Known<DatabaseType['orm']>> = [
  ['prisma', { node: ['prisma', '@prisma/client'] }],
  ['typeorm', { node: ['typeorm'] }],
  ['sequelize', { node: ['sequelize'] }],
  ['sqlalchemy', { python: ['sqlalchemy', 'flask-sqlalchemy', 'sqlmodel'] }],
  ['mongoose', { node: ['mongoose'] }]
];

function declares({ dependencies }: Manifest, name: string): boolean {
  if (!name.endsWith('.*')) return dependencies.has(name);
  const group = name.slice(0, -2);
  return Array.from(dependencies).some(dependency => dependency.startsWith(`${group}.`) || dependency.startsWith(`${group}:`));
}

export function findDeclared<Name extends string>(signatures: Signatures<Name>, manifests: Manifest[]): Name[] {
  return signatures
    .filter(([, packages]) => manifests.some(manifest =>
      (packages[manifest.ecosystem] ?? []).some(name => declares(manifest, name))))
    .map(([name]) => name);
}
