/**
 * Smoke-test S3 media credentials from apps/api/.env
 * Usage: node scripts/smoke-s3-media.cjs
 */
const fs = require('fs');
const path = require('path');

function loadEnv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([^#=\s]+)=(.*)$/);
    if (!m) continue;
    if (process.env[m[1]] == null || process.env[m[1]] === '') {
      process.env[m[1]] = m[2];
    }
  }
}

async function main() {
  const envFile = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envFile)) loadEnv(envFile);

  const bucket = process.env.AWS_BUCKET;
  const region = process.env.AWS_REGION || 'eu-north-1';
  const root = (process.env.AWS_CDN_ROOT_PATH || 'media').replace(/^\/+|\/+$/g, '');
  const cdn = (process.env.AWS_CDN_URL || '').replace(/\/+$/, '');
  if (!bucket) {
    console.error('AWS_BUCKET missing');
    process.exit(1);
  }

  const { S3Client, ListObjectsV2Command, PutObjectCommand } = require('@aws-sdk/client-s3');
  const client = new S3Client({
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_ACCESS_SECRET,
    },
  });

  try {
    const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 10 }));
    console.log(
      'list ok',
      (listed.Contents || []).map((row) => row.Key),
    );
  } catch (err) {
    console.error('list FAIL', err.name || '', err.message || err);
  }

  const key = `${root}/_oja-smoke.txt`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: 'oja-smoke-ok',
      ContentType: 'text/plain',
    }),
  );
  console.log('put ok', key);
  console.log('cdn url', `${cdn}/${key}`);
}

main().catch((err) => {
  console.error('S3 FAIL', err.name || '', err.message || err);
  process.exit(1);
});
