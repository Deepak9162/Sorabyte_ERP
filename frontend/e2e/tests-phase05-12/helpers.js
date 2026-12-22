import process from 'node:process';
export async function login12(page) {
  const failures = [];
  const responses = [];
  page.on('requestfailed', request => { if (/auth\/login/.test(request.url())) failures.push(request.url() + ' ' + (request.failure()?.errorText || 'failed')); });
  page.on('response', response => { if (/auth\/login/.test(response.url())) responses.push(`${response.status()} ${response.url()}`); });
  await page.goto('/login');
  const emailInput = page.locator('input[type="email"]');
  await emailInput.waitFor({ state: 'visible', timeout: 12000 });
  await emailInput.fill(process.env.PHASE_05_12_TEST_ADMIN_EMAIL);
  await page.locator('input[type="password"]').fill(process.env.PHASE_05_12_TEST_ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign In Securely' }).click();
  await page.waitForTimeout(1500);
  if (!page.url().endsWith('/dashboard')) throw new Error('Test admin login failed: ' + (await page.locator('body').innerText()).slice(0, 800) + '; responses=' + responses.join(';') + '; failures=' + failures.join(';'));
}
export async function save12(page, name, width=1440, height=900) {
  const fs = await import('node:fs'); const path = await import('node:path');
  const dir = path.resolve(process.cwd(), 'screenshots', 'phase05-12'); fs.mkdirSync(dir,{recursive:true});
  await page.screenshot({path:path.join(dir,`${name}-${width}x${height}.png`),fullPage:true});
}
