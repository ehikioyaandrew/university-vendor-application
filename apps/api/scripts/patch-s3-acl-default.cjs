/**
 * Patch installed @strapi/provider-upload-aws-s3 so it does not default ACL to public-read.
 * Safe to re-run. Needed for ACL-disabled S3 buckets.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'node_modules', '@strapi', 'provider-upload-aws-s3', 'dist');
const files = ['index.js', 'index.mjs'].map((name) => path.join(root, name));

const needle =
  "if (!('ACL' in config.params)) {\n            config.params.ACL = ObjectCannedACL.public_read;";
const needle2 =
  "if (!('ACL' in config.params)) {\n            config.params.ACL = clientS3.ObjectCannedACL.public_read;";
const replacement = "if (false && !('ACL' in config.params)) {\n            config.params.ACL = undefined;";

let changed = 0;
for (const file of files) {
  if (!fs.existsSync(file)) continue;
  let text = fs.readFileSync(file, 'utf8');
  const before = text;
  text = text.split(needle).join(replacement);
  text = text.split(needle2).join(replacement);
  // Also cover minified/single-line variants.
  text = text.replace(
    /if\s*\(\s*!\s*\(\s*['"]ACL['"]\s+in\s+config\.params\s*\)\s*\)\s*\{\s*config\.params\.ACL\s*=\s*[^;]+;/g,
    "if (false) { config.params.ACL = undefined;",
  );
  if (text !== before) {
    fs.writeFileSync(file, text);
    changed += 1;
    console.log('patched', path.basename(file));
  } else {
    console.log('no change', path.basename(file));
  }
}
console.log('done', changed);
