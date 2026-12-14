// Catches "X is not defined" bugs (a hook or component used without an import) that a production
// build does NOT catch - they only blow up when that page renders, as the "Something went wrong"
// screen. Run it before deploying:  node scripts/check-undef.mjs
import { spawnSync } from 'node:child_process';

const run = spawnSync('npx', ['oxlint', '-c', 'oxlint-undef.json', '-A', 'all', '-D', 'no-undef', 'src', 'api'], { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(run.status ?? 1);
