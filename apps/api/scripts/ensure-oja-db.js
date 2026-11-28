const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const env = Object.fromEntries(
  fs
    .readFileSync(path.join(__dirname, '..', '.env.staging'), 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    }),
);

const base = {
  host: env.DATABASE_HOST,
  port: Number(env.DATABASE_PORT || 5432),
  user: env.DATABASE_USERNAME,
  password: env.DATABASE_PASSWORD,
  ssl: { rejectUnauthorized: false },
};

(async () => {
  const admin = new Client({ ...base, database: 'postgres' });
  await admin.connect();
  const exists = await admin.query(`select 1 from pg_database where datname = 'oja'`);
  if (!exists.rowCount) {
    await admin.query('CREATE DATABASE oja');
    console.log('created database oja');
  } else {
    console.log('database oja already exists');
  }
  await admin.end();

  const app = new Client({ ...base, database: 'oja' });
  await app.connect();
  const r = await app.query('select current_user as user, current_database() as db');
  console.log('OK', r.rows[0]);
  await app.end();
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
