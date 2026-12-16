// Unlike a raw RFB greeting test, this uses the actual dashboard iframe,
// noVNC's URL construction, password form, and full framebuffer connection.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  assert.ok(process.env.VNC_PASSWORD, 'VNC_PASSWORD is required');
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
  });
  try {
    const page = await browser.newPage();
    const urls = [];
    page.on('websocket', socket => urls.push(socket.url()));
    const origin = process.env.CONSOLE_ORIGIN || 'http://127.0.0.1:6080';
    await page.goto(origin);
    await page.getByRole('button', { name: 'Open desktop' }).click();
    const frame = page.frameLocator('iframe[title="Chrome VNC"]');
    await frame.locator('#noVNC_password_input').fill(process.env.VNC_PASSWORD);
    await frame.locator('#noVNC_credentials_button').click();
    await frame.locator('html.noVNC_connected').waitFor({ timeout: 20000 });
    assert.ok(urls.length > 0);
    assert.ok(urls.every(url => new URL(url).pathname === '/novnc/websockify'), `Unexpected VNC paths: ${urls.join(', ')}`);
    assert.ok(await frame.locator('#noVNC_container canvas').isVisible());
    console.log('PASS: dashboard iframe → canonical WebSocket → VNC password authentication → visible framebuffer.');
    await page.getByRole('button', { name: 'Tutup viewer' }).click();
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error.message); process.exit(1); });
