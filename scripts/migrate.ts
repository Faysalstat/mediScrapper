import mysql from 'mysql2/promise';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import { config } from '../src/config/index.js';

async function main() {
  // Connect without a database selected first, so we can create it if missing.
  const bootstrapConn = await mysql.createConnection({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
  });
  await bootstrapConn.query(`CREATE DATABASE IF NOT EXISTS \`${config.DB_NAME}\``);
  await bootstrapConn.end();

  const pool = mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
  });
  const db = drizzle(pool);

  console.log(`Applying migrations to ${config.DB_NAME}@${config.DB_HOST}:${config.DB_PORT} ...`);
  await migrate(db, { migrationsFolder: './src/db/migrations' });
  console.log('Migrations applied successfully.');

  await pool.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
