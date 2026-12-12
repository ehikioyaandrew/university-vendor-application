/**
 * Load a .env file into process.env, then run either:
 *   node scripts/with-env.js .env.staging start
 *     → npx strapi start
 *   node scripts/with-env.js .env.staging -- node scripts/audit-broken-profiles.cjs
 *     → node scripts/audit-broken-profiles.cjs  (any command after --)
 */
const fs = require('fs');
const { spawn } = require('child_process');

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/with-env.js <env-file> <strapi-command>');
  console.error('   or: node scripts/with-env.js <env-file> -- <command> [args...]');
  process.exit(2);
}

const text = fs.readFileSync(file, 'utf8');
for (const line of text.split(/\r?\n/)) {
  const match = line.match(/^([^#=\s]+)=(.*)$/);
  if (!match) continue;
  let value = match[2].trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  process.env[match[1]] = value;
}

const rest = process.argv.slice(3);
const dash = rest.indexOf('--');
let cmd;
let args;

if (dash >= 0) {
  const run = rest.slice(dash + 1);
  if (!run.length) {
    console.error('Missing command after --');
    process.exit(2);
  }
  cmd = run[0];
  args = run.slice(1);
} else {
  const command = rest[0];
  if (!command) {
    console.error('Missing Strapi command (e.g. start) or use -- <command>');
    process.exit(2);
  }
  cmd = 'npx';
  args = ['strapi', command, ...rest.slice(1)];
}

const child = spawn(cmd, args, {
  stdio: 'inherit',
  shell: true,
  env: process.env,
  cwd: process.cwd(),
});

child.on('exit', (code) => process.exit(code ?? 1));
