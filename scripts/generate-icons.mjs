import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const iconsDir = path.join(root, 'public', 'icons');
await fs.mkdir(iconsDir, { recursive: true });

const iconSvg = await fs.readFile(path.join(root, 'public', 'brand', 'rollio-icon.svg'), 'utf8');
const maskableSvg = await fs.readFile(
  path.join(root, 'public', 'brand', 'rollio-icon-maskable.svg'),
  'utf8',
);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();

async function renderSvgToPng(svgContent, size, outFile) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`
    <!doctype html>
    <html>
      <body style="margin:0;padding:0;background:transparent;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;">
        ${svgContent.replace('<svg ', `<svg width="${size}" height="${size}" `)}
      </body>
    </html>
  `);
  await page.screenshot({ path: outFile, omitBackground: true });
}

await renderSvgToPng(iconSvg, 180, path.join(iconsDir, 'apple-touch-icon-180.png'));
await renderSvgToPng(iconSvg, 192, path.join(iconsDir, 'icon-192.png'));
await renderSvgToPng(iconSvg, 512, path.join(iconsDir, 'icon-512.png'));
await renderSvgToPng(maskableSvg, 512, path.join(iconsDir, 'icon-maskable-512.png'));

await browser.close();
console.log('Generated PNG PWA icons in public/icons/');
