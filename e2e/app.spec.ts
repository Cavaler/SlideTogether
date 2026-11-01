import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("loads and displays the sample choreography", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("link", { name: "SlideTogether home" }),
  ).toBeVisible();
  await expect(page.getByText("Demo Sequence")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Skaters" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Rink stage" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Timeline" })).toBeVisible();
  const roster = page.getByRole("complementary", { name: "Skater roster" });
  await expect(roster.locator(".roster-toolbar")).toBeVisible();
  await expect(roster.getByText("PROGRAM")).toBeVisible();
  await expect(roster.getByRole("button", { name: "Undo" })).toBeVisible();
  await expect(roster.getByRole("button", { name: "Redo" })).toBeVisible();
  await expect(
    roster.getByRole("button", { name: "Edit", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("IIHF · 60 × 30 m")).toBeVisible();
  await expect(roster.locator(".roster-toolbar + .panel-heading")).toHaveCount(
    1,
  );
  const timelineHeading = page.locator(".timeline-heading");
  await expect(timelineHeading.getByTestId("current-time")).toBeVisible();
  await expect(
    timelineHeading.getByRole("button", { name: "Add key point" }),
  ).toBeVisible();
  const headingCentering = await page.evaluate(() => {
    const heading = document.querySelector(".timeline-heading");
    const time = document.querySelector('[data-testid="current-time"]');
    if (!heading || !time) {
      throw new Error("Timeline heading and current time must be rendered");
    }
    const headingRect = heading.getBoundingClientRect();
    const timeRect = time.getBoundingClientRect();
    return Math.abs(
      timeRect.left + timeRect.width / 2 -
        (headingRect.left + headingRect.width / 2),
    );
  });
  expect(headingCentering).toBeLessThan(1);
  await expect(page.getByText("4 / 20")).toBeVisible();
  await expect(page.getByTestId("timeline-length")).toHaveText("00:30.0");
  const beatAlignment = await page.evaluate(() => {
    const slider = document.querySelector<HTMLInputElement>(".timeline-slider");
    const beatMarkers = document.querySelectorAll<HTMLElement>(".beat-marker");
    if (!slider || beatMarkers.length < 2) {
      throw new Error("Timeline slider and beat markers must be rendered");
    }

    const sliderRect = slider.getBoundingClientRect();
    return Array.from(beatMarkers)
      .slice(0, 2)
      .map((marker, index) => {
        const markerRect = marker.getBoundingClientRect();
        const markerCenter = markerRect.left + markerRect.width / 2;
        const timeRatio = index / 60;
        const expectedThumbCenter =
          sliderRect.left + 6 + (sliderRect.width - 12) * timeRatio;
        return Math.abs(markerCenter - expectedThumbCenter);
      });
  });
  expect(beatAlignment.every((offset) => offset < 1)).toBe(true);
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Alex",
  );
  await expect(page.getByTestId("performer-marker-p1")).toBeVisible();
  await expect(
    page.getByTestId("performer-marker-p1").locator(".performer-facing-fov"),
  ).toBeVisible();
  await expect(
    page.getByTestId("performer-marker-p2").locator("circle"),
  ).toHaveAttribute("fill", "#2e7657");
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#5a78b8");
});

test("scrubs the timeline to preview interpolated group movement", async ({
  page,
}) => {
  await page.goto("/");

  const marker = page.getByTestId("performer-marker-p1");
  const initialTransform = await marker.getAttribute("transform");
  const timeline = page.getByRole("slider", { name: "Program timeline" });

  await expect(timeline).toHaveAttribute("max", "30000");
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "1500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  await expect(page.getByTestId("current-time")).toHaveText("00:01.5");
  await expect(marker).not.toHaveAttribute("transform", initialTransform ?? "");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "1300");
    input.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, ctrlKey: true }),
    );
    input.dispatchEvent(
      new InputEvent("input", { bubbles: true, ctrlKey: true }),
    );
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, ctrlKey: false }),
    );
  });
  await expect(page.getByTestId("current-time")).toHaveText("00:01.5");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "1300");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByTestId("current-time")).toHaveText("00:01.3");

  await page.getByRole("button", { name: "Play preview" }).click();
  await expect
    .poll(() => page.getByTestId("current-time").textContent())
    .not.toBe("00:01.5");
  await page.getByRole("button", { name: "Pause preview" }).click();

  await timeline.focus();
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "4000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "Previous beat" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:03.5");
  await page.getByRole("button", { name: "Next beat" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:04.0");
  await page.getByRole("button", { name: "Go to segment start" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:00.0");
  await page.getByRole("button", { name: "Go to segment end" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:30.0");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "4500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#2e7657");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "7500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#2e7657");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "12000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#2e7657");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "15000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#2e7657");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "18000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#5a78b8");
});

test("adds key points from interpolated and held choreography states", async ({
  page,
}) => {
  await page.goto("/");

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await expect(timeline).toHaveAttribute("max", "30000");
  const addKeyPoint = page.getByRole("button", { name: "Add key point" });
  const setTime = async (timeMs: number) => {
    await timeline.evaluate((element, value) => {
      const input = element as HTMLInputElement;
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      valueSetter?.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, timeMs);
  };

  const initialKeyPointCount = await page.locator(".key-point-marker").count();
  await expect(
    page.getByRole("button", { name: "Delete selected key point" }),
  ).toBeDisabled();
  await setTime(2900);
  await expect(addKeyPoint).toBeDisabled();
  await setTime(2890);
  await expect(addKeyPoint).toBeEnabled();

  await setTime(2500);
  const positionBeforeInsertion = await page
    .getByTestId("performer-marker-p1")
    .getAttribute("transform");
  await setTime(1500);
  await addKeyPoint.click();
  await expect(page.locator(".key-point-marker")).toHaveCount(
    initialKeyPointCount + 1,
  );
  await expect(
    page.getByRole("button", { name: "Go to key point at 00:01.5" }),
  ).toBeVisible();
  await setTime(2500);
  await expect(page.getByTestId("performer-marker-p1")).toHaveAttribute(
    "transform",
    positionBeforeInsertion ?? "",
  );

  const insertedMarker = page.getByRole("button", {
    name: "Go to key point at 00:01.5",
  });
  const beatLane = page.locator('[aria-label="Key points"]');
  const beatLaneBox = await beatLane.boundingBox();
  const markerBox = await insertedMarker.boundingBox();
  if (!beatLaneBox || !markerBox) {
    throw new Error("Key point marker and lane must be visible");
  }
  const targetX =
    beatLaneBox.x +
    6 +
    (beatLaneBox.width - 12) * (2050 / 30000);
  const markerY = markerBox.y + markerBox.height / 2;
  await page.mouse.move(markerBox.x + markerBox.width / 2, markerY);
  await page.mouse.down();
  await page.keyboard.down("Control");
  await page.mouse.move(targetX, markerY);
  await page.mouse.up();
  await page.keyboard.up("Control");
  await expect(
    page.getByRole("button", { name: "Go to key point at 00:02.0" }),
  ).toBeVisible();
  const deleteKeyPoint = page.getByRole("button", {
    name: "Delete selected key point",
  });
  await expect(deleteKeyPoint).toBeEnabled();
  await deleteKeyPoint.click();
  await expect(page.locator(".key-point-marker")).toHaveCount(
    initialKeyPointCount,
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    page.getByRole("button", { name: "Go to key point at 00:02.0" }),
  ).toBeVisible();

  await setTime(18000);
  const finalPosition = await page
    .getByTestId("performer-marker-p1")
    .getAttribute("transform");
  await setTime(25000);
  await addKeyPoint.click();
  await expect(page.locator(".key-point-marker")).toHaveCount(
    initialKeyPointCount + 2,
  );
  await expect(
    page.getByRole("button", { name: "Go to key point at 00:25.0" }),
  ).toBeVisible();
  await expect(page.getByTestId("performer-marker-p1")).toHaveAttribute(
    "transform",
    finalPosition ?? "",
  );
});

test("imports validated JSON and exports the active program", async ({
  page,
}) => {
  await page.goto("/");

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await expect(timeline).toHaveAttribute("max", "30000");
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "5000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByTestId("current-time")).toHaveText("00:05.0");

  const importProgram = async (name: string) => {
    const content = await page.evaluate(async (programName) => {
      const source = await (await fetch("/sample-program.json")).text();
      const program = JSON.parse(source) as { name: string };
      program.name = programName;
      return JSON.stringify(program);
    }, name);
    await page.getByTestId("program-file-input").setInputFiles({
      name: `${name}.json`,
      mimeType: "application/json",
      buffer: Buffer.from(content),
    });
  };

  await importProgram("Imported Routine");
  await expect(page.locator(".program-name")).toHaveText("Imported Routine");
  await expect(page.getByTestId("current-time")).toHaveText("00:00.0");
  await expect(page.getByRole("alert")).toHaveCount(0);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Imported-Routine.json");
  const downloadPath = await download.path();
  if (!downloadPath) {
    throw new Error("Export did not provide a downloaded file");
  }
  const exportedProgram = JSON.parse(
    await readFile(downloadPath, "utf8"),
  ) as { name: string; keyPoints: unknown[] };
  expect(exportedProgram.name).toBe("Imported Routine");
  expect(exportedProgram.keyPoints).toHaveLength(6);

  await page.getByTestId("program-file-input").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{ invalid json"),
  });
  await expect(page.getByRole("alert")).toContainText(
    "Could not import program",
  );
  await expect(page.locator(".program-name")).toHaveText("Imported Routine");
});

test("creates a centered new program and edits its name and rink", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a program" });
  await dialog.getByLabel("Program name").fill("Practice");
  await dialog.getByLabel("Rink type").selectOption("nhl");
  await dialog.getByLabel("Number of skaters").fill("4");
  const musicLength = dialog.getByLabel("Music segment length (seconds)");
  await expect(musicLength).toHaveValue("180");
  await musicLength.fill("210");
  await dialog.getByRole("button", { name: "Create program" }).click();

  await expect(page.locator(".program-name")).toHaveText("Practice");
  await expect(page.getByText("4 / 20")).toBeVisible();
  await expect(page.getByText("NHL · 200 × 85 ft")).toBeVisible();
  await expect(page.getByText("1 music segments")).toBeVisible();
  await expect(page.locator(".timeline-footer .playback-time").last()).toHaveText(
    "03:30.0",
  );
  await expect(page.locator(".beat-marker")).toHaveCount(420);
  await expect(page.locator(".beat-marker-bar")).toHaveCount(105);
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("1×");
  await page.getByRole("button", { name: "Zoom in timeline" }).click();
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("2×");
  await expect(page.locator(".timeline-content")).toHaveAttribute(
    "style",
    "width: 200%;",
  );
  await page.getByRole("button", { name: "Zoom out timeline" }).click();
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("1×");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.locator(".program-name")).toHaveText("Practice");
  await expect(page.getByTestId("performer-marker-p1")).toHaveAttribute(
    "transform",
    /translate\(/,
  );
  const centeredPositions = await page.evaluate(() => {
    const points = ["p1", "p2", "p3", "p4"].map((id) => {
      const marker = document.querySelector<SVGGElement>(
        `[data-testid="performer-marker-${id}"]`,
      );
      const matrix = marker?.transform.baseVal.consolidate()?.matrix;
      if (!matrix) {
        throw new Error(`Missing marker for ${id}`);
      }
      return { x: matrix.e, y: matrix.f };
    });
    return {
      sameY: points.every(({ y }) => Math.abs(y - points[0].y) < 0.0001),
      centered:
        Math.abs(
          (points[0].x + points[3].x) / 2 -
            (points[1].x + points[2].x) / 2,
        ) < 0.0001,
      ordered: points.every(
        ({ x }, index) => index === 0 || x > points[index - 1].x,
      ),
    };
  });
  expect(centeredPositions).toEqual({
    sameY: true,
    centered: true,
    ordered: true,
  });

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit program" });
  await editDialog.getByLabel("Program name").fill("Edited Practice");
  await editDialog.getByLabel("Rink type").selectOption("iihf");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".program-name")).toHaveText("Edited Practice");
  await expect(page.getByText("IIHF · 60 × 30 m")).toBeVisible();
});

test("adds, edits, renders, and removes skater abbreviations", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "Add skater" }).click();
  const addDialog = page.getByRole("dialog", { name: "Add skater" });
  await expect(addDialog.getByLabel("Color")).toHaveValue("#7d8b3e");
  await addDialog.getByLabel("Name").fill("Jordan Lee");
  await addDialog.getByLabel("Color").fill("#123456");
  await addDialog.getByRole("button", { name: "Add skater" }).click();

  await expect(page.getByText("5 / 20")).toBeVisible();
  await expect(addDialog).toBeHidden();
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Jordan Lee",
  );
  await expect(
    page.getByRole("list", { name: "Performers" }).getByLabel("Abbreviation JL"),
  ).toBeVisible();
  await expect(page.getByTestId("performer-marker-p5").locator("circle"))
    .toHaveAttribute("fill", "#123456");
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("JL");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("4 / 20")).toBeVisible();
  await expect(page.getByTestId("performer-marker-p5")).toHaveCount(0);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByText("5 / 20")).toBeVisible();
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("JL");

  await page.getByRole("button", { name: "Edit Jordan Lee" }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit skater" });
  const abbreviationInput = editDialog.getByLabel("Abbreviation");
  await abbreviationInput.fill("ABCDE");
  await expect(abbreviationInput).toHaveValue("ABC");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("ABC");
  await expect(
    page.getByRole("list", { name: "Performers" }).getByLabel("Abbreviation ABC"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("JL");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("ABC");

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove Jordan" }).click();
  await expect(page.getByText("4 / 20")).toBeVisible();
  await expect(page.getByTestId("performer-marker-p5")).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Performers" })).not.toContainText(
    "Jordan",
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("5 / 20")).toBeVisible();
  await expect(page.getByTestId("skater-abbreviation-p5")).toHaveText("ABC");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.getByText("4 / 20")).toBeVisible();
});

test("toggles interpolated group center and direction overlays", async ({
  page,
}) => {
  await page.goto("/");

  const checkbox = page.getByRole("checkbox", {
    name: "Show group positions",
  });
  await expect(checkbox).not.toBeChecked();
  await expect(page.getByTestId("group-indicator-left-row")).toHaveCount(0);

  await checkbox.check();
  const groupIndicator = page.getByTestId("group-indicator-left-row");
  await expect(groupIndicator).toBeVisible();
  const initialTransform = await groupIndicator.getAttribute("transform");
  await expect(groupIndicator.locator("circle")).toHaveAttribute("r", "25");
  const directionIndicator = groupIndicator.locator(
    ".group-position-direction",
  );
  await expect(directionIndicator).toBeVisible();
  await expect(directionIndicator).toHaveAttribute(
    "d",
    "M 0 -18 L -5 -11 L -2 -11 L -2 2 L 2 2 L 2 -11 L 5 -11 Z",
  );
  await expect(groupIndicator).toHaveAttribute(
    "aria-label",
    "Group left-row, facing 90 degrees",
  );
  const coordinateMarker = page.getByTestId(
    "group-coordinate-marker-left-row",
  );
  await expect(coordinateMarker).toBeVisible();
  await expect(coordinateMarker).toHaveAttribute(
    "aria-label",
    "Group left-row current position",
  );
  const coordinateMarkerIsTopLayer = await page.evaluate(() => {
    const performer = document.querySelector(
      '[data-testid="performer-marker-p1"]',
    );
    const marker = document.querySelector(
      '[data-testid="group-coordinate-marker-left-row"]',
    );
    return Boolean(
      performer &&
        marker &&
        (performer.compareDocumentPosition(marker) &
          Node.DOCUMENT_POSITION_FOLLOWING),
    );
  });
  expect(coordinateMarkerIsTopLayer).toBe(true);

  const expectGroupCenterMatchesModel = async (
    groupId: string,
    timeMs: number,
  ) => {
    const center = await page.evaluate(async ({ groupId, timeMs }) => {
      const [{ deserializeProgram }, calculations, { RINK_DEFINITIONS }] =
        await Promise.all([
          import("/src/models/programJson.ts"),
          import("/src/models/programCalculations.ts"),
          import("/src/models/rink.ts"),
        ]);
      const program = deserializeProgram(
        await (await fetch("/sample-program.json")).text(),
      );
      const group = calculations
        .getGroupVisualizationsAtTime(program, timeMs)
        .find(({ id }) => id === groupId);
      if (!group) {
        throw new Error(`Missing group visualization "${groupId}"`);
      }

      const rink = RINK_DEFINITIONS[program.rinkPreset];
      const scale = Math.min(716 / rink.length, 316 / rink.width);
      const rinkWidth = rink.length * scale;
      const rinkX = (760 - rinkWidth) / 2;
      const expectedX = rinkX + (group.position.x + rink.length / 2) * scale;
      const expectedY = 180 - group.position.y * scale;
      const indicator = document.querySelector<SVGGElement>(
        `[data-testid="group-indicator-${groupId}"]`,
      );
      const marker = document.querySelector<SVGGElement>(
        `[data-testid="group-coordinate-marker-${groupId}"]`,
      );
      const matrix = indicator?.transform.baseVal.consolidate()?.matrix;
      const markerMatrix = marker?.transform.baseVal.consolidate()?.matrix;
      if (!matrix || !markerMatrix) {
        throw new Error(`Missing position marker for group "${groupId}"`);
      }
      return {
        actualX: matrix.e,
        actualY: matrix.f,
        markerX: markerMatrix.e,
        markerY: markerMatrix.f,
        expectedX,
        expectedY,
      };
    }, { groupId, timeMs });

    expect(center.actualX).toBeCloseTo(center.expectedX, 4);
    expect(center.actualY).toBeCloseTo(center.expectedY, 4);
    expect(center.markerX).toBeCloseTo(center.expectedX, 4);
    expect(center.markerY).toBeCloseTo(center.expectedY, 4);
  };
  await expectGroupCenterMatchesModel("left-row", 0);

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "1500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

  await expect(groupIndicator).not.toHaveAttribute(
    "transform",
    initialTransform ?? "",
  );
  await expectGroupCenterMatchesModel("left-row", 1500);
  await expect(coordinateMarker).not.toHaveAttribute(
    "transform",
    initialTransform ?? "",
  );

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "10500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("group-indicator-a-c-outside-turn"),
  ).toHaveAttribute("aria-label", "Group a-c-outside-turn, facing 315 degrees");
  await expectGroupCenterMatchesModel("a-c-outside-turn", 10500);

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "15000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("group-indicator-a-c-outside-turn"),
  ).toHaveAttribute(
    "aria-label",
    "Group a-c-outside-turn, facing 180 degrees",
  );
  await expect(
    page.getByTestId("group-indicator-b-d-outside-turn"),
  ).toHaveAttribute(
    "aria-label",
    "Group b-d-outside-turn, facing 180 degrees",
  );
  await expectGroupCenterMatchesModel("a-c-outside-turn", 15000);
  await expectGroupCenterMatchesModel("b-d-outside-turn", 15000);

  await checkbox.uncheck();
  await expect(
    page.getByTestId("group-indicator-a-c-outside-turn"),
  ).toHaveCount(0);
});

test("loads rink geometry from the selected rink model", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByTestId("rink-blue-line")).toHaveCount(2);
  await expect(page.getByTestId("rink-red-side-line")).toHaveCount(2);
  await expect(page.getByTestId("rink-center-line")).toHaveCount(1);
  await expect(page.locator(".rink-center-circle")).toHaveCount(1);
  await expect(page.locator(".rink-faceoff-circle")).toHaveCount(4);
  await expect(page.getByText("Normalized rink space")).toHaveCount(0);

  const rinkModels = await page.evaluate(async () => {
    const { RINK_DEFINITIONS } = await import("/src/models/rink.ts");
    return {
      iihf: RINK_DEFINITIONS.iihf,
      nhl: RINK_DEFINITIONS.nhl,
    };
  });

  expect(rinkModels.iihf).toMatchObject({
    length: 60,
    width: 30,
    cornerRadius: 8.5,
    blueLinePositions: [-7.2, 7.2],
    redSideLinePositions: [-26, 26],
  });
  expect(rinkModels.iihf.circles).toHaveLength(5);
  expect(rinkModels.nhl.circles).toHaveLength(5);
});

test("serializes and validates programs as JSON", async ({ page }) => {
  await page.goto("/");

  const result = await page.evaluate(async () => {
    const [{ deserializeProgram, serializeProgram }, calculations] =
      await Promise.all([
        import("/src/models/programJson.ts"),
        import("/src/models/programCalculations.ts"),
      ]);
    const source = await (await fetch("/sample-program.json")).text();
    const program = deserializeProgram(source);
    const serialized = serializeProgram(program);
    const reloaded = deserializeProgram(serialized);
    const timelineLengthMs = calculations.getTimelineLengthMs(program);
    const midpoint = calculations.getPerformerPositionAtTime(
      program,
      "p1",
      1500,
    );
    const endpoint = calculations.getPerformerPositionAtTime(
      program,
      "p1",
      3000,
    );
    const positionsBeforeEachKeyPoint = program.keyPoints
      .slice(1)
      .map((keyPoint) =>
        program.performers.map(({ id }) =>
          calculations.getPerformerPositionAtTime(
            program,
            id,
            keyPoint.timeMs - 1,
          ),
        ),
      );
    const openingGroupDirections = calculations
      .getGroupVisualizationsAtTime(program, 0)
      .map(({ position }) => position.directionDegrees);
    const groupedFacingAtEndOfSecondTransition = calculations
      .getProgramPositionsAtTime(program, 5999);
    const middleGroupDirections = calculations
      .getGroupVisualizationsAtTime(program, 10500)
      .map(({ position }) => position.directionDegrees);
    const fifthTransitionGroups = program.keyPoints[4].groups;
    const fifthTransitionMidpointGroups = calculations.getGroupVisualizationsAtTime(
      program,
      15000,
    );
    const finalKeyPoint = program.keyPoints[program.keyPoints.length - 1];
    const finalTransition = program.keyPoints[program.keyPoints.length - 2];
    const finalPositions = program.performers.map(({ id }) =>
      calculations.getPerformerPositionAtTime(
        program,
        id,
        finalKeyPoint.timeMs,
      ),
    );
    const beforeGroups = calculations.getPerformerDisplayColorAtTime(
      program,
      "p3",
      1500,
    );
    const combinedGroup = calculations.getPerformerDisplayColorAtTime(
      program,
      "p3",
      4500,
    );
    const finalOwnColor = calculations.getPerformerDisplayColorAtTime(
      program,
      "p3",
      18000,
    );
    let invalidDataRejected = false;

    try {
      deserializeProgram(JSON.stringify({ ...program, performers: [] }));
    } catch {
      invalidDataRejected = true;
    }
    const legacyProgram = deserializeProgram(
      JSON.stringify({
        ...program,
        keyPoints: program.keyPoints.map((keyPoint) => ({
          ...keyPoint,
          groups: keyPoint.groups.map(
            ({ transitionType: _transitionType, ...group }) => group,
          ),
        })),
      }),
    );
    const legacyMusicProgram = deserializeProgram(
      JSON.stringify({
        ...program,
        musicSegments: [{ startMs: 0, lengthMs: 1000, bpm: 120 }],
      }),
    );

    return {
      sameProgram: JSON.stringify(program) === JSON.stringify(reloaded),
      formattedJson: serialized.endsWith("\n"),
      invalidDataRejected,
      legacyMusicBarSize: legacyMusicProgram.musicSegments[0].barSize,
      serializedMusicBarSize: deserializeProgram(
        JSON.stringify({
          ...program,
          musicSegments: [
            { startMs: 0, lengthMs: 1000, bpm: 120, barSize: 3 },
          ],
        }),
      ).musicSegments[0].barSize,
      timelineLengthMs,
      midpointMoves: midpoint.x > program.keyPoints[0].positions.p1.x,
      endpointMatchesGroup:
        Math.abs(endpoint.x - program.keyPoints[1].positions.p1.x) < 0.00001 &&
        Math.abs(endpoint.y - program.keyPoints[1].positions.p1.y) < 0.00001 &&
        endpoint.directionDegrees ===
          program.keyPoints[1].positions.p1.directionDegrees,
      transitionBoundaryErrors: positionsBeforeEachKeyPoint.flatMap(
        (positions, keyPointIndex) =>
          positions.flatMap((position, performerIndex) => {
            const keyPoint = program.keyPoints[keyPointIndex + 1];
            const performerId = program.performers[performerIndex].id;
            const target = keyPoint.positions[performerId];
            const directionError = Math.abs(
              ((position.directionDegrees - target.directionDegrees + 540) %
                360) -
                180,
            );
            if (
              Math.abs(position.x - target.x) >= 0.05 ||
              Math.abs(position.y - target.y) >= 0.05 ||
              directionError >= 0.05
            ) {
              return [{
                keyPointId: keyPoint.id,
                performerId,
                position,
                target,
                directionError,
              }];
            }
            return [];
          }),
      ),
      openingGroupDirections,
      secondTransitionFacingUpward: ["p1", "p2", "p3", "p4"].every(
        (id) =>
          Math.abs(
            ((groupedFacingAtEndOfSecondTransition[id].directionDegrees +
              180) %
              360) -
              180,
          ) < 0.05,
      ),
      finalGroupDirections: middleGroupDirections,
      thirdTransitionKeepsFacing: [7000, 8000, 8999].every((timeMs) =>
        Object.values(
          calculations.getProgramPositionsAtTime(program, timeMs),
        ).every(({ directionDegrees }) => directionDegrees === 0),
      ),
      finalTransitionKeepsRelativeFacing: [
        9000, 10000, 10500, 11000, 11999, 12500, 15000, 17999,
      ]
        .map((timeMs) =>
          calculations.getProgramPositionsAtTime(program, timeMs),
        )
        .every(
          (positions) =>
            positions.p1.directionDegrees === positions.p3.directionDegrees &&
            positions.p2.directionDegrees === positions.p4.directionDegrees,
        ),
      finalTransitionRotatesAroundFixedOutsidePerformers:
        program.keyPoints[3].groups.every((group) => {
          const pivotId = group.id === "a-c-outside-turn" ? "p1" : "p4";
          const pivot = program.keyPoints[3].positions[pivotId];
          return (
            group.startPosition.x === group.endPosition.x &&
            group.startPosition.y === group.endPosition.y &&
            group.startPosition.x === pivot.x &&
            group.startPosition.y === pivot.y
          );
        }),
      fifthTransitionCentersKeepXAndFinishLower:
        finalTransition.groups.every((group) => {
          return (
            group.endPosition.x === group.startPosition.x &&
            group.endPosition.x === (group.id === "a-c-outside-turn" ? -7.5 : 7.5) &&
            group.endPosition.y === -4.5 &&
            group.endPosition.y < 3
          );
        }),
      fifthTransitionRotatesHalfTurnInContinuingDirections:
        finalTransition.groups[0].endPosition.directionDegrees === 90 &&
        finalTransition.groups[0].rotationDirection === "decreasing" &&
        finalTransition.groups[1].endPosition.directionDegrees === 270 &&
        finalTransition.groups[1].rotationDirection === "increasing",
      fifthTransitionCentersStayBetweenPerformers: [
        12000, 13500, 15000, 17999,
      ]
        .map((timeMs) => {
          const positions = calculations.getProgramPositionsAtTime(
            program,
            timeMs,
          );
          const groups = calculations.getGroupVisualizationsAtTime(
            program,
            timeMs,
          );
          return groups.every((group) => {
            const performerA = positions[group.id === "a-c-outside-turn" ? "p1" : "p2"];
            const performerB = positions[group.id === "a-c-outside-turn" ? "p3" : "p4"];
            return (
              Math.abs(group.position.x - (performerA.x + performerB.x) / 2) <
                0.00001 &&
              Math.abs(group.position.y - (performerA.y + performerB.y) / 2) <
                0.00001
            );
          });
        })
        .every(Boolean),
      fifthTransitionTypesAreArc: fifthTransitionGroups.every(
        (group) => group.transitionType === "arc",
      ),
      fifthTransitionMidpointOnCircle: fifthTransitionMidpointGroups.every(
        (group, index) => {
          const authored = fifthTransitionGroups[index];
          const midpointRadius = Math.hypot(
            group.position.x - authored.startPosition.x,
            group.position.y - authored.startPosition.y,
          );
          const endRadius = Math.hypot(
            group.position.x - authored.endPosition.x,
            group.position.y - authored.endPosition.y,
          );
          return Math.abs(midpointRadius - endRadius) < 0.00001;
        },
      ),
      fifthTransitionMidpointDiffersFromLinear:
        fifthTransitionMidpointGroups.every((group, index) => {
          const authored = fifthTransitionGroups[index];
          const linearMidpointX =
            (authored.startPosition.x + authored.endPosition.x) / 2;
          const linearMidpointY =
            (authored.startPosition.y + authored.endPosition.y) / 2;
          return (
            Math.hypot(
              group.position.x - linearMidpointX,
              group.position.y - linearMidpointY,
            ) > 1
          );
        }),
      olderProgramsDefaultToLinear: legacyProgram.keyPoints.every((keyPoint) =>
        keyPoint.groups.every(
          (group) => group.transitionType === "linear",
        ),
      ),
      finalGroupMembers: finalTransition.groups.map((group) =>
        [...group.performerIds].sort(),
      ),
      finalPositionsMatch:
        finalPositions.every(
          (position, index) =>
            Math.abs(
              position.x -
                finalKeyPoint.positions[program.performers[index].id].x,
            ) < 0.00001 &&
            Math.abs(
              position.y -
                finalKeyPoint.positions[program.performers[index].id].y,
            ) < 0.00001 &&
            position.directionDegrees ===
              finalKeyPoint.positions[program.performers[index].id]
                .directionDegrees,
        ),
      outsidePivotsStayFixed:
        program.keyPoints[4].positions.p1.x === -7.5 &&
        program.keyPoints[4].positions.p1.y === 8 &&
        program.keyPoints[4].positions.p4.x === 7.5 &&
        program.keyPoints[4].positions.p4.y === 8,
      partnersTurnUpward:
        program.keyPoints[4].positions.p3.x === -7.5 &&
        program.keyPoints[4].positions.p3.y === 13 &&
        program.keyPoints[4].positions.p2.x === 7.5 &&
        program.keyPoints[4].positions.p2.y === 13,
      groupColors: [beforeGroups, combinedGroup, finalOwnColor],
    };
  });

  expect(result).toEqual({
    sameProgram: true,
    formattedJson: true,
    invalidDataRejected: true,
    legacyMusicBarSize: 4,
    serializedMusicBarSize: 3,
    timelineLengthMs: 30000,
    midpointMoves: true,
    endpointMatchesGroup: true,
    transitionBoundaryErrors: [],
    openingGroupDirections: [90, 270],
    secondTransitionFacingUpward: true,
    finalGroupDirections: [315, 45],
    thirdTransitionKeepsFacing: true,
    finalTransitionKeepsRelativeFacing: true,
    finalTransitionRotatesAroundFixedOutsidePerformers: true,
    fifthTransitionCentersKeepXAndFinishLower: true,
    fifthTransitionRotatesHalfTurnInContinuingDirections: true,
    fifthTransitionCentersStayBetweenPerformers: true,
    fifthTransitionTypesAreArc: true,
    fifthTransitionMidpointOnCircle: true,
    fifthTransitionMidpointDiffersFromLinear: true,
    olderProgramsDefaultToLinear: true,
    finalGroupMembers: [
      ["p1", "p3"],
      ["p2", "p4"],
    ],
    finalPositionsMatch: true,
    outsidePivotsStayFixed: true,
    partnersTurnUpward: true,
    groupColors: ["#5a78b8", "#2e7657", "#5a78b8"],
  });
});
