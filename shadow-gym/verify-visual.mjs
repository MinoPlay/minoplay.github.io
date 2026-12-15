import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';

const root = process.cwd();
const out = 'shadow-gym/verification';
fs.mkdirSync(out, { recursive: true });
const mime = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.webp':'image/webp', '.svg':'image/svg+xml', '.json':'application/json', '.webmanifest':'application/manifest+json' };
const server = createServer((req, res) => {
  let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store' });
    res.end(data);
  });
});
await new Promise(resolve => server.listen(4173, '127.0.0.1', resolve));

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
page.on('pageerror', e => console.error('PAGE_ERROR:', e.message));
page.on('requestfailed', r => console.error('REQUEST_FAILED:', r.url(), r.failure()?.errorText));

const response = await page.goto('http://127.0.0.1:4173/shadow-gym/', { waitUntil: 'networkidle' });
if (!response || !response.ok()) throw new Error('Local deployed build failed to load');
const latestCss = await page.locator('style').allTextContents();
if (!latestCss.join('\\n').includes('Exercise sprite crops:')) throw new Error('Latest sprite CSS is missing from the built page');

const atlas = await page.evaluate(async () => {
  const img = new Image(); img.src = 'assets/exercise-atlas.webp'; await img.decode();
  return { width: img.naturalWidth, height: img.naturalHeight };
});
if (!atlas.width || !atlas.height) throw new Error('Exercise atlas did not load');
const navReport = await page.locator('.navsprite').evaluateAll(nodes => nodes.map(n => {
  const c=getComputedStyle(n); return { cls:n.className, image:c.backgroundImage, size:c.backgroundSize, position:c.backgroundPosition };
}));
const quickReport = await page.locator('.quick-sprite').evaluateAll(nodes => {
  const c=getComputedStyle(nodes[0]); return nodes.map(n => ({cls:n.className,image:getComputedStyle(n).backgroundImage,size:getComputedStyle(n).backgroundSize,position:getComputedStyle(n).backgroundPosition}));
});
const navUnique = new Set(navReport.map(x=>x.position)).size;
if(navReport.length!==5 || navReport.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 2400%') || navUnique!==5) throw new Error('Navigation atlas crop validation failed: '+JSON.stringify({navReport,navUnique}));
if(quickReport.length!==5 || quickReport.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 2400%') || new Set(quickReport.map(x=>x.position)).size!==5) throw new Error('Quick access atlas crop validation failed: '+JSON.stringify(quickReport));
await page.screenshot({path:out+'/home-navigation-mobile.png',fullPage:true});

const artworkGrid = await page.evaluate(async () => {
  const img = new Image(); img.src = 'assets/artwork-atlas.webp'; await img.decode();
  const cols = 8, rows = 12, cellW = img.naturalWidth / cols, cellH = img.naturalHeight / rows;
  const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1800;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#100b1b'; ctx.fillRect(0,0,canvas.width,canvas.height);
  for (let row=0; row<rows; row++) for (let col=0; col<cols; col++) {
    const x=col*150, y=row*150;
    ctx.drawImage(img,col*cellW,row*cellH,cellW,cellH,x,y,140,120);
    ctx.fillStyle='#fff'; ctx.font='18px sans-serif'; ctx.fillText(col+','+row,x+4,y+140);
  }
  return canvas.toDataURL('image/png').split(',')[1];
});
fs.writeFileSync(out + '/artwork-atlas-crops.png', Buffer.from(artworkGrid,'base64'));
const navGrid = await page.evaluate(async () => {
  const img = new Image(); img.src = 'assets/artwork-atlas.webp'; await img.decode();
  const canvas = document.createElement('canvas'); canvas.width=1280; canvas.height=1600;
  const ctx=canvas.getContext('2d'); ctx.imageSmoothingEnabled=false; ctx.fillStyle='#100b1b';ctx.fillRect(0,0,1280,1600);
  for(let row=0;row<8;row++)for(let col=0;col<4;col++){
    const x=col*320,y=row*200;
    ctx.drawImage(img,(col+4)*32,(row+8)*10,32,10,x,y,320,100);
    ctx.fillStyle='#fff';ctx.font='24px sans-serif';ctx.fillText('global '+(col+4)+','+(row+8),x+6,y+28);
    ctx.strokeStyle='#ff3030';ctx.lineWidth=2;ctx.strokeRect(x,y,319,199);
  }
  return canvas.toDataURL('image/png').split(',')[1];
});
fs.writeFileSync(out + '/navigation-atlas-crops.png',Buffer.from(navGrid,'base64'));


await page.locator('[data-nav="library"]').click();
await page.locator('.ex').first().waitFor();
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
await page.locator('.modalbg.open .exercise-sprite').waitFor();
await page.screenshot({ path: out + '/exercise-detail-mobile.png', fullPage: true });
await page.locator('.modalbg.open .close').click();

await page.locator('[data-nav="train"]').click();
await page.getByRole('button', { name: /BUILD WORKOUT/i }).click();
await page.locator('#blist .exercise-sprite').first().waitFor();
const builderSprites = await page.locator('#blist .exercise-sprite').count();
await page.screenshot({ path: out + '/workout-builder-mobile.png', fullPage: true });

console.log(JSON.stringify({ result: 'PASS', cards, uniqueCrops, atlas, builderSprites, screenshots: [out + '/home-navigation-mobile.png', out + '/library-mobile.png', out + '/exercise-detail-mobile.png', out + '/workout-builder-mobile.png'] }, null, 2));
await browser.close();
await new Promise(resolve => server.close(resolve));
