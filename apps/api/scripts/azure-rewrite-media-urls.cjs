/**
 * Cutover helper: point stored media URLs at Azure Blob after copying the S3 media bucket.
 *
 * Reads DATABASE_* and the Azure storage vars from the environment (or from an env file
 * passed as --env-file=path). Dry run by default; add --apply to write.
 *
 *   OLD_MEDIA_BASES=https://staging.ojaoncampus.com,https://d1p5mk52tli6ab.cloudfront.net \
 *     node scripts/azure-rewrite-media-urls.cjs --env-file=.env.azure-staging
 *
 * Replaces "{old}/{rootPath}/" with "{azure public base}/{rootPath}/" in every text/json
 * column of the public schema, and marks migrated rows in `files` as Azure-provided so
 * Strapi deletes them from Blob Storage. With --include-local-uploads, legacy relative
 * "/uploads/…" files (copied into the container under "uploads/") are rewritten too.
 */
const fs = require('fs');
const { Client } = require('pg');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const includeLocalUploads = args.includes('--include-local-uploads');
const envFileArg = args.find((a) => a.startsWith('--env-file='));

if (envFileArg) {
  const text = fs.readFileSync(envFileArg.slice('--env-file='.length), 'utf8').replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([^#=\s]+)=(.*)$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^"|"$/g, '');
    }
  }
}

const env = (key, fallback = '') => String(process.env[key] ?? fallback).trim();
const trimSlash = (value) => value.replace(/\/+$/, '');

const PROVIDER = 'strapi-provider-upload-azure-blob';
const rootPath = env('AZURE_STORAGE_ROOT_PATH', 'media').replace(/^\/+|\/+$/g, '');
const account = env('AZURE_STORAGE_ACCOUNT');
const container = env('AZURE_STORAGE_CONTAINER');
const newBase = trimSlash(
  env('AZURE_STORAGE_PUBLIC_URL') || (account && container ? `https://${account}.blob.core.windows.net/${container}` : ''),
);
const oldBases = env('OLD_MEDIA_BASES')
  .split(',')
  .map((b) => trimSlash(b.trim()))
  .filter(Boolean);

if (!newBase) {
  console.error('Set AZURE_STORAGE_PUBLIC_URL, or AZURE_STORAGE_ACCOUNT + AZURE_STORAGE_CONTAINER');
  process.exit(1);
}
if (!oldBases.length) {
  console.error('Set OLD_MEDIA_BASES (comma-separated old hosts, e.g. https://staging.ojaoncampus.com)');
  process.exit(1);
}

const prefix = rootPath ? `/${rootPath}/` : '/';
const pairs = oldBases.map((old) => [`${old}${prefix}`, `${newBase}${prefix}`]);

const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;

function castFor(dataType) {
  if (dataType === 'jsonb') return '::jsonb';
  if (dataType === 'json') return '::json';
  return '';
}

(async () => {
  const client = new Client({
    host: env('DATABASE_HOST'),
    port: Number(env('DATABASE_PORT', '5432')),
    database: env('DATABASE_NAME', 'oja'),
    user: env('DATABASE_USERNAME'),
    password: env('DATABASE_PASSWORD'),
    ssl: env('DATABASE_SSL', 'true') === 'false' ? false : { rejectUnauthorized: false },
  });
  await client.connect();

  const { rows: columns } = await client.query(`
    select table_name, column_name, data_type
    from information_schema.columns
    where table_schema = 'public'
      and data_type in ('text', 'character varying', 'json', 'jsonb')
    order by table_name, column_name`);

  console.log(apply ? 'APPLY' : 'DRY RUN (add --apply to write)');
  console.log('New media base:', `${newBase}${prefix}`);

  await client.query('begin');
  try {
    let total = 0;
    for (const { table_name: table, column_name: column, data_type: type } of columns) {
      const col = quote(column);
      const tbl = quote(table);
      for (const [from, to] of pairs) {
        const { rows } = await client.query(
          `select count(*)::int as n from ${tbl} where ${col}::text like '%' || $1 || '%'`,
          [from],
        );
        const n = rows[0].n;
        if (!n) continue;
        total += n;
        console.log(`${table}.${column}: ${n} row(s) contain ${from}`);
        if (apply) {
          await client.query(
            `update ${tbl} set ${col} = replace(${col}::text, $1, $2)${castFor(type)}
             where ${col}::text like '%' || $1 || '%'`,
            [from, to],
          );
        }
      }
    }

    if (includeLocalUploads) {
      const { rows } = await client.query(`select count(*)::int as n from files where url like '/uploads/%'`);
      console.log(`files: ${rows[0].n} legacy /uploads/ row(s)`);
      if (apply && rows[0].n) {
        await client.query(
          `update files
             set url = $1 || url,
                 formats = replace(formats::text, '"url": "/uploads/', '"url": "' || $1 || '/uploads/')::jsonb
           where url like '/uploads/%'`,
          [newBase],
        );
      }
    }

    const like = `${newBase}${prefix}%`;
    const { rows: providerRows } = await client.query(
      `select count(*)::int as n from files where provider <> $1 and url like $2`,
      [PROVIDER, like],
    );
    const pending = apply
      ? providerRows[0].n
      : (
          await client.query(
            `select count(*)::int as n from files where provider <> $1 and (${pairs
              .map((_, i) => `url like $${i + 2}`)
              .join(' or ')})`,
            [PROVIDER, ...pairs.map(([from]) => `${from}%`)],
          )
        ).rows[0].n;
    console.log(`files: ${pending} row(s) to mark provider = ${PROVIDER}`);
    if (apply) {
      await client.query(`update files set provider = $1 where provider <> $1 and url like $2`, [PROVIDER, like]);
    }

    console.log(`Done. ${total} column match(es).`);
    await client.query(apply ? 'commit' : 'rollback');
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    await client.end();
  }
})().catch((err) => {
  console.error('FAIL', err.message);
  process.exit(1);
});
