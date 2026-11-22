// src/database/data-source.ts
import 'dotenv/config'; // load .env before the DataSource reads process.env
import { DataSource } from 'typeorm';
import * as path from 'path';
import { ALL_ENTITIES } from '../entities/all-entities';

// Single DataSource for the whole app. Default search_path is 'public'.
// Tenant operations override per-request via SET LOCAL search_path inside transactions.
export default new DataSource({
  type: 'postgres',
  host: process.env.DATABASE_HOST,
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
  username: process.env.DATABASE_USER,
  password: process.env.DATABASE_PASSWORD,
  database: process.env.DATABASE_NAME,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
  // No default `schema`: tenant entities emit UNqualified table names so the
  // per-request `SET LOCAL search_path` (TenantDataSourceService) takes effect.
  // Public entities pin themselves via @Entity({ schema: 'public' }).
  // OP98: the entity classes by import, not a file pattern (path case on Windows loaded them twice).
  entities: ALL_ENTITIES,
  migrations: [path.join(__dirname, '/migrations/public/*.{ts,js}')],
  synchronize: false, // never. always migrations.
  logging:
    process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
  extra: {
    max: 20, // connection pool size
  },
});
