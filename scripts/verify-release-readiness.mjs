import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const versionMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

if (pkg.version !== versionMeta.version) {
  console.error(`Version mismatch: package.json (${pkg.version}) !== version.json (${versionMeta.version})`);
  process.exit(1);
}

if (!/^\d+\.\d+\.\d+$/.test(versionMeta.version)) {
  console.error(`Invalid semver in version.json: ${versionMeta.version}`);
  process.exit(1);
}

if (!Number.isSafeInteger(versionMeta.versionCode) || versionMeta.versionCode <= 0) {
  console.error(`Invalid Android versionCode in version.json: ${versionMeta.versionCode}`);
  process.exit(1);
}

console.log(
  `Release readiness verified: v${versionMeta.version} (versionCode ${versionMeta.versionCode}, ${versionMeta.applicationId})`,
);
