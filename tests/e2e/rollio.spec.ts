import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import * as XLSX from 'xlsx';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = path.join(process.cwd(), 'test-results', 'ui-audit-p3');
const FIXTURE_DIR = path.join(process.cwd(), 'test-results', 'fixtures');
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'version.json'), 'utf8')).version as string;
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
fs.mkdirSync(FIXTURE_DIR, { recursive: true });

function createSynthetic65StudentXlsx(): string {
  const rows: unknown[][] = [['Roll No', 'Student Name', 'Register Number', 'Department']];
  for (let i = 1; i <= 63; i += 1) {
    const roll = String(i).padStart(2, '0');
    const name =
      i === 4
        ? 'Sathya sri'
        : i === 10
          ? 'Raskshan'
          : i === 14
            ? 'Mohanapriya'
            : i === 15
              ? 'Mayakrishnan'
              : i === 23
                ? 'கார்த்திகேயன் (23)'
                : i === 34
                  ? 'KARTHIKEYAN'
                  : i === 35
                    ? 'Nithish'
                    : i === 43
                      ? 'Kirushanth'
                      : `Synthetic Student ${roll}`;
    rows.push([roll, name, `24SYN${String(i).padStart(3, '0')}`, 'AIML']);
  }
  rows.push(['L01', 'Abrnna', '24SYNL01', 'AIML']);
  rows.push(['L02', 'Dinesh Lateral', '24SYNL02', 'AIML']);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Overview'], ['Use Roster_65']]), 'Overview');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Roster_65');
  const outPath = path.join(FIXTURE_DIR, 'synthetic-65-p3.xlsx');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
  fs.writeFileSync(outPath, buf);
  return outPath;
}

test.describe('Rollio Phase 3 — Dual-Mode Formatter, Unified State, Offline & Accessibility', () => {
  test('Scenarios 1–10 (Web), WCAG AA, responsive viewports & UI audit screenshots', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    page.on('popup', (popup) => {
      void popup.close().catch(() => {});
    });
    const xlsxPath = createSynthetic65StudentXlsx();

    const dismissToast = async () => {
      const btn = page.getByRole('button', { name: 'Dismiss notification' });
      if (await btn.isVisible()) await btn.click();
    };

    await page.setViewportSize({ width: 390, height: 844 });
    const loadStart = Date.now();
    await page.goto('/');
    await expect(page.getByText('Attendance, simplified.')).toBeVisible();
    const initialLoadMs = Date.now() - loadStart;

    // Skip onboarding -> New formatter-first Home Screen
    await page.getByRole('button', { name: 'Get Started' }).click();
    await expect(page.getByRole('heading', { name: 'Create attendance' })).toBeVisible();
    await expect(page.getByTestId('home-tap-mode-card')).toBeVisible();
    await expect(page.getByTestId('home-quick-formatter-card')).toBeVisible();
    await page.waitForTimeout(220);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-home.png') });

    // Scenario 2 & Scenario 10: Quick Formatter WITHOUT any class or account
    const scenario2Start = Date.now();
    await page.getByTestId('home-quick-formatter-card').click();
    await expect(page.getByTestId('manual-entry-panel')).toBeVisible();

    await page.getByTestId('manual-class-name-input').fill('II AIML');
    await page.getByTestId('attendance-day-order-select').selectOption('4');
    await page.getByTestId('manual-total-on-roll').fill('65');

    const nineAbsenteesText = [
      '4 Sathya sri',
      '10 Raskshan',
      '14 Mohanapriya',
      '15 Mayakrishnan',
      '23 AKARSHANA',
      '34 KARTHIKEYAN',
      '35 Nithish',
      '43 Kirushanth',
      'L01 Abrnna',
    ].join('\n');

    await page.getByTestId('manual-absentees-input').fill(nineAbsenteesText);
    await expect(page.getByTestId('count-on-roll')).toHaveText('65');
    await expect(page.getByTestId('count-present')).toHaveText('56');
    await expect(page.getByTestId('count-absent')).toHaveText('9');
    await expect(page.getByTestId('count-od')).toHaveText('0');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-manual-entry.png') });

    await page.getByTestId('review-attendance-mobile').click();
    await expect(page.getByTestId('whatsapp-preview')).toBeVisible();
    const manualPreviewText = await page.getByTestId('whatsapp-preview').innerText();
    expect(manualPreviewText).toContain('Class : II AIML');
    expect(manualPreviewText).toContain('Even Sem');
    expect(manualPreviewText).toContain('Day order: 4');
    expect(manualPreviewText).toContain('No on Roll: 65');
    expect(manualPreviewText).toContain('No of Present: 56');
    expect(manualPreviewText).toContain('No of Absentees: 9');
    expect(manualPreviewText).toContain('L01 Abrnna');
    expect(manualPreviewText).toContain('Roll no. of OD students:\nNil');

    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-message-preview.png') });

    await page.getByTestId('copy-message-btn').click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copiedManual = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedManual.replace(/\r\n/g, '\n')).toBe(manualPreviewText);

    // Save optional personal report without touching class rosters
    await page.getByTestId('save-attendance-btn').click();
    await expect(
      page.getByText('Saved to personal reports. Individual student percentages unchanged.'),
    ).toBeVisible();

    // Share trigger -> shows non-misleading share interface note
    await page.getByTestId('save-and-share-btn').scrollIntoViewIfNeeded();
    await page.getByTestId('save-and-share-btn').click();
    await page.bringToFront();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-whatsapp-share-interface.png') });
    await page.getByRole('button', { name: 'Close dialog' }).click();
    const scenario2Ms = Date.now() - scenario2Start;

    // Scenario 6 & 7: Invalid input detection + All present ("Nil") check
    await page.getByTestId('manual-absentees-input').fill('4, 04, @@@, 10');
    await page.getByTestId('manual-od-input').fill('10');
    await expect(page.getByTestId('manual-absent-errors')).toBeVisible();
    await expect(page.getByTestId('manual-overlap-alert')).toBeVisible();
    await page.getByRole('button', { name: 'Keep Absent' }).click();
    await expect(page.getByTestId('manual-overlap-alert')).toBeHidden();

    await page.getByTestId('manual-absentees-input').fill('');
    await page.getByTestId('manual-od-input').fill('');
    await expect(page.getByTestId('count-present')).toHaveText('65');
    await page.getByTestId('review-attendance-mobile').click();
    const allPresentPreview = await page.getByTestId('whatsapp-preview').innerText();
    expect(allPresentPreview).toContain('Roll no. of Absentees:\n\nNil');
    expect(allPresentPreview).toContain('Roll no. of OD students:\nNil');
    await page.getByRole('button', { name: 'Close dialog' }).click();

    // Scenario 1: Create class with 65 students and verify Tap Roll Numbers
    await page.getByRole('link', { name: 'Home' }).click();
    await page.getByRole('button', { name: 'Create Class' }).click();
    await page.getByLabel(/Class Name/i).fill('II AIML (Synthetic)');
    await page.getByRole('button', { name: 'Create & Add Students' }).click();
    await expect(page).toHaveURL(/\/classes\//);

    await page.getByRole('button', { name: 'Import CSV / Excel / Paste' }).click();
    await page.getByRole('button', { name: 'CSV / Excel Upload' }).click();
    await page.locator('input[type="file"]').setInputFiles(xlsxPath);
    await page.locator('#excel-sheet-select').selectOption('Roster_65');
    await expect(page.getByText('65 ready to import')).toBeVisible();
    await page.getByRole('button', { name: /Import 65 Students/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    // Scenario 1 & 4: Open Tap Roll Numbers, measure tap latency, verify 9 absentees
    await page.goto('/');
    await page.getByTestId('home-tap-mode-card').click();
    await expect(page.getByTestId('roll-grid')).toBeVisible();
    await expect(page.getByTestId('count-on-roll')).toHaveText('65');

    const comfortBox = await page.getByTestId('roll-tile-01').boundingBox();
    expect(comfortBox).not.toBeNull();
    expect(comfortBox!.width).toBeGreaterThanOrEqual(44);
    expect(comfortBox!.height).toBeGreaterThanOrEqual(44);

    const tapLatencyMs = await page.evaluate(async () => {
      const tile = document.querySelector('[data-testid="roll-tile-04"]') as HTMLButtonElement;
      const start = performance.now();
      tile.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - start;
    });
    expect(tapLatencyMs).toBeLessThan(100);

    for (const roll of ['10', '14', '15', '23', '34', '35', '43', 'L01']) {
      await page.getByTestId(`roll-tile-${roll}`).click();
    }
    await expect(page.getByTestId('count-present')).toHaveText('56');
    await expect(page.getByTestId('count-absent')).toHaveText('9');
    await dismissToast();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-tap-mode.png') });

    // Scenario 5: Long-press student 25 (details without changing attendance) + 2 OD markings
    const tile25 = page.getByTestId('roll-tile-25');
    const box25 = await tile25.boundingBox();
    if (box25) {
      await page.mouse.move(box25.x + box25.width / 2, box25.y + box25.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(540);
      await page.mouse.up();
    }
    await expect(page.getByTestId('student-details-sheet')).toBeVisible();
    await expect(tile25).toHaveAttribute('data-status', 'PRESENT');
    await page.waitForTimeout(160);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-student-details.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('student-details-sheet')).toBeHidden();

    // Mark 2 OD students while keeping 9 absentees
    await page.getByTestId('mode-od').click();
    await page.getByTestId('roll-tile-05').click();
    await page.getByTestId('roll-tile-06').click();
    await expect(page.getByTestId('count-present')).toHaveText('54');
    await expect(page.getByTestId('count-absent')).toHaveText('9');
    await expect(page.getByTestId('count-od')).toHaveText('2');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-od-marking.png') });

    // Scenario 3 & 4: Mode switching preserves 9 absentees + 2 OD, autocomplete adds L02, switch back reflects L02
    await page.getByTestId('tab-manual-mode').click();
    await expect(page.getByTestId('manual-entry-panel')).toBeVisible();
    await expect(page.getByTestId('manual-absent-chips')).toContainText('Sathya sri');
    await expect(page.getByTestId('manual-absent-chips')).toContainText('L01');
    await expect(page.getByTestId('manual-absent-chips')).toContainText('Abrnna');
    await expect(page.getByTestId('manual-od-chips')).toContainText('05');
    await expect(page.getByTestId('manual-od-chips')).toContainText('06');

    // Clear and test Scenario 3 ("4, 10, 14, L01") + autocomplete typing "L0"
    await page.getByTestId('manual-absentees-input').fill('4, 10, 14, L01, L0');
    await expect(page.getByTestId('manual-absent-suggestions')).toBeVisible();
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-manual-roster-autocomplete.png') });
    await page.getByTestId('manual-absent-suggestions').getByRole('button', { name: /L02/i }).click();

    await page.getByTestId('tab-tap-mode').click();
    await expect(page.getByTestId('roll-tile-04')).toHaveAttribute('data-status', 'ABSENT');
    await expect(page.getByTestId('roll-tile-10')).toHaveAttribute('data-status', 'ABSENT');
    await expect(page.getByTestId('roll-tile-14')).toHaveAttribute('data-status', 'ABSENT');
    await expect(page.getByTestId('roll-tile-L01')).toHaveAttribute('data-status', 'ABSENT');
    await expect(page.getByTestId('roll-tile-L02')).toHaveAttribute('data-status', 'ABSENT');

    // Scenario 8: Offline functionality (reload offline, verify draft recovery & offline save)
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('roll-grid')).toBeVisible();
    await expect(page.getByTestId('roll-tile-L02')).toHaveAttribute('data-status', 'ABSENT');

    const saveStart = Date.now();
    await page.getByTestId('review-attendance-mobile').click();
    await page.getByTestId('save-attendance-btn').click();
    await expect(page.getByText('Attendance saved to Records.')).toBeVisible();
    const saveLatencyMs = Date.now() - saveStart;
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await context.setOffline(false);

    // Scenario 10: Records page (Class Sessions + Quick Reports tabs)
    await page.getByRole('link', { name: 'Records' }).click();
    await expect(page.getByRole('heading', { name: 'Attendance Records' })).toBeVisible();
    await page.waitForTimeout(180);
    await dismissToast();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-records.png') });

    await page.getByTestId('records-tab-quick').click();
    await expect(page.getByText('II AIML')).toBeVisible();

    // Settings, Local-First Guard, Software Update, Download Page, WCAG AA Light & Dark Mode
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByTestId('local-first-mode-card')).toBeVisible();
    const axeLight = await new AxeBuilder({ page }).analyze();
    expect(axeLight.violations, JSON.stringify(axeLight.violations)).toEqual([]);

    // Settings -> Software Update (mock GitHub Releases latest endpoint returning clean v1.0.0 up-to-date)
    await page.route('https://api.github.com/repos/yadavkumaran/Rollio/releases/latest', (route) =>
      route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Not Found' }),
      }),
    );
    await page.getByTestId('settings-software-update-link').click();
    await expect(page.getByRole('heading', { name: 'Software Update' })).toBeVisible();
    await expect(page.getByText(`Rollio ${APP_VERSION}`)).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '12-software-update.png') });
    const axeUpdate = await new AxeBuilder({ page }).analyze();
    expect(axeUpdate.violations, JSON.stringify(axeUpdate.violations)).toEqual([]);

    // Settings -> Download Android App page (/download)
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByTestId('settings-download-android-link').click();
    await expect(page.getByRole('heading', { name: 'Download Rollio' })).toBeVisible();
    await expect(page.getByTestId('download-android-apk-btn')).toBeVisible();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '13-download-page.png') });
    const axeDownload = await new AxeBuilder({ page }).analyze();
    expect(axeDownload.violations, JSON.stringify(axeDownload.violations)).toEqual([]);

    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'dark', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('link', { name: 'Attendance' }).click();
    await expect(page.getByTestId('roll-grid')).toBeVisible();
    await page.waitForTimeout(180);
    await dismissToast();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '10-dark-mode.png') });

    const axeDark = await new AxeBuilder({ page }).analyze();
    expect(axeDark.violations, JSON.stringify(axeDark.violations)).toEqual([]);

    // Reset to light & verify all viewports have zero horizontal overflow
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'light', exact: true }).click();
    await page.getByRole('link', { name: 'Attendance' }).click();

    const viewports = [
      { width: 320, height: 640 },
      { width: 360, height: 800 },
      { width: 390, height: 844 },
      { width: 412, height: 915 },
      { width: 430, height: 932 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ];
    for (const vp of viewports) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(50);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Horizontal overflow at ${vp.width}x${vp.height}`).toBe(false);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '14-desktop-layout.png') });

    // Verify PWA service worker active
    const swActive = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((r) => setTimeout(() => r(null), 5000)),
      ]);
      return Boolean(reg?.active);
    });
    expect(swActive).toBe(true);

    console.log(
      `P3_METRICS: initialLoadMs=${initialLoadMs} tapLatencyMs=${tapLatencyMs.toFixed(2)} saveLatencyMs=${saveLatencyMs} scenario2Ms=${scenario2Ms}`,
    );
  });

  test('Imports Register No + Name Excel without full register clutter, supports long-press details, search, and short-roll WhatsApp reports', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      try {
        localStorage.removeItem('rollio:sw-dismissed');
      } catch {
        // Ignore storage errors
      }
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Get Started' }).click();

    // Create class II AM
    await page.getByRole('button', { name: 'Create Class' }).click();
    await page.getByLabel(/Class Name/i).fill('II AM');
    await page.getByRole('button', { name: 'Create & Add Students' }).click();
    await expect(page).toHaveURL(/\/classes\//);

    // Import Excel with ONLY Register No and Name of the Student
    await page.getByRole('button', { name: 'Import CSV / Excel / Paste' }).click();
    await page.getByRole('button', { name: 'CSV / Excel Upload' }).click();

    const rows: unknown[][] = [['Register No', 'Name of the Student']];
    for (let i = 1; i <= 61; i += 1) {
      const reg = `25AM${String(i).padStart(3, '0')}`;
      const name =
        i === 4
          ? 'Sathya sri'
          : i === 10
            ? 'Raskshan'
            : i === 12
              ? 'Priya D'
              : i === 14
                ? 'Mohanapriya'
                : `Student ${i}`;
      rows.push([reg, name]);
    }
    rows.push(['25AML01', 'Abrnna']);
    rows.push(['25AML02', 'Kiran Lateral']);
    rows.push(['25AML03', 'Deepak Lateral']);
    rows.push(['25AML04', 'Nandhini Lateral']);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Students');
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    await page.locator('input[type="file"]').setInputFiles({
      name: 'ii-am-roster.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer,
    });

    await expect(page.getByText('65 ready to import')).toBeVisible();
    await expect(page.getByText('25AM012').first()).toBeVisible();
    await page.getByRole('button', { name: /Import 65 Students/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText(/65 active students/i)).toBeVisible();

    // Mark Attendance -> verify grid tiles show short roll numbers ONLY
    await page.getByRole('button', { name: 'Mark Attendance' }).click();
    await expect(page.getByTestId('roll-grid')).toBeVisible();
    const tile12 = page.getByTestId('roll-tile-12');
    await expect(tile12).toBeVisible();
    expect(await tile12.textContent()).toBe('12');
    await expect(page.getByTestId('roll-tile-L01')).toBeVisible();
    await expect(page.getByTestId('roll-tile-L04')).toBeVisible();

    // Inspect Roll 12 details -> displays both Roll Number: 12 and Register Number: 25AM012
    await tile12.focus();
    await page.keyboard.press('i');
    const sheet = page.getByTestId('student-details-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText('Roll Number: 12');
    await expect(sheet).toContainText('Register Number: 25AM012');
    await page.getByRole('button', { name: 'Close student details' }).click();
    await expect(sheet).toBeHidden();

    // Tap absentees 4, 10, 14, L01 & switch to Manual Entry with full register number lookup check
    await page.getByTestId('roll-tile-4').click();
    await page.getByTestId('roll-tile-10').click();
    await page.getByTestId('roll-tile-14').click();
    await page.getByTestId('roll-tile-L01').click();

    await page.getByTestId('tab-manual-mode').click();
    await expect(page.getByTestId('manual-absentees-input')).toHaveValue('4, 10, 14, L01');

    // Type full register number 25AM012 in OD box -> resolves to Roll 12 Priya D without duplicating
    await page.getByTestId('manual-od-input').fill('25AM012');
    await expect(page.getByTestId('manual-od-chips')).toContainText('12');
    await expect(page.getByTestId('manual-od-chips')).toContainText('Priya D');

    // Open Review & verify WhatsApp college format uses short roll numbers
    await page.getByTestId('review-attendance-desktop').click();
    const preview = await page.getByTestId('whatsapp-preview').innerText();
    expect(preview).toContain('Roll no. of Absentees:\n\n4 Sathya sri\n10 Raskshan\n14 Mohanapriya\nL01 Abrnna');
    expect(preview).toContain('Roll no. of OD students:\n12 Priya D');
    await page.getByTestId('copy-message-btn').click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.replace(/\r\n/g, '\n')).toBe(preview);
  });
});
