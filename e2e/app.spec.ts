import { expect, test } from "@playwright/test";

test("opens the initial choreography workspace", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("link", { name: "SlideTogether home" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Skaters" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Rink stage" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  await expect(
    page.getByText("Choose a rink preset", { exact: true }),
  ).toBeVisible();
});
