import 'dotenv/config';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  sessionSecret: process.env.SESSION_SECRET || '',
  geniffyApiKey: process.env.GENIFFY_API_KEY || '',
  dbPath: process.env.HISAB_DB_PATH || 'data/hisab.db',
};

export const isProd = env.nodeEnv === 'production';

export function getSessionSecret(): string {
  if (env.sessionSecret && env.sessionSecret.length >= 16) return env.sessionSecret;
  if (isProd) throw new Error('SESSION_SECRET must be set to at least 16 characters in production.');
  // Development fallback only; never used in production.
  return 'hisab-local-development-secret-change-me';
}
