import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const destination = resolve("../docs/screenshots/docuchat-workspace.png");
await mkdir(resolve("../docs/screenshots"), { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 });
  await page.goto(process.argv[2] ?? "http://localhost:3000/", { waitUntil: "networkidle" });
  await page.locator(".workspace").waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForFunction(() => document.querySelectorAll(".document-item").length > 0);
  await page.screenshot({ path: destination, fullPage: true });
  console.log(`Saved ${destination}`);
} finally {
  await browser.close();
}
