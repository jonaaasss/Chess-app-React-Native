// Screenshots the copy page at desktop and phone width and reports page errors
// and horizontal overflow (scrollWidth above the viewport width = a problem).
//   node .claude/skills/opening-maken/scripts/copy-shot.js /abs/path/page.html /abs/path/shot
// Writes shot-wide.png and shot-phone.png.
const path = require('path');
const { chromium } = require('playwright');
(async () => {
  const [page, prefix] = process.argv.slice(2);
  const b = await chromium.launch();
  for (const [w, name] of [[1100, 'wide'], [390, 'phone']]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto('file://' + path.resolve(page));
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${prefix}-${name}.png`, fullPage: false });
    const sw = await p.evaluate(() => document.documentElement.scrollWidth);
    console.log(name, 'width', w, 'scrollWidth', sw, 'errors', errs.join('; ') || 'none');
  }
  await b.close();
})();
