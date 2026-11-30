/**
 * One-shot: re-PUT existing media objects without ACL issues, and print CDN URLs.
 * Also writes a tiny probe object to verify anonymous CloudFront/S3 GET.
 *
 * Usage (on EC2): node scripts/fix-media-public-read.cjs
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

  const {
    S3Client,
    ListObjectsV2Command,
    GetObjectCommand,
    PutObjectCommand,
    PutObjectAclCommand,
  } = require('@aws-sdk/client-s3');

  const client = new S3Client({
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || process.env.AWS_ACCESS_SECRET,
    },
  });

  const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 50 }));
  const keys = (listed.Contents || []).map((row) => row.Key).filter(Boolean);
  console.log('objects', keys.length);

  let aclOk = 0;
  let aclFail = 0;
  for (const key of keys) {
    try {
      await client.send(
        new PutObjectAclCommand({
          Bucket: bucket,
          Key: key,
          ACL: 'public-read',
        }),
      );
      aclOk += 1;
      console.log('acl ok', key);
    } catch (err) {
      aclFail += 1;
      console.log('acl skip', key, err.name || '', err.message || err);
    }
  }

  const probeKey = `${root}/_oja-public-probe.txt`;
  const body = `oja-probe ${new Date().toISOString()}`;
  const putParams = {
    Bucket: bucket,
    Key: probeKey,
    Body: body,
    ContentType: 'text/plain',
  };
  // Prefer no ACL (bucket-owner-enforced + bucket policy). Fallback public-read if ACLs on.
  try {
    await client.send(new PutObjectCommand(putParams));
    console.log('put probe (no ACL)', probeKey);
  } catch (err) {
    console.error('put probe failed', err.message || err);
  }

  try {
    await client.send(
      new PutObjectAclCommand({ Bucket: bucket, Key: probeKey, ACL: 'public-read' }),
    );
    console.log('probe acl public-read ok');
  } catch (err) {
    console.log('probe acl skipped', err.name || '', err.message || err);
  }

  console.log('summary', { aclOk, aclFail, cdnProbe: `${cdn}/${probeKey}` });
  console.log(
    'If CDN GET is still 403: add bucket policy PublicReadGetObject on',
    `${bucket}/*`,
    'and turn off Block Public Access for GetObject (staging).',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
