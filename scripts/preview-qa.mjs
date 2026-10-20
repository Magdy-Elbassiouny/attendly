import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
await mkdir("test-results/visual", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("http://127.0.0.1:3000/login");

  await page.screenshot({
    path: "test-results/visual/login-en.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByRole("button", { name: "Language", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.dir === "rtl");

  await page.screenshot({
    path: "test-results/visual/login-ar.png",
    fullPage: true,
    caret: "initial",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("http://127.0.0.1:3000/register");

  await page.screenshot({
    path: "test-results/visual/register-ar-mobile.png",
    fullPage: true,
    caret: "initial",
  });
  await page.getByLabel("المظهر", { exact: true }).selectOption("dark");
  await page.screenshot({
    path: "test-results/visual/register-ar-dark.png",
    fullPage: true,
    caret: "initial",
  });
  if (errors.length) throw new Error(errors.join("\n"));
  console.log("English, Arabic RTL and mobile screenshots captured; no browser page errors.");
} finally {
  await browser.close();
}
