/**
 * Capture all screenshots for AOV Bundle user guide
 * Usage: node .tools/capture-all.js [--page /route] [--dry-run]
 *
 * Connects to Chrome via CDP, navigates to each app page,
 * captures screenshots with optional red rectangle annotations.
 */

const { chromium } = require('playwright');
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const CDP_URL = 'http://localhost:9222';
const RED = '#E8364F';
const BASE_URL = 'https://admin.shopify.com/store/aovbundle1/apps/aov-bundle-upsell/embed';
const OUTPUT_DIR = path.join(__dirname, '..', 'public', 'images');

// ── Sketchy drawing primitives (from annotate.js) ──

function sketchyRect(box, opts = {}) {
  const pad = opts.padding || 6;
  const x = box.x - pad, y = box.y - pad;
  const w = box.width + pad * 2, h = box.height + pad * 2;
  const r = opts.borderRadius || 6;
  const sw = opts.strokeWidth || 2.5;
  const j = 1.2;

  const rng = (v, s) => v + Math.sin(s * 7.3 + v * 0.1) * j;
  const makePath = (seed) => {
    return `M ${rng(x+r,seed)},${rng(y,seed)}
      L ${rng(x+w-r,seed+1)},${rng(y,seed+1)}
      Q ${rng(x+w,seed+2)},${rng(y,seed+2)} ${rng(x+w,seed+3)},${rng(y+r,seed+3)}
      L ${rng(x+w,seed+4)},${rng(y+h-r,seed+4)}
      Q ${rng(x+w,seed+5)},${rng(y+h,seed+5)} ${rng(x+w-r,seed+6)},${rng(y+h,seed+6)}
      L ${rng(x+r,seed+7)},${rng(y+h,seed+7)}
      Q ${rng(x,seed+8)},${rng(y+h,seed+8)} ${rng(x,seed+9)},${rng(y+h-r,seed+9)}
      L ${rng(x,seed+10)},${rng(y+r,seed+10)}
      Q ${rng(x,seed+11)},${rng(y,seed+11)} ${rng(x+r,seed+12)},${rng(y,seed+12)} Z`;
  };

  return `
    <path d="${makePath(0)}" fill="none" stroke="${RED}" stroke-width="${sw}" opacity="0.35"/>
    <path d="${makePath(3.7)}" fill="none" stroke="${RED}" stroke-width="${sw}" opacity="0.8"/>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" ry="${r}"
      fill="${RED}" opacity="0.06"/>`;
}

function sketchyArrow(fromX, fromY, toX, toY, opts = {}) {
  const sw = opts.strokeWidth || 3;
  const dx = toX - fromX;
  const dy = toY - fromY;
  const len = Math.sqrt(dx * dx + dy * dy);
  const perpX = -dy / len;
  const perpY = dx / len;
  const curveAmount = len * 0.15 * (Math.random() > 0.5 ? 1 : -1);
  const cx = (fromX + toX) / 2 + perpX * curveAmount;
  const cy = (fromY + toY) / 2 + perpY * curveAmount;
  const angle = Math.atan2(toY - cy, toX - cx);
  const headLen = 12;
  const spread = Math.PI / 5;
  const a1x = toX - headLen * Math.cos(angle - spread) + (Math.random() - 0.5) * 2;
  const a1y = toY - headLen * Math.sin(angle - spread) + (Math.random() - 0.5) * 2;
  const a2x = toX - headLen * Math.cos(angle + spread) + (Math.random() - 0.5) * 2;
  const a2y = toY - headLen * Math.sin(angle + spread) + (Math.random() - 0.5) * 2;

  return `
    <path d="M ${fromX},${fromY} Q ${cx},${cy} ${toX},${toY}"
      fill="none" stroke="${RED}" stroke-width="${sw}" stroke-linecap="round" opacity="0.85"/>
    <line x1="${toX}" y1="${toY}" x2="${a1x}" y2="${a1y}"
      stroke="${RED}" stroke-width="${sw}" stroke-linecap="round" opacity="0.85"/>
    <line x1="${toX}" y1="${toY}" x2="${a2x}" y2="${a2y}"
      stroke="${RED}" stroke-width="${sw}" stroke-linecap="round" opacity="0.85"/>`;
}

function autoPick(box, imgW, imgH) {
  const spaceTop = box.y;
  const spaceBottom = imgH - (box.y + box.height);
  const spaceLeft = box.x;
  const spaceRight = imgW - (box.x + box.width);
  const max = Math.max(spaceTop, spaceBottom, spaceLeft, spaceRight);
  if (max === spaceTop && spaceRight > 100) return 'top-right';
  if (max === spaceTop) return 'top';
  if (max === spaceBottom && spaceRight > 100) return 'bottom-right';
  if (max === spaceBottom) return 'bottom';
  if (max === spaceRight) return 'right';
  return 'left';
}

function placeArrow(box, position, imgW, imgH) {
  const pad = 8;
  const arrowLen = 60;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  let arrowFrom, arrowTo;

  switch (position) {
    case 'top-right':
      arrowTo = { x: box.x + box.width + pad, y: box.y - pad };
      arrowFrom = { x: arrowTo.x + arrowLen, y: arrowTo.y - arrowLen };
      break;
    case 'top-left':
      arrowTo = { x: box.x - pad, y: box.y - pad };
      arrowFrom = { x: arrowTo.x - arrowLen, y: arrowTo.y - arrowLen };
      break;
    case 'bottom-right':
      arrowTo = { x: box.x + box.width + pad, y: box.y + box.height + pad };
      arrowFrom = { x: arrowTo.x + arrowLen, y: arrowTo.y + arrowLen };
      break;
    case 'bottom-left':
      arrowTo = { x: box.x - pad, y: box.y + box.height + pad };
      arrowFrom = { x: arrowTo.x - arrowLen, y: arrowTo.y + arrowLen };
      break;
    case 'left':
      arrowTo = { x: box.x - pad, y: cy };
      arrowFrom = { x: arrowTo.x - arrowLen - 20, y: cy - 15 };
      break;
    case 'right':
      arrowTo = { x: box.x + box.width + pad, y: cy };
      arrowFrom = { x: arrowTo.x + arrowLen + 20, y: cy - 15 };
      break;
    case 'top':
    default:
      arrowTo = { x: cx, y: box.y - pad };
      arrowFrom = { x: cx + 30, y: arrowTo.y - arrowLen };
      break;
    case 'bottom':
      arrowTo = { x: cx, y: box.y + box.height + pad };
      arrowFrom = { x: cx + 30, y: arrowTo.y + arrowLen };
      break;
  }

  // Clamp to bounds
  arrowFrom.x = Math.max(15, Math.min(arrowFrom.x, imgW - 15));
  arrowFrom.y = Math.max(15, Math.min(arrowFrom.y, imgH - 15));
  return { arrowFrom, arrowTo };
}

// ── Background with gradient ──

async function generateGradientBg(width, height) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="base" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1a1a2e"/>
        <stop offset="50%" stop-color="#16213e"/>
        <stop offset="100%" stop-color="#0f3460"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#base)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function addBackground(imageBuffer, opts = {}) {
  const { width, height } = await sharp(imageBuffer).metadata();
  const padX = opts.paddingX || 40;
  const padY = opts.paddingY || 30;
  const totalW = width + padX * 2;
  const totalH = height + padY * 2;
  const r = 12;

  const bgBuffer = await generateGradientBg(totalW, totalH);

  // Round corners on screenshot
  const mask = Buffer.from(
    `<svg width="${width}" height="${height}">
      <rect width="${width}" height="${height}" rx="${r}" ry="${r}" fill="white"/>
    </svg>`);
  const rounded = await sharp(imageBuffer)
    .composite([{ input: await sharp(mask).png().toBuffer(), blend: 'dest-in' }])
    .png()
    .toBuffer();

  // Shadow
  const shadowSvg = Buffer.from(
    `<svg width="${totalW}" height="${totalH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="s" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="4" stdDeviation="12" flood-color="rgba(0,0,0,0.3)" flood-opacity="1"/>
        </filter>
      </defs>
      <rect x="${padX}" y="${padY}" width="${width}" height="${height}"
        rx="${r}" ry="${r}" fill="white" fill-opacity="0.1" filter="url(#s)"/>
    </svg>`);
  const shadowLayer = await sharp(shadowSvg).png().toBuffer();

  return sharp(bgBuffer)
    .composite([
      { input: shadowLayer, top: 0, left: 0 },
      { input: rounded, top: padY, left: padX },
    ])
    .png()
    .toBuffer();
}

// ── Annotation overlay ──

async function annotateScreenshot(screenshotBuffer, box) {
  const { width, height } = await sharp(screenshotBuffer).metadata();
  const position = autoPick(box, width, height);
  const { arrowFrom, arrowTo } = placeArrow(box, position, width, height);

  const svgParts = [
    sketchyRect(box),
    sketchyArrow(arrowFrom.x, arrowFrom.y, arrowTo.x, arrowTo.y),
  ];

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svgParts.join('\n')}</svg>`;

  return sharp(screenshotBuffer)
    .composite([{ input: Buffer.from(svg), top: 0, left: 0 }])
    .png()
    .toBuffer();
}

// ── Find element in page or iframe ──
// Supports Playwright-specific selectors like :has-text() via locator API

async function findElement(page, selector) {
  // Map common nav selectors to precise selectors using href
  const navMap = {
    "nav a:has-text('Offers')": 'a[href*="/embed/offers"]',
    "nav a:has-text('Offer')": 'a[href*="/embed/offers"]',
    "nav a:has-text('Analytics')": 'a[href*="/embed/analytics"]',
    "nav a:has-text('Free gift')": 'a[href*="/embed/free-gift"]',
    "nav a:has-text('Widget display')": 'a[href*="/embed/design"]',
    "nav a:has-text('Dev zone')": 'a[href*="/embed/refer-cart-drawer"]', // Dev zone is not in nav, use nearby item
    "nav a:has-text('Cart drawer')": 'a[href*="/embed/refer-cart-drawer"]',
  };

  const mappedSelector = navMap[selector] || selector;

  // Try CSS selector first on main page (most reliable)
  try {
    let el = await page.$(mappedSelector);
    if (el) return { el, frame: page };
  } catch (e) {}

  // Try CSS in iframes
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    try {
      const el = await frame.$(mappedSelector);
      if (el) return { el, frame };
    } catch (e) {}
  }

  // Fall back to locator for Playwright-specific selectors (:has-text, text=, >>)
  try {
    const locator = page.locator(mappedSelector).first();
    const el = await locator.elementHandle({ timeout: 3000 });
    if (el) return { el, frame: page };
  } catch (e) {}

  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    try {
      const locator = frame.locator(mappedSelector).first();
      const el = await locator.elementHandle({ timeout: 3000 });
      if (el) return { el, frame };
    } catch (e) {}
  }
  return null;
}

// ── Navigate to app page ──

async function navigateToAppPage(page, route) {
  const url = route === '/' ? BASE_URL : BASE_URL + route;

  // Check if we're already on the right page
  const currentUrl = page.url();
  if (currentUrl.includes(route) && route !== '/') {
    // Already on the page, just wait a moment
    await new Promise(r => setTimeout(r, 1000));
    return;
  }

  // Navigate to the Shopify admin page with the app route
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForLoadState('networkidle').catch(() => {});

  // Extra wait for iframe content to load
  await new Promise(r => setTimeout(r, 5000));
}

// ── Main capture loop ──

async function main() {
  const args = process.argv.slice(2);
  const filterPage = args.find(a => a.startsWith('--page='))?.split('=')[1];
  const filterImg = args.find(a => a.startsWith('--img='))?.split('=')[1];
  const dryRun = args.includes('--dry-run');
  const noBackground = args.includes('--no-bg');
  const startFrom = parseInt(args.find(a => a.startsWith('--start='))?.split('=')[1] || '0');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'screenshot-manifest.json'), 'utf-8'));

  // Filter
  let screenshots = manifest;
  if (filterPage) {
    screenshots = screenshots.filter(s => s.page === filterPage);
  }
  if (filterImg) {
    screenshots = screenshots.filter(s => s.imgPath.includes(filterImg));
  }

  // Group by page for efficient navigation
  const byPage = {};
  for (const s of screenshots) {
    const key = s.page || '/';
    if (!byPage[key]) byPage[key] = [];
    byPage[key].push(s);
  }

  console.log(`Total screenshots: ${screenshots.length} across ${Object.keys(byPage).length} pages`);

  if (dryRun) {
    for (const [page, items] of Object.entries(byPage)) {
      console.log(`\n${page}:`);
      for (const item of items) {
        console.log(`  ${item.imgPath} ${item.annotate === 'yes' ? '[ANNOTATE: ' + item.element + ']' : ''}`);
      }
    }
    return;
  }

  // Connect to browser
  const browser = await chromium.connectOverCDP(CDP_URL);
  const ctx = browser.contexts()[0];
  const page = ctx.pages()[0];

  // Get device pixel ratio for coordinate scaling
  const dpr = await page.evaluate(() => window.devicePixelRatio) || 1;
  console.log(`Device pixel ratio: ${dpr}`);

  let completed = 0;
  let failed = 0;
  let skipped = 0;

  // Define page order for logical navigation
  const pageOrder = [
    '/', '/offers', '/offers/type',
    '/offers/create/volume_discount', '/offers/create/fbt',
    '/offers/create/mix_match_bundle', '/offers/create/bundle_builder',
    '/offers/create/product_fixed_bundle',
    '/free-gift', '/analytics',
    '/design', '/design/vlt', '/design/fbt', '/design/mmb', '/design/bb', '/design/cpl',
    '/dev_zone'
  ];

  // Sort pages by order
  const sortedPages = Object.keys(byPage).sort((a, b) => {
    const ia = pageOrder.indexOf(a);
    const ib = pageOrder.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  let totalIdx = 0;

  for (const route of sortedPages) {
    const items = byPage[route];
    if (!route || route === 'unknown') {
      console.log(`\nSkipping ${items.length} screenshots with no route`);
      skipped += items.length;
      totalIdx += items.length;
      continue;
    }

    console.log(`\n── Navigating to ${route} (${items.length} screenshots) ──`);

    try {
      await navigateToAppPage(page, route);
    } catch (e) {
      console.error(`  FAILED to navigate to ${route}: ${e.message}`);
      failed += items.length;
      totalIdx += items.length;
      continue;
    }

    // Wait extra for content to fully render
    await new Promise(r => setTimeout(r, 2000));

    for (const item of items) {
      totalIdx++;
      if (totalIdx <= startFrom) {
        skipped++;
        continue;
      }

      const outputPath = path.join(OUTPUT_DIR, item.imgPath.replace('/images/', ''));
      const outputDir = path.dirname(outputPath);

      // Ensure output directory exists
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      try {
        // Take screenshot
        let screenshotBuffer = await page.screenshot({ fullPage: false });

        // If annotate=yes and we have a selector, add annotation
        if (item.annotate === 'yes' && item.element) {
          const found = await findElement(page, item.element);
          if (found) {
            const cssBox = await found.el.boundingBox();
            if (cssBox) {
              // Scale CSS coordinates to screenshot pixel coordinates
              const box = {
                x: cssBox.x * dpr,
                y: cssBox.y * dpr,
                width: cssBox.width * dpr,
                height: cssBox.height * dpr,
              };
              screenshotBuffer = await annotateScreenshot(screenshotBuffer, box);
              console.log(`  ✓ [${totalIdx}/${screenshots.length}] ${item.imgPath} (annotated: ${item.element})`);
            } else {
              console.log(`  ⚠ [${totalIdx}/${screenshots.length}] ${item.imgPath} (element has no box: ${item.element})`);
            }
          } else {
            console.log(`  ⚠ [${totalIdx}/${screenshots.length}] ${item.imgPath} (selector not found: ${item.element})`);
          }
        } else {
          console.log(`  ✓ [${totalIdx}/${screenshots.length}] ${item.imgPath}`);
        }

        // Add background treatment
        if (!noBackground) {
          screenshotBuffer = await addBackground(screenshotBuffer);
        }

        // Save
        await sharp(screenshotBuffer).toFile(outputPath);
        completed++;

      } catch (e) {
        console.error(`  ✗ [${totalIdx}/${screenshots.length}] ${item.imgPath}: ${e.message}`);
        failed++;
      }
    }
  }

  console.log(`\n═══ Done ═══`);
  console.log(`Completed: ${completed}, Failed: ${failed}, Skipped: ${skipped}`);
  process.exit(0);
}

main().catch(e => {
  console.error('Fatal:', e.message);
  process.exit(1);
});
