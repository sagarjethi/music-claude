import { expect, test } from "@playwright/test";

/** The pages run under the same policy as production (vite.config.ts reads it from vercel.json). */
for (const path of ["/", "/play", "/gallery", "/credits", "/review", "/studio"]) {
  test(`${path} sends the security headers, breaks none of its own rules and links to GitHub`, async ({ page }) => {
    const blocked: string[] = [];
    page.on("console", (m) => { if (/Content Security Policy|Permissions policy/i.test(m.text())) blocked.push(m.text()); });
    const res = await page.goto(path);
    const headers = res!.headers();
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    if (path === "/play") {
      await page.locator("[data-start=camera]").click();
      await page.locator(".atui-start[data-state=closed]").waitFor({ state: "attached", timeout: 30_000 });
      await page.waitForTimeout(3000);
    } else await page.waitForTimeout(1500);
    expect(blocked).toEqual([]);
    if (path !== "/studio" && path !== "/review") await expect(page.locator('a[href="https://github.com/sagarjethi/music-claude"]').first()).toBeAttached();
  });
}
