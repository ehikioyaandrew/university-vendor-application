const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'node_modules', '@strapi', 'provider-upload-aws-s3');
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(js|mjs|cjs)$/.test(name)) out.push(full);
  }
  return out;
}
for (const file of walk(root)) {
  const text = fs.readFileSync(file, 'utf8');
  if (!/ACL|public-read/.test(text)) continue;
  console.log('FILE', path.relative(root, file));
  for (const line of text.split(/\n/)) {
    if (/ACL|public-read/.test(line)) console.log(line.slice(0, 200));
  }
}
