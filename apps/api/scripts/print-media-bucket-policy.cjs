/** Prints the staging public-read bucket policy JSON for oja-media-staging. */
const bucket = process.env.AWS_BUCKET || 'oja-media-staging';
const policy = {
  Version: '2012-10-17',
  Statement: [
    {
      Sid: 'PublicReadGetObject',
      Effect: 'Allow',
      Principal: '*',
      Action: 's3:GetObject',
      Resource: `arn:aws:s3:::${bucket}/*`,
    },
  ],
};
console.log(JSON.stringify(policy, null, 2));
console.log('\nApply in S3 →', bucket, '→ Permissions → Bucket policy');
console.log('Also: Block Public Access → allow public policies / public buckets for staging GetObject.');
