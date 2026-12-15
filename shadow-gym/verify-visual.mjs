import { chromium } from 'playwright';
import fs from 'node:fs';

const base = 'https://minoplay.github.io/shadow-gym/';
const out = 'shadow-gym/verification';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('pageerror', e => console.error('PAGE_ERROR:', e.message));

let ready = false;
for (let i = 0; i < 36; i++) {
  await page.goto(base + '?visual-check=' + Date.now(), { waitUntil: 'domcontentloaded' });
  const marker = await page.locator('style').allTextContents();
  if (marker.join('\\n').includes('Exercise sprite crops:')) { ready = true; break; }
  await page.waitForTimeout(5000);
}
if (!ready) throw new Error('Live site did not serve the latest sprite implementation.');

const atlas = await page.evaluate(async () => {
  const img = new Image(); img.src = 'assets/exercise-atlas.webp'; await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
});
if (!atlas.width || !atlas.height) throw new Error('Exercise atlas did not load.');

await page.locator('[data-nav="library"]').click();
await page.locator('.ex').first().waitFor();
const cards = await page.locator('.ex').count();
const cardReport = await page.locator('.ex .glyph').evaluateAll(nodes => nodes.map(n => {
  const s = getComputedStyle(n);
  return { hasSprite: n.hasAttribute('data-sprite'), image: s.backgroundImage, size: s.backgroundSize, position: s.backgroundPosition };
}));
const missing = cardReport.filter(x => !x.hasSprite || !x.image.includes('exercise-atlas.webp') || x.size !== '1000% 800%');
const uniqueCrops = new Set(cardReport.map(x => x.position)).size;
if (cards < 80 || missing.length) throw new Error('Exercise card sprite test failed: ' + JSON.stringify({ cards, missing: missing.length }));
await page.screenshot({ path: out + '/library-mobile.png', fullPage: true });

await page.locator('.ex').first().click();
await page.locator('.modalbg.open .exercise-sprite').waitFor();
await page.screenshot({ path: out + '/exercise-detail-mobile.png', fullPage: true });
await page.locator('.modalbg.open .close').click();

await page.locator('[data-nav="train"]').click();
await page.getByRole('button', { name: /BUILD WORKOUT/i }).click();
await page.locator('#blist .exercise-sprite').first().waitFor();
const builderSprites = await page.locator('#blist .exercise-sprite').count();
await page.screenshot({ path: out + '/workout-builder-mobile.png', fullPage: true });

console.log(JSON.stringify({ result: 'PASS', cards, uniqueCrops, atlas, builderSprites, screenshots: [out + '/library-mobile.png', out + '/exercise-detail-mobile.png', out + '/workout-builder-mobile.png'] }, null, 2));
await browser.close();
