import { expect, test } from "@playwright/test";

test("clips are approved and deleted from the review page", async ({ page }) => {
  const clip = (id: string, title: string) => ({ id, title, mode: "jam", template: "tabla", createdAt: new Date().toISOString(), videoUrl: "/none.mp4" });
  let pending = [clip("a", "First jam"), clip("b", "Bad clip")];
  let approved: typeof pending = [];
  await page.route("**/api/review", async (route) => {
    const req = route.request();
    if (req.headers().authorization !== `Bearer ${Buffer.from("rätt lösenord here").toString("base64")}`) return route.fulfill({ status: 401, json: { message: "Wrong password." } });
    if (req.method() === "POST") {
      const { id, action } = req.postDataJSON() as { id: string; action: string };
      if (action === "approve") approved = [...approved, ...pending.filter((c) => c.id === id)];
      else approved = approved.filter((c) => c.id !== id);
      pending = pending.filter((c) => c.id !== id);
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: { pending, approved } });
  });

  await page.goto("/review");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong password.");
  await page.getByLabel("Password").fill("rätt lösenord here");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Waiting for review (2)" })).toBeVisible();
  await page.getByRole("button", { name: "Approve: First jam" }).click();
  await expect(page.getByRole("heading", { name: "In the gallery (1)" })).toBeVisible();

  page.once("dialog", (d) => void d.dismiss());
  await page.getByRole("button", { name: "Delete: Bad clip" }).click();
  await expect(page.getByRole("heading", { name: "Waiting for review (1)" })).toBeVisible();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete: Bad clip" }).click();
  await expect(page.getByText("Nothing is waiting.")).toBeVisible();
});
