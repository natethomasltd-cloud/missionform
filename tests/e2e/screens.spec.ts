import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Every main screen, as the person who uses it: it loads, shows what it should, passes an automated WCAG 2.1 AA
// scan with no serious or critical issues, and leaves a full-page screenshot for the MF-DES-001 visual review.
async function signIn(page: Page, who: string) {
  await page.goto('/sign-in');
  await page.getByRole('button', { name: `Continue as ${who}` }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
}
async function accessible(page: Page, name: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`), `${name}: accessibility`).toEqual([]);
}
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/visual/${name}-${test.info().project.name}.png`, fullPage: true });

const SCREENS: [string, string, string, RegExp][] = [
  ['Jordan', 'volunteer', '/?church=riverbend&view=volunteer', /Jordan/],
  ['Jordan', 'lesson', '/journey/60000000-0000-4000-8000-000000000001?church=riverbend&step=welcome', /./],
  ['Ben', 'leader', '/?church=riverbend&view=leader', /Where your people are/],
  ['Maria', 'mentor', '/?church=riverbend&view=mentor', /The people you walk with/],
  ['Dana', 'admin', '/?church=riverbend&view=admin', /Your church/],
  ['Dana', 'setup', '/setup?church=riverbend', /./],
  ['Dana', 'document', '/knowledge/30000000-0000-4000-8000-000000000001?church=riverbend', /How we welcome first-time guests/],
  ['Dana', 'studio', '/pathways/50000000-0000-4000-8000-000000000001?church=riverbend', /Greeter/],
];

for (const [who, name, path, heading] of SCREENS) {
  test(`${name} (${who})`, async ({ page }) => {
    await signIn(page, who);
    await page.goto(path);
    await expect(page.locator('main')).toContainText(heading);
    await expect(page.locator('text=Something went wrong')).toHaveCount(0);
    await accessible(page, name);
    await shot(page, name);
  });
}

test('sign-in page is accessible', async ({ page }) => {
  await page.goto('/sign-in');
  await accessible(page, 'sign-in');
  await shot(page, 'sign-in');
});

test('a leader invites someone and they see the invitation', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough for the flow');
  await signIn(page, 'Ben');
  await page.goto('/?church=riverbend&view=leader');
  const form = page.locator('#invite');
  await form.getByLabel('Person', { exact: true }).selectOption({ label: 'Sam Ito' });
  await form.locator('input[name=version]').first().check();
  await form.getByLabel('A personal word (they’ll see it on their invitation)').fill('We’d love to have you on the team.');
  await form.getByRole('button', { name: /Send invitation/ }).click();
  await expect(page.locator('.notice').first()).toContainText(/Invitation sent|already on/);
  await page.context().clearCookies();
  await signIn(page, 'Sam');
  await page.goto('/?church=riverbend&view=volunteer');
  await expect(page.locator('main')).toContainText('We’d love to have you on the team.');
});

test('long lists show six items and scroll for the rest (MF-D-34)', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'one run is enough');
  await signIn(page, 'Dana');
  await page.goto('/?church=riverbend&view=admin');
  for (const [name, ministry] of [[/^Adopt Church-wide/, null], [/^Adopt Safety/, 'First Impressions']] as const) {
    const form = page.locator('form', { has: page.getByRole('button', { name }) });
    if (!(await form.count())) continue;
    if (ministry) await form.locator('select').selectOption({ label: ministry });
    await form.getByRole('button', { name }).click();
    await page.waitForLoadState('networkidle');
  }
  const list = page.locator('#library .table-wrap');
  await expect(list).toHaveClass(/is-limited/);
  await expect(list).toHaveAttribute('data-more', /↓ \d+ more/);
  const visible = await list.evaluate((el) => { const b = el.getBoundingClientRect(); return [...el.querySelectorAll('tbody tr')].filter((r) => r.getBoundingClientRect().bottom <= b.bottom - 29).length; });
  expect(visible).toBe(6);
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(list).not.toHaveAttribute('data-more', /.+/);
  await accessible(page, 'admin with long lists');
});
