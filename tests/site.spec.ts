import { test, expect, devices, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const origin = 'http://127.0.0.1:' + (process.env.ARCHIVE_TEST_PORT || '4332') + '/visual-archive/';
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBeLessThanOrEqual(0);
}

const galleryPosition = (page: Page) => page.locator('.exhibition:visible').evaluate(element => {
  const stage = element.querySelector<HTMLElement>('.exhibition-stage')!;
  return {
    top: Math.round(stage.getBoundingClientRect().top),
    distance: (element as HTMLElement).offsetHeight - stage.offsetHeight,
  };
});
const scrollTo = (page: Page, y: number) => page.evaluate(top => window.scrollTo({ top, behavior: 'instant' }), y);

async function expectCenteredFrame(page: Page, index: number) {
  const gallery = page.locator('.exhibition:visible');
  const frames = gallery.locator('.exhibition-frame');
  await expect(frames.nth(index)).toHaveAttribute('data-current', '');
  const geometry = await gallery.locator('.exhibition-window').evaluate(viewport => {
    const windowBox = viewport.getBoundingClientRect();
    return [...viewport.querySelectorAll('.exhibition-frame')].map(frame => {
      const image = frame.querySelector('img')!;
      const imageBox = image.getBoundingClientRect();
      return {
        visible: imageBox.width > 0 && imageBox.height > 0,
        centerError: Math.abs((imageBox.left + imageBox.right - windowBox.left - windowBox.right) / 2),
        aspectError: Math.abs(imageBox.width / imageBox.height - Number(image.getAttribute('width')) / Number(image.getAttribute('height'))),
      };
    });
  });
  expect(geometry.map(frame => frame.visible)).toEqual(geometry.map((_, i) => i === index));
  expect(geometry[index].centerError).toBeLessThan(1);
  expect(geometry[index].aspectError).toBeLessThan(.01);
}

test('white exhibition keeps the complete exports and opens the keyboard viewer', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await expect(page.locator('html')).toHaveClass(/\bmotion-exhibition\b/);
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
  await page.keyboard.press('ArrowRight');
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

test('the pinned exhibition centers one frame per step and stops at the last photo', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.goto(origin);
  await expect(page.locator('html')).toHaveClass(/\bmotion-exhibition\b/);
  const initial = await galleryPosition(page);
  expect(initial.distance).toBeGreaterThan(800);
  await scrollTo(page, initial.distance * .17);
  await expectCenteredFrame(page, 0);
  await scrollTo(page, initial.distance * .5);
  await expectCenteredFrame(page, 1);
  const middle = await galleryPosition(page);
  expect(middle.top).toBe(initial.top);
  await scrollTo(page, initial.distance * .8);
  await expectCenteredFrame(page, 2);
  await scrollTo(page, initial.distance * 3);
  await expectCenteredFrame(page, 2);
  await page.mouse.wheel(0, 3000);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(initial.distance, 0);
  expect((await galleryPosition(page)).top).toBe(initial.top);
  await expect(page.locator('.exhibition:visible h2')).toHaveText('Transit');
  await scrollTo(page, initial.distance * .5);
  await expectCenteredFrame(page, 1);
  await page.goto(origin + 'albums/in-transit/');
  const album = await galleryPosition(page);
  await scrollTo(page, 10000);
  await expectCenteredFrame(page, 3);
  expect(await page.evaluate(() => scrollY)).toBeCloseTo(album.distance, 0);
  expect((await galleryPosition(page)).top).toBe(album.top);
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

test('mobile swipes stop at the last photo and the index switches collections', async ({ browser }) => {
  const context = await browser.newContext(devices['iPhone 14']);
  try {
    const page = await context.newPage();
    await page.goto(origin);
    await expect(page.locator('html')).toHaveClass(/swipe-exhibition/);
    const initial = await galleryPosition(page);
    await swipe(page, '.exhibition-window', .88, .15);
    await expect(page.locator('#type-transit [data-exhibition-count]')).toHaveText('02');
    await expectCenteredFrame(page, 1);
    for (let i = 0; i < 2; i++) await swipe(page, '.exhibition-window', .88, .15);
    await expectCenteredFrame(page, 2);
    await scrollTo(page, 10000);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(initial.distance).toBe(0);
    const architecture = page.getByRole('link', { name: 'Architecture', exact: true });
    await architecture.click();
    await expect(architecture).toHaveAttribute('aria-current', 'location');
    await expectCenteredFrame(page, 0);
    await noOverflow(page);
  } finally { await context.close(); }
});

for (const device of ['iPhone 14', 'Pixel 7', 'iPad Mini', 'iPhone 14 landscape'] as const) {
  test(device + ' reduced motion, navigation and photo viewer', async ({ browser }) => {
    const context = await browser.newContext({ ...devices[device], reducedMotion: 'reduce' });
    const page = await context.newPage();
    try {
      await page.goto(origin);
      await expect(page.locator('html')).not.toHaveClass(/\bmotion-exhibition\b/);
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

test('genre index switches directly to the WTC photographs and supports history', async ({ page }) => {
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
  await page.goBack();
  await expect(index.getByRole('link', { name: 'Transit' })).toHaveAttribute('aria-current', 'location');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Index' }).click();
  await page.getByRole('link', { name: /Passing Strangers/ }).click();
  await expect(page.getByRole('heading', { name: 'Passing Strangers' })).toBeVisible();
  await expect(page.locator('img[alt*="ribbed concourse"]')).toHaveCount(1);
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
      await images.first().evaluate((img: HTMLImageElement) => img.decode());
      await page.screenshot({ path: 'design-review/' + label + '-home.png', scale: 'css' });
      const initial = await galleryPosition(page);
      if (label === 'mobile') {
        await swipe(page, '.exhibition-window', .88, .15);
      } else {
        await scrollTo(page, initial.distance * .5);
      }
      await expectCenteredFrame(page, 1);
      await images.nth(1).evaluate((img: HTMLImageElement) => img.decode());
      await page.screenshot({ path: 'design-review/' + label + '-exhibition-motion.png', scale: 'css' });
      if (label === 'mobile') await page.reload();
      await scrollTo(page, 0);
      await expectCenteredFrame(page, 0);
      await page.locator('a[data-frame]').first().click();
      await page.locator('#viewer-image').evaluate((img: HTMLImageElement) => img.decode());
      await page.screenshot({ path: 'design-review/' + label + '-viewer.png', scale: 'css' });
      await page.goto(origin + 'albums/');
      await page.screenshot({ path: 'design-review/' + label + '-index.png', scale: 'css' });
    } finally { await context.close(); }
  }
});
