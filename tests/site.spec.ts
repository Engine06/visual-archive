import { test, expect, devices, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const origin = 'http://127.0.0.1:' + (process.env.ARCHIVE_TEST_PORT || '4332') + '/visual-archive/';
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);
}

const galleryPosition = (page: Page, section = 0) => page.locator('.exhibition').nth(section).evaluate(element => {
  const stage = element.querySelector<HTMLElement>('.exhibition-stage')!;
  const rail = element.querySelector<HTMLElement>('.exhibition-window')!;
  return {
    left: rail.scrollLeft,
    limit: rail.scrollWidth - rail.clientWidth,
    top: Math.round(stage.getBoundingClientRect().top),
    start: Math.round(element.getBoundingClientRect().top + window.scrollY - parseFloat(getComputedStyle(stage).top)),
    distance: (element as HTMLElement).offsetHeight - stage.offsetHeight,
  };
});
const scrollTo = (page: Page, y: number) => page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);

test('white exhibition keeps the complete exports and opens the keyboard viewer', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await expect(page.locator('html')).toHaveClass('motion-exhibition');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link')).toHaveText(['Index', 'About']);
  await expect(page.locator('.exhibition')).toHaveCount(4);
  await expect(page.locator('.exhibition-frame')).toHaveCount(8);
  await expect(page.locator('canvas, video, .print-window')).toHaveCount(0);
  const gallery = page.locator('.exhibition').first();
  const photo = gallery.getByRole('link', { name: /train platform and rows/ });
  await expect(photo).toBeInViewport({ ratio: .8 });
  const fullAspect = await photo.locator('img').evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return img.naturalWidth / img.naturalHeight;
  });
  const displayed = (await photo.locator('img').boundingBox())!;
  expect(displayed.width / displayed.height).toBeCloseTo(fullAspect, 2);
  expect(displayed.width).toBeGreaterThan(900);
  await photo.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.getByRole('button', { name: 'Close viewer' })).toBeFocused();
  const image = page.locator('#viewer-image');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight)).toBeCloseTo(fullAspect, 2);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#viewer-position')).toHaveText('Frame 3 / 3');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight)).toBeLessThan(1);
  await page.getByRole('button', { name: 'Info' }).click();
  await expect(page.locator('#viewer-details')).toContainText('Vanishing point');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(photo).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(gallery.locator('[data-exhibition-count]')).toHaveText('02');
  await expect(gallery.locator('a[data-frame]').nth(1)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(gallery.locator('[data-exhibition-count]')).toHaveText('03');
  await noOverflow(page);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://example.github.io/visual-archive/');
  const share = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(new URL(share!).pathname).toMatch(/^\/visual-archive\/_photos\//);
  expect((await request.get(new URL(share!).pathname.replace('/visual-archive/', origin))).ok()).toBe(true);
  for (const path of ['about/', 'albums/', 'archive/']) expect((await request.get(origin + path)).ok()).toBe(true);
  expect((await request.get(origin + 'api/state')).status()).toBe(404);
  expect(errors).toEqual([]);
});

test('the viewport pins, moves continuously in both directions, then releases to the next collection', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin);
  await expect(page.locator('html')).toHaveClass('motion-exhibition');
  const initial = await galleryPosition(page);
  expect(initial.distance).toBeGreaterThan(800);
  const advancement = initial.distance * .17;
  await scrollTo(page, initial.start + advancement);
  await expect.poll(async () => (await galleryPosition(page)).left).toBeGreaterThan(initial.limit * .13);
  const entering = await galleryPosition(page);
  expect(entering.top).toBe(initial.top);
  expect(entering.left).toBeLessThan(initial.limit * .2);
  const twoVisible = await page.locator('.exhibition').first().locator('img').evaluateAll(images =>
    images.slice(0, 2).every(image => {
      const box = image.getBoundingClientRect();
      return box.left < innerWidth - 80 && box.right > 80;
    }));
  expect(twoVisible).toBe(true);
  await scrollTo(page, initial.start + advancement * .5);
  await expect.poll(async () => (await galleryPosition(page)).left).toBeLessThan(entering.left * .7);
  const second = await galleryPosition(page, 1);
  await scrollTo(page, second.start + second.distance * .40);
  await expect.poll(async () => (await galleryPosition(page, 1)).left).toBeGreaterThan(second.limit * .34);
  await expect.poll(async () => (await galleryPosition(page, 1)).top).toBe(initial.top);
  await expect(page.locator('.exhibition').nth(1).locator('h2')).toHaveText('Architecture');
  await scrollTo(page, 0);
  await expect.poll(async () => (await galleryPosition(page)).left).toBeLessThan(2);
  await noOverflow(page);
});

async function swipe(page: Page, selector: string, start: number, end: number) {
  const cdp = await page.context().newCDPSession(page);
  const stage = (await page.locator(selector).first().boundingBox())!;
  const y = stage.y + stage.height * .5;
  const touch = (portion: number) => [{ x: stage.x + stage.width * portion, y }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: touch(start) });
  for (let step = 1; step <= 7; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: touch(start + (end - start) * step / 7) });
    await page.waitForTimeout(28);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('mobile swipes change photos and vertical scrolling changes collections', async ({ browser }) => {
  const context = await browser.newContext(devices['iPhone 14']);
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await expect(page.locator('html')).toHaveClass(/swipe-exhibition/);
    const initial = await galleryPosition(page);
    await swipe(page, '.exhibition-window', .88, .15);
    await expect.poll(async () => (await galleryPosition(page)).left).toBeGreaterThan(140);
    await expect(page.locator('#type-transit [data-exhibition-count]')).toHaveText('02');
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(initial.distance).toBe(0);
    await page.locator('#type-architecture').evaluate(el => el.scrollIntoView({ behavior: 'instant' }));
    await expect(page.getByRole('link', { name: 'Architecture', exact: true })).toHaveAttribute('aria-current', 'location');
    expect((await galleryPosition(page, 1)).left).toBe(0);
    await scrollTo(page, 0);
    expect((await galleryPosition(page)).left).toBeGreaterThan(140);
    await noOverflow(page);
  } finally { await context.close(); }
});

for (const device of ['iPhone 14', 'Pixel 7', 'iPad Mini', 'iPhone 14 landscape'] as const) {
  test(device + ' reduced motion, navigation and photo viewer', async ({ browser }) => {
    const context = await browser.newContext({ ...devices[device], reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.goto(origin);
      await expect(page.locator('html')).not.toHaveClass('motion-exhibition');
      await expect(page.locator('.exhibition-stage').first()).toHaveCSS('position', 'static');
      await expect(page.locator('.exhibition-frame').first().locator('img')).toBeInViewport();
      await noOverflow(page);
      await page.getByRole('navigation').getByRole('link', { name: 'Index' }).tap();
      await page.waitForURL(origin + 'albums/');
      await noOverflow(page);
      await page.getByRole('link', { name: /In Transit/ }).tap();
      await expect(page.getByRole('heading', { name: 'In Transit' })).toBeVisible();
      await noOverflow(page);
      await page.locator('a[data-frame]').first().tap();
      await expect(page.getByRole('dialog')).toBeVisible();
      await swipe(page, '#viewer-pan', .73, .19);
      await expect(page.locator('#viewer-position')).toHaveText('Frame 2 / 4');
      if (device === 'iPhone 14') {
        const stage = (await page.locator('#viewer-pan').boundingBox())!;
        const cdp = await context.newCDPSession(page);
        const center = stage.x + stage.width / 2;
        const y = stage.y + stage.height * .5;
        const pair = (distance: number) => [{ x: center - distance, y, id: 1 }, { x: center + distance, y, id: 2 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pair(25) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pair(72) });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect(page.getByRole('button', { name: 'Zoom out' })).toHaveAttribute('aria-pressed', 'true');
      }
      await page.getByRole('button', { name: 'Close viewer' }).tap();
      await expect(page.getByRole('dialog')).toBeHidden();
    } finally { await context.close(); }
  });
}

test('full-size photo and album links remain available with scripts off', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await expect(page.locator('.exhibition-frame img').first()).toBeInViewport();
    await page.getByRole('navigation', { name: 'Photography types' }).getByRole('link', { name: 'Architecture' }).click();
    await expect(page).toHaveURL(origin + '#type-architecture');
    await expect(page.locator('#type-architecture img').first()).toBeInViewport();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Index' }).click();
    await page.getByRole('link', { name: /In Transit/ }).click();
    await expect(page).toHaveURL(origin + 'albums/in-transit/');
    await expect(page.locator('a[data-frame]').first()).toHaveAttribute('href', /_photos\/.+\.webp$/);
    await page.getByRole('navigation').getByRole('link', { name: 'Index' }).click();
    await page.getByRole('link', { name: /Archive/ }).click();
    await expect(page).toHaveURL(origin + 'archive/');
  } finally { await context.close(); }
});

test('genre index jumps to the WTC photographs and follows scroll independently of album titles', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin);
  const index = page.getByRole('navigation', { name: 'Photography types' });
  await expect(index.getByRole('link')).toHaveText(['Transit', 'Architecture', 'Street', 'People']);
  await expect(index.getByRole('link', { name: 'Transit' })).toHaveAttribute('aria-current', 'location');
  await index.getByRole('link', { name: 'Architecture' }).click();
  await expect(page).toHaveURL(origin + '#type-architecture');
  await expect(index.getByRole('link', { name: 'Architecture' })).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('#type-architecture img')).toHaveCount(2);
  await expect(page.locator('#type-architecture img').first()).toHaveAttribute('alt', /ribbed concourse/);
  await page.reload();
  await expect(index.getByRole('link', { name: 'Architecture' })).toHaveAttribute('aria-current', 'location');
  await scrollTo(page, 0);
  await expect(index.getByRole('link', { name: 'Transit' })).toHaveAttribute('aria-current', 'location');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Index' }).click();
  await page.getByRole('link', { name: /Passing Strangers/ }).click();
  await expect(page.getByRole('heading', { name: 'Passing Strangers' })).toBeVisible();
  await expect(page.getByRole('link', { name: /ribbed concourse/ })).toHaveCount(1);
});

test('capture design reviews', async ({ browser }) => {
  test.skip(process.env.DESIGN_SCREENSHOTS !== '1', 'Set DESIGN_SCREENSHOTS=1 to refresh the review images.');
  await mkdir('design-review', { recursive: true });
  for (const [label, options] of [
    ['desktop', { viewport: { width: 1440, height: 960 } }],
    ['mobile', devices['iPhone 14']],
  ] as const) {
    const context = await browser.newContext(options);
    try {
      const page = await context.newPage();
      await page.goto(origin);
      await expect(page.locator('html')).toHaveClass(/motion-exhibition/);
      const images = page.locator('.exhibition img');
      for (const index of [0, 1]) await images.nth(index).evaluate((img: HTMLImageElement) => img.decode());
      await page.screenshot({ path: 'design-review/' + label + '-home.png', scale: 'css' });
      const initial = await galleryPosition(page);
      const ratio = .175;
      if (label === 'mobile') {
        await swipe(page, '.exhibition-window', .88, .15);
        await expect(page.locator('#type-transit [data-exhibition-count]')).toHaveText('02');
        await page.locator('.exhibition-window').first().evaluate(el => el.scrollLeft = 0);
      } else {
        await scrollTo(page, initial.start + initial.distance * ratio);
        await expect.poll(async () => (await galleryPosition(page)).left / initial.limit).toBeCloseTo(ratio, 2);
      }
      await page.screenshot({ path: 'design-review/' + label + '-exhibition-motion.png', scale: 'css' });
      await scrollTo(page, 0);
      await expect.poll(async () => (await galleryPosition(page)).left).toBeLessThan(2);
      await page.locator('a[data-frame]').first().click();
      await page.locator('#viewer-image').evaluate((img: HTMLImageElement) => img.decode());
      await page.screenshot({ path: 'design-review/' + label + '-viewer.png', scale: 'css' });
      await page.goto(origin + 'albums/');
      await page.screenshot({ path: 'design-review/' + label + '-index.png', scale: 'css' });
    } finally { await context.close(); }
  }
});
