import { expect, test } from "@playwright/test";

test("loads and displays the sample choreography", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("link", { name: "SlideTogether home" }),
  ).toBeVisible();
  await expect(page.getByText("Opening Formation")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Skaters" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Rink stage" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  await expect(page.getByText("4 / 20")).toBeVisible();
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Alex",
  );
  await expect(page.getByTestId("performer-marker-p1")).toBeVisible();
});

test("serializes and validates programs as JSON", async ({ page }) => {
  await page.goto("/");

  const result = await page.evaluate(async () => {
    const { deserializeProgram, serializeProgram } = await import(
      "/src/models/programJson.ts"
    );
    const source = await (await fetch("/sample-program.json")).text();
    const program = deserializeProgram(source);
    const serialized = serializeProgram(program);
    const reloaded = deserializeProgram(serialized);
    let invalidDataRejected = false;

    try {
      deserializeProgram(JSON.stringify({ ...program, performers: [] }));
    } catch {
      invalidDataRejected = true;
    }

    return {
      sameProgram: JSON.stringify(program) === JSON.stringify(reloaded),
      formattedJson: serialized.endsWith("\n"),
      invalidDataRejected,
    };
  });

  expect(result).toEqual({
    sameProgram: true,
    formattedJson: true,
    invalidDataRejected: true,
  });
});
