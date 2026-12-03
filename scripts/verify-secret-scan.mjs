import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN_FILES = [
  /\.jks$/i,
  /\.keystore$/i,
  /(^|\/)keystore\.properties$/i,
  /(^|\/)local\.properties$/i,
  /(^|\/)\.env$/i,
  /(^|\/)\.env\.local$/i,
  /(^|\/)\.env\..+\.local$/i,
  /\.apk$/i,
  /\.aab$/i,
];

const SECRET_PATTERNS = [
  { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/ },
  { name: 'Private Key Header', regex: /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Supabase Service Role Key', regex: /\bsb_secret_[A-Za-z0-9_-]{16,}\b/ },
  { name: 'Hardcoded JWT EyJ', regex: /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/ },
];

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

// Include untracked files that would be committed with `git add` (not ignored)
const unignored = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

const allCandidateFiles = Array.from(new Set([...tracked, ...unignored]));
const violations = [];

for (const relPath of allCandidateFiles) {
  const norm = relPath.replace(/\\/g, '/');
  if (FORBIDDEN_FILES.some((re) => re.test(norm))) {
    violations.push(`Forbidden tracked/unignored artifact: ${norm}`);
    continue;
  }

  // Skip scanning the secret scanner script itself
  if (norm === 'scripts/verify-secret-scan.mjs') continue;

  const fullPath = path.join(process.cwd(), relPath);
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).size > 2_000_000) continue;

  const content = fs.readFileSync(fullPath, 'utf8');
  for (const pat of SECRET_PATTERNS) {
    if (pat.regex.test(content)) {
      violations.push(`Potential secret (${pat.name}) matched inside ${norm}`);
    }
  }
}

if (violations.length > 0) {
  console.error('SECRET / ARTIFACT SCAN FAILED:');
  for (const v of violations) console.error(' -', v);
  process.exit(1);
}

console.log(`Secret & forbidden-file scan passed across ${allCandidateFiles.length} source files.`);
