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


const cropPreview = await page.evaluate(async () => {
  const img=new Image();img.src='assets/exercise-atlas.webp';await img.decode();
  const picks=[[3,1],[0,5],[7,1],[8,2],[3,3],[6,1],[0,2],[5,2]];
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=640;
  const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.fillStyle='#100b1b';ctx.fillRect(0,0,1024,640);
  picks.forEach(([col,row],i)=>{const x=(i%4)*256,y=Math.floor(i/4)*320;ctx.drawImage(img,col*32,(row+1)*26.625,32,20,x,y,256,160);ctx.fillStyle='#fff';ctx.font='20px sans-serif';ctx.fillText(col+','+row,x+4,y+22);});
  return canvas.toDataURL('image/png').split(',')[1];
});
fs.writeFileSync(out+'/exercise-sprite-crop-preview.png',Buffer.from(cropPreview,'base64'));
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
if(navReport.length!==5 || navReport.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 1200%') || navUnique!==5) throw new Error('Navigation atlas crop validation failed: '+JSON.stringify({navReport,navUnique}));
if(quickReport.length!==5 || quickReport.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 1200%') || new Set(quickReport.map(x=>x.position)).size!==5) throw new Error('Quick access atlas crop validation failed: '+JSON.stringify(quickReport));
await page.locator('[data-nav="library"]').click();
await page.locator('.ex').first().waitFor();
const cards = await page.locator('.ex').count();
const cardReport = await page.locator('.ex .glyph').evaluateAll(nodes => nodes.map(n => {
  const s = getComputedStyle(n);
  return { hasSprite: n.hasAttribute('data-sprite'), image: s.backgroundImage, size: s.backgroundSize, position: s.backgroundPosition };
}));
const missing = cardReport.filter(x => !x.hasSprite || !x.image.includes('exercise-atlas.webp') || x.size !== '1000% 887.5%');
const uniqueCrops = new Set(cardReport.map(x => x.position)).size;
if (cards < 80 || missing.length || uniqueCrops < 20) throw new Error('Exercise card sprite test failed: ' + JSON.stringify({ cards, missing: missing.length, uniqueCrops }));


await page.locator('.ex').first().click();
await page.locator('.modalbg.open .exercise-sprite').waitFor();

await page.locator('.modalbg.open .close').click();

await page.locator('[data-nav="train"]').click();
await page.getByRole('button', { name: /BUILD WORKOUT/i }).click();
await page.locator('#blist .exercise-sprite').first().waitFor();
const builderSprites = await page.locator('#blist .exercise-sprite').count();



const liveUrl='https://minoplay.github.io/shadow-gym/?verify='+Date.now();
let liveHtml='',liveStatus=0;
for(let attempt=0;attempt<36;attempt++){
  try{const response=await fetch(liveUrl,{cache:'no-store'});liveStatus=response.status;liveHtml=await response.text();if(response.ok&&liveHtml.includes('background-size:800% 1200%')&&liveHtml.includes('background-size:1000% 887.5%')&&liveHtml.includes('q-awards'))break;}catch{}
  await new Promise(resolve=>setTimeout(resolve,5000));
}
if(liveStatus!==200||!liveHtml.includes('background-size:800% 1200%')||!liveHtml.includes('background-size:1000% 887.5%')||!liveHtml.includes('q-awards'))throw new Error('Live Pages did not publish the corrected navigation atlas CSS within 3 minutes');
const livePage=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
const liveResponse=await livePage.goto(liveUrl,{waitUntil:'networkidle'});
if(!liveResponse||!liveResponse.ok())throw new Error('Live GitHub Pages failed to load');
const liveNav=await livePage.locator('.navsprite').evaluateAll(nodes=>nodes.map(n=>{const c=getComputedStyle(n);return {cls:n.className,image:c.backgroundImage,size:c.backgroundSize,position:c.backgroundPosition}}));
const liveQuick=await livePage.locator('.quick-sprite').evaluateAll(nodes=>nodes.map(n=>{const c=getComputedStyle(n);return {cls:n.className,image:c.backgroundImage,size:c.backgroundSize,position:c.backgroundPosition}}));
if(liveNav.length!==5||liveNav.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 1200%')||new Set(liveNav.map(x=>x.position)).size!==5)throw new Error('Live navigation sprites failed: '+JSON.stringify(liveNav));
if(liveQuick.length!==5||liveQuick.some(x=>!x.image.includes('artwork-atlas.webp')||x.size!=='800% 1200%')||new Set(liveQuick.map(x=>x.position)).size!==5)throw new Error('Live quick access sprites failed: '+JSON.stringify(liveQuick));
await livePage.screenshot({path:out+'/live-home-navigation-mobile.png',fullPage:false});
await livePage.locator('[data-nav="library"]').click();
await livePage.locator('.ex').first().waitFor();
const liveCards=await livePage.locator('.ex .glyph').count();
const liveCardReport=await livePage.locator('.ex .glyph').evaluateAll(nodes=>nodes.map(n=>({sprite:n.hasAttribute('data-sprite'),image:getComputedStyle(n).backgroundImage,size:getComputedStyle(n).backgroundSize,position:getComputedStyle(n).backgroundPosition})));
console.log('LIVE_CARD_STYLES',JSON.stringify(liveCardReport.slice(0,8)));
const liveMissing=liveCardReport.filter(x=>!x.sprite||!x.image.includes('exercise-atlas.webp')||x.size!=='1000% 887.5%').length;
const liveUniqueCrops=new Set(liveCardReport.map(x=>x.position)).size;
if(liveCards<80||liveMissing||liveUniqueCrops<20)throw new Error('Live exercise library sprite validation failed: '+JSON.stringify({liveCards,liveMissing,liveUniqueCrops}));
await livePage.screenshot({path:out+'/live-library-mobile.png',fullPage:false});
await livePage.locator('.ex').first().click();
await livePage.locator('.modalbg.open .exercise-sprite').waitFor();
const liveDetailSprite=await livePage.locator('.modalbg.open .exercise-sprite').evaluate(n=>({image:getComputedStyle(n).backgroundImage,size:getComputedStyle(n).backgroundSize,position:getComputedStyle(n).backgroundPosition}));
if(!liveDetailSprite.image.includes('exercise-atlas.webp')||liveDetailSprite.size!=='1000% 887.5%')throw new Error('Live exercise detail sprite failed: '+JSON.stringify(liveDetailSprite));
await livePage.screenshot({path:out+'/live-exercise-detail-mobile.png',fullPage:false});
await livePage.locator('.modalbg.open .close').click();
await livePage.locator('[data-nav="train"]').click();
await livePage.getByRole('button',{name:/BUILD WORKOUT/i}).click();
await livePage.locator('#blist .exercise-sprite').first().waitFor();
const liveBuilderReport=await livePage.locator('#blist .exercise-sprite').evaluateAll(nodes=>nodes.map(n=>({image:getComputedStyle(n).backgroundImage,size:getComputedStyle(n).backgroundSize,position:getComputedStyle(n).backgroundPosition})));
if(!liveBuilderReport.length||liveBuilderReport.some(x=>!x.image.includes('exercise-atlas.webp')||x.size!=='1000% 887.5%'))throw new Error('Live builder sprite validation failed');
await livePage.screenshot({path:out+'/live-workout-builder-mobile.png',fullPage:false});
console.log(JSON.stringify({ result: 'PASS', cards, uniqueCrops, atlas, builderSprites, liveCards, liveNav, liveQuick, liveUrl, screenshots: [out + '/live-home-navigation-mobile.png', out + '/live-library-mobile.png', out + '/live-exercise-detail-mobile.png', out + '/live-workout-builder-mobile.png'] }, null, 2));
await browser.close();
await new Promise(resolve => server.close(resolve));
