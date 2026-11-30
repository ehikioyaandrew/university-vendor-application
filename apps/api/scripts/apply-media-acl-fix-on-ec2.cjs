const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const apiRoot = path.join(__dirname, '..');

// 1) Patch provider default ACL
require('./patch-s3-acl-default.cjs');

// 2) Patch compiled plugins.js ACL value
const distPlugins = path.join(apiRoot, 'dist', 'config', 'plugins.js');
let text = fs.readFileSync(distPlugins, 'utf8');
const before = text;
text = text.replace(/ACL:\s*acl\s*\|\|\s*undefined/g, 'ACL: acl || ""');
text = text.replace(
  /\.\.\.\(acl\s*\?\s*\{\s*ACL:\s*acl\s*\}\s*:\s*\{\}\)/g,
  '...(acl ? { ACL: acl } : { ACL: "" })',
);
if (text === before) {
  console.log('dist/plugins.js: no ACL pattern changed (showing snippet)');
  const i = text.indexOf('Bucket: bucket');
  console.log(text.slice(i, i + 260));
} else {
  fs.writeFileSync(distPlugins, text);
  console.log('dist/plugins.js: ACL forced to empty string');
}

console.log('restarting pm2…');
execSync('pm2 restart oja-api --update-env', { stdio: 'inherit' });
