import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const arg = process.argv[2]?.trim();

if (!arg) {
  console.error('Usage: node scripts/version-bump.mjs <patch|minor|major|x.y.z>');
  process.exit(1);
}

const versionFile = path.join(ROOT, 'version.json');
const pkgFile = path.join(ROOT, 'package.json');
const lockFile = path.join(ROOT, 'package-lock.json');
const gradleFile = path.join(ROOT, 'android', 'app', 'build.gradle');

const meta = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
const currentParts = String(meta.version).split('.').map((n) => Number.parseInt(n, 10));
if (currentParts.length !== 3 || currentParts.some((n) => !Number.isInteger(n) || n < 0)) {
  throw new Error(`Invalid current version in version.json: ${meta.version}`);
}

let nextVersion;
if (arg === 'patch') {
  nextVersion = `${currentParts[0]}.${currentParts[1]}.${currentParts[2] + 1}`;
} else if (arg === 'minor') {
  nextVersion = `${currentParts[0]}.${currentParts[1] + 1}.0`;
} else if (arg === 'major') {
  nextVersion = `${currentParts[0] + 1}.0.0`;
} else if (/^\d+\.\d+\.\d+$/.test(arg)) {
  nextVersion = arg;
} else {
  console.error(`Invalid bump argument "${arg}". Expected patch, minor, major, or x.y.z.`);
  process.exit(1);
}

const nextCode = Number(meta.versionCode) + 1;
if (!Number.isInteger(nextCode) || nextCode <= 0) {
  throw new Error(`Invalid versionCode in version.json: ${meta.versionCode}`);
}

meta.version = nextVersion;
meta.versionCode = nextCode;
fs.writeFileSync(versionFile, JSON.stringify(meta, null, 2) + '\n', 'utf8');

const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
pkg.version = nextVersion;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

if (fs.existsSync(lockFile)) {
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  lock.version = nextVersion;
  if (lock.packages && lock.packages['']) {
    lock.packages[''].version = nextVersion;
  }
  fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n', 'utf8');
}

if (fs.existsSync(gradleFile)) {
  const gradleText = fs.readFileSync(gradleFile, 'utf8');
  if (/versionCode\s+\d+/.test(gradleText)) {
    const updatedGradle = gradleText
      .replace(/versionCode\s+\d+/, `versionCode ${nextCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${nextVersion}"`);
    fs.writeFileSync(gradleFile, updatedGradle, 'utf8');
  }
}

console.log(`Updated Rollio version to v${nextVersion} (Android versionCode ${nextCode}).`);
