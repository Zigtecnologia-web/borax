import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { preview } from "vite";
const server = process.env.SITE_URL
  ? null
  : await preview({
      build: { outDir: "site" },
      preview: { port: 4182, host: "127.0.0.1" },
    });
const url = process.env.SITE_URL || server.resolvedUrls.local[0];
try {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ locale: "pt-BR", reducedMotion: "reduce" });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (r.status() >= 400) errors.push(r.url());
      });
      page.setDefaultTimeout(12000);
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      const text = await page.locator("body").innerText();
      assert.doesNotMatch(text, /mais[ -]estudo|\/Users\//i);
      assert.equal(await page.locator(".downloads a").count(), 3);
      for (const width of [320, 375, 390, 425, 768, 980, 1200, 1440]) {
        await page.setViewportSize({ width, height: 840 });
        const positions = [];
        for (const dot of await page.locator(".dots button").all()) {
          await dot.click();
          const sizes = await page.evaluate(() => {
            const h = document.querySelector("h1");
            return {
              width: document.documentElement.scrollWidth,
              lines: Math.round(
                h.offsetHeight / parseFloat(getComputedStyle(h).lineHeight),
              ),
              height: document.querySelector("#inicio").offsetHeight,
            };
          });
          assert.equal(sizes.width, width);
          assert.equal(sizes.lines, 2, "título em " + width);
          positions.push(sizes.height);
        }
        if (Math.max(...positions) - Math.min(...positions) > 2)
          console.log(width, positions);
        if (width === 375) {
          await page.locator(".menu").click();
          await page.locator('nav a[href="#telas"]').click();
          assert.equal(await page.locator("nav").isVisible(), false);
        }
      }
      for (const button of await page.locator(".picker button").all()) {
        await button.click();
        await page.locator(".preview").click();
        await page.locator("dialog img").evaluate((img) => img.decode());
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("dialog").isVisible(), false);
      }
      await page.locator("summary").first().click();
      assert.equal(await page.locator("details[open]").count(), 1);
      await page.locator("#play").click();
      assert.equal(
        await page.locator("#play").getAttribute("aria-label"),
        "Pausar transições",
      );
      await page.waitForSelector(
        ".dots button:first-child[aria-current=true]",
        { timeout: 16000 },
      );
      assert.deepEqual(errors, []);
      console.log(engine.name(), url, "OK");
    } finally {
      await browser.close();
    }
  }
} finally {
  await server?.close();
}
