import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(root, '.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const migrationsDir = join(root, 'supabase', 'migrations');
const seedFile = join(root, 'supabase', 'seed.sql');
const testsDir = join(root, 'supabase', 'tests');

const plans = {
  check: { migrate: true, seed: true, test: true, commit: false },
  migrate: { migrate: true, commit: true },
  seed: { seed: true, commit: true },
  test: { test: true, commit: false },
};

const command = process.argv[2];
const plan = plans[command];
if (!plan) {
  console.error('Usage: node scripts/db.mjs <check|migrate|seed|test>');
  console.error('  check    run migrations, seed, and tests in one transaction, then roll back');
  console.error('  migrate  apply pending migrations');
  console.error('  seed     load supabase/seed.sql');
  console.error('  test     run supabase/tests/*.sql against loaded data, then roll back');
  process.exit(1);
}

const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) {
  console.error('SUPABASE_DB_URL is not set in .env.local');
  process.exit(1);
}

const url = new URL(connectionString);
const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
const client = new pg.Client({
  host: url.hostname,
  port: Number(url.port || 5432),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database: url.pathname.slice(1) || 'postgres',
  // Supabase signs its database certificates with its own CA, which Node does not trust.
  ssl: local ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
});
client.on('notice', (notice) => console.log(`    ${notice.message}`));

const sqlFiles = (dir) => readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
const withoutTransactionControl = (sql) => sql.replace(/^[ \t]*(BEGIN|COMMIT|ROLLBACK)[ \t]*;[ \t]*$/gim, '');

async function run(label, sql) {
  console.log(`> ${label}`);
  try {
    await client.query(sql);
  } catch (error) {
    const line = error.position ? sql.slice(0, Number(error.position)).split('\n').length : undefined;
    error.message = `${label}${line ? ` line ${line}` : ''}: ${error.message}`;
    throw error;
  }
}

async function pendingMigrations() {
  await client.query(`
    CREATE SCHEMA IF NOT EXISTS supabase_migrations;
    CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (
      version text PRIMARY KEY,
      statements text[],
      name text
    );
  `);
  const { rows } = await client.query('SELECT version FROM supabase_migrations.schema_migrations');
  const applied = new Set(rows.map((row) => row.version));
  return sqlFiles(migrationsDir).filter((file) => !applied.has(file.split('_')[0]));
}

let failed = false;
await client.connect();
try {
  await client.query('BEGIN');

  if (plan.migrate) {
    const pending = await pendingMigrations();
    if (pending.length === 0) console.log('> migrations: nothing pending');
    for (const file of pending) {
      const version = file.split('_')[0];
      await run(`migration ${file}`, readFileSync(join(migrationsDir, file), 'utf8'));
      await client.query('INSERT INTO supabase_migrations.schema_migrations (version, name) VALUES ($1, $2)', [
        version,
        file.slice(version.length + 1, -'.sql'.length),
      ]);
    }
  }

  if (plan.seed) await run('seed.sql', withoutTransactionControl(readFileSync(seedFile, 'utf8')));

  if (plan.test) {
    for (const file of sqlFiles(testsDir)) {
      await run(`test ${file}`, withoutTransactionControl(readFileSync(join(testsDir, file), 'utf8')));
    }
  }

  await client.query(plan.commit ? 'COMMIT' : 'ROLLBACK');
  console.log(plan.commit ? 'Done. Changes saved.' : 'Done. Rolled back, nothing was saved.');
} catch (error) {
  failed = true;
  await client.query('ROLLBACK').catch(() => undefined);
  console.error(`FAILED ${error.message}`);
  if (error.detail) console.error(`  detail: ${error.detail}`);
  if (error.hint) console.error(`  hint: ${error.hint}`);
  if (error.where) console.error(`  where: ${error.where}`);
  console.error('Rolled back, nothing was saved.');
} finally {
  await client.end();
}
process.exitCode = failed ? 1 : 0;
