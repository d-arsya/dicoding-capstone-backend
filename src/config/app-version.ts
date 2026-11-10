import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageMetadata = require('../../package.json') as { version?: string };

export const appVersion = packageMetadata.version ?? 'unknown';
export const appCommitSha = process.env.APP_COMMIT_SHA ?? null;
