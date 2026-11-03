import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { envSchema } from '../config/env.schema.js';
import { createDatabaseOptions } from './database-options.js';

const env = envSchema.parse(process.env);

export default new DataSource(createDatabaseOptions(env.DATABASE_URL));
