import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const versionMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));

const apkPathArg = process.argv[2] || path.join(ROOT, 'release-artifacts', `Rollio-v${versionMeta.version}.apk`);
const outDir = process.argv[3] || path.dirname(apkPathArg);
const tag = process.env.RELEASE_TAG || `v${versionMeta.version}`;
const notesFile = process.env.RELEASE_NOTES_FILE;

if (!fs.existsSync(apkPathArg)) {
  console.error(`APK not found at ${apkPathArg}`);
  process.exit(1);
}

const tagNormalized = tag.replace(/^v/i, '');
if (tagNormalized !== versionMeta.version) {
  console.error(`Mismatch: release tag (${tag}) does not match version.json (${versionMeta.version})`);
  process.exit(1);
}

const apkBuffer = fs.readFileSync(apkPathArg);
const sha256 = crypto.createHash('sha256').update(apkBuffer).digest('hex');
const apkSizeBytes = apkBuffer.length;
const apkFileName = path.basename(apkPathArg);

let releaseNotes = [
  '- Tap-based attendance marking with 65–200+ student grid.',
  '- Zero-setup Manual Quick Formatter (roll-only, roll + name, or count-only).',
  '- Shared unified attendance state across Tap Roll Numbers and Manual Entry.',
  '- Instant College, Professional, and Compact WhatsApp message formatting & sharing.',
  '- Offline-first storage with automatic draft recovery and JSON backup/restore.',
  '- In-app GitHub Releases software update checking and integrity verification.',
].join('\n');

if (notesFile && fs.existsSync(notesFile)) {
  releaseNotes = fs.readFileSync(notesFile, 'utf8').trim();
}

const updateJson = {
  version: versionMeta.version,
  versionCode: versionMeta.versionCode,
  applicationId: versionMeta.applicationId,
  apkUrl: `https://github.com/${versionMeta.githubRepo}/releases/download/${tag}/${apkFileName}`,
  apkSizeBytes,
  sha256,
  publishedAt: new Date().toISOString(),
  releaseNotes,
  minimumSupportedVersion: '1.0.0',
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'update.json'), JSON.stringify(updateJson, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(outDir, 'SHA256SUMS.txt'), `${sha256}  ${apkFileName}\n`, 'utf8');

console.log(JSON.stringify({ apkFileName, apkSizeBytes, sha256, version: updateJson.version, versionCode: updateJson.versionCode }, null, 2));
