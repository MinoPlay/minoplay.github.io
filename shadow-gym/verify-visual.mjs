import { chromium } from 'playwright';
import fs from 'node:fs';

const base = 'https://minoplay.github.io/shadow-gym/';
const out = 'shadow-gym/verification';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.setDefaultNavigationTimeout(60000);
page.on('pageerror', e => console.error('PAGE_ERROR:', e.message));
page.on('requestfailed', r => console.error('REQUEST_FAILED:', r.url(), r.failure()?.errorText));

const response = await page.goto(base + '?visual-check=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 });
if (!response || !response.ok()) throw new Error('Live page returned ' + (response?.status() ?? 'no response'));
await page.locator('.nav').waitFor({ timeout: 15000 });
const latestCss = await page.locator('style').allTextContents();
if (!latestCss.join('\\n').includes('Exercise sprite crops:')) throw new Error('Live page is not serving the latest sprite CSS. Refresh deployment before screenshotting.');

const atlas = await page.evaluate(async () => {
  const img = new Image(); img.src = 'assets/exercise-atlas.webp'; await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
});
if (!atlas.width || !atlas.height) throw new Error('Exercise atlas did not load.');

await page.locator('[data-nav="library"]').click();
await page.locator('.ex').first().waitFor({ timeout: 15000 });
const cards = await page.locator('.ex').count();
const cardReport = await page.locator('.ex .glyph').evaluateAll(nodes => nodes.map(n => {
  const s = getComputedStyle(n);
  return { hasSprite: n.hasAttribute('data-sprite'), image: s.backgroundImage, size: s.backgroundSize, position: s.backgroundPosition };
}));
const missing = cardReport.filter(x => !x.hasSprite || !x.image.includes('exercise-atlas.webp') || x.size !== '1000% 800%');
const uniqueCrops = new Set(cardReport.map(x => x.position)).size;
if (cards < 80 || missing.length || uniqueCrops < 20) throw new Error('Exercise card sprite test failed: ' + JSON.stringify({ cards, missing: missing.length, uniqueCrops }));
await page.screenshot({ path: out + '/library-mobile.png', fullPage: true });

await page.locator('.ex').first().click();
await page.locator('.modalbg.open .exercise-sprite').waitFor({ timeout: 10000 });
await page.screenshot({ path: out + '/exercise-detail-mobile.png', fullPage: true });
await page.locator('.modalbg.open .close').click();

await page.locator('[data-nav="train"]').click();
await page.getByRole('button', { name: /BUILD WORKOUT/i }).click();
await page.locator('#blist .exercise-sprite').first().waitFor({ timeout: 10000 });
const builderSprites = await page.locator('#blist .exercise-sprite').count();
await page.screenshot({ path: out + '/workout-builder-mobile.png', fullPage: true });

console.log(JSON.stringify({ result: 'PASS', cards, uniqueCrops, atlas, builderSprites, screenshots: [out + '/library-mobile.png', out + '/exercise-detail-mobile.png', out + '/workout-builder-mobile.png'] }, null, 2));
await browser.close();
