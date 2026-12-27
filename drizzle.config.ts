export default {
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite' as const,
  dbCredentials: {
    url: process.env.SQLITE_DB_PATH || './data/modbus-studio.db',
  },
};
