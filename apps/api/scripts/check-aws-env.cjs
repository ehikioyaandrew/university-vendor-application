const fs = require('fs');
const path = require('path');
const envPath = path.join(__dirname, '..', '.env');
const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
for (const line of lines) {
  if (!line.startsWith('AWS_')) continue;
  const i = line.indexOf('=');
  const key = line.slice(0, i);
  const val = line.slice(i + 1);
  console.log(`${key}=${val ? 'set(' + val.length + ')' : 'EMPTY'}`);
}
