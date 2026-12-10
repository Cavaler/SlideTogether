import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import JSZip from "jszip";

const audioSampleRate = 8_000;
const audioSampleDurationSeconds = 30;
const audioSampleDataLength =
  audioSampleRate * audioSampleDurationSeconds;
const silentAudioSample = Buffer.alloc(44 + audioSampleDataLength, 128);
silentAudioSample.write("RIFF", 0);
silentAudioSample.writeUInt32LE(36 + audioSampleDataLength, 4);
silentAudioSample.write("WAVE", 8);
silentAudioSample.write("fmt ", 12);
silentAudioSample.writeUInt32LE(16, 16);
silentAudioSample.writeUInt16LE(1, 20);
silentAudioSample.writeUInt16LE(1, 22);
silentAudioSample.writeUInt32LE(audioSampleRate, 24);
silentAudioSample.writeUInt32LE(audioSampleRate, 28);
silentAudioSample.writeUInt16LE(1, 32);
silentAudioSample.writeUInt16LE(8, 34);
silentAudioSample.write("data", 36);
silentAudioSample.writeUInt32LE(audioSampleDataLength, 40);

test.beforeEach(async ({ page }) => {
  await page.route("**/AUD.mp3", (route) =>
    route.fulfill({
      status: 200,
      contentType: "audio/wav",
      body: silentAudioSample,
    }),
  );
  await page.route("**/VBSsoul.lrc", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/plain",
      body: "[00:16.80]<00:16.80>pot-<00:17.45>ku (vas)\n",
    }),
  );
});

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
  await expect(timelineHeading.locator(".eyebrow")).toHaveText("TIMELINE");
  await expect(timelineHeading.locator("h2")).toHaveCount(0);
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
  await expect(page.locator(".key-point-marker").first()).toHaveCSS(
    "cursor",
    "pointer",
  );
  const verticalFit = await page.evaluate(() => ({
    viewportHeight: window.innerHeight,
    documentHeight: document.documentElement.scrollHeight,
    stageHeight: document.querySelector(".stage")?.getBoundingClientRect().height,
  }));
  expect(verticalFit.documentHeight).toBeLessThanOrEqual(
    verticalFit.viewportHeight,
  );
  expect(verticalFit.stageHeight).toBeGreaterThan(300);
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
      .map((marker) => {
        const markerRect = marker.getBoundingClientRect();
        const markerCenter = markerRect.left + markerRect.width / 2;
        const [minutes, seconds, tenths] = marker.title
          .match(/(\d{2}):(\d{2})\.(\d)/)!
          .slice(1)
          .map(Number);
        const timeRatio =
          (minutes * 60 + seconds + tenths / 10) / 30;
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

test("applies an AI proposal as one undoable program edit", async ({ page }) => {
  const source = await readFile(
    new URL("../public/index.json", import.meta.url),
    "utf8",
  );
  const proposedProgram = JSON.parse(source) as {
    name: string;
    performers: Array<{ name: string }>;
  };
  proposedProgram.name = "AI Edited Sequence";
  proposedProgram.performers[0].name = "Alex Edited";

  await page.route("https://api.openai.com/v1/responses", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer sk-test-key");
    const requestBody = route.request().postDataJSON() as {
      store: boolean;
      model: string;
      text: {
        format: {
          type: string;
          strict: boolean;
          schema: {
            required: string[];
            properties: {
              program: { type: string };
              changed: { type: string };
            };
          };
        };
      };
      input: Array<{ content: string }>;
    };
    expect(requestBody.store).toBe(false);
    expect(requestBody.model).toBe("gpt-6.1-terra");
    expect(requestBody.text.format.type).toBe("json_schema");
    expect(requestBody.text.format.strict).toBe(false);
    expect(requestBody.text.format.schema.required).toEqual([
      "summary",
      "changed",
    ]);
    expect(requestBody.text.format.schema.properties.program.type).toBe(
      "object",
    );
    expect(requestBody.text.format.schema.properties.changed.type).toBe(
      "boolean",
    );
    expect(requestBody.input[0].content).toContain(
      "SlideTogether's choreography editing assistant",
    );

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  summary: "Renamed the program and first skater.",
                  changed: true,
                  program: proposedProgram,
                }),
              },
            ],
          },
        ],
      }),
    });
  });

  await page.goto("/");
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
  const editing = page.getByRole("complementary", { name: "Editing" });
  await editing.getByRole("button", { name: "Ask AI to edit" }).click();

  const dialog = page.getByRole("dialog", {
    name: "Describe a program change",
  });
  await dialog.getByLabel("OpenAI API key").fill("sk-test-key");
  await expect(dialog.getByLabel("OpenAI model")).toHaveValue("gpt-6-luna");
  await expect(dialog.getByLabel("OpenAI model").locator("option")).toHaveText([
    "gpt-6-luna",
    "gpt-6.1-terra",
    "gpt-6.2-sol",
  ]);
  await dialog.getByLabel("OpenAI model").selectOption("gpt-6.1-terra");
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Rename the program and the first skater.");
  await dialog.getByRole("button", { name: "Generate proposal" }).click();
  await expect(
    dialog.getByText("Renamed the program and first skater.", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByText("The model reports program changes."),
  ).toBeVisible();
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Now describe a different edit.");
  await expect(
    dialog.getByText("Renamed the program and first skater.", { exact: true }),
  ).toBeVisible();
  await dialog.getByText("View model response").click();
  await expect(dialog.locator(".ai-edit-response pre")).toContainText(
    '"changed":true',
  );
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");

  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.locator(".program-name")).toHaveText("AI Edited Sequence");
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Alex Edited",
  );

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Alex",
  );
  await expect(page.getByRole("list", { name: "Performers" })).not.toContainText(
    "Alex Edited",
  );

  await editing.getByRole("button", { name: "Ask AI to edit" }).click();
  await expect(
    page.getByRole("dialog", { name: "Describe a program change" }).getByLabel(
      "OpenAI API key",
    ),
  ).toHaveValue("");
});

test("can save an unparseable OpenAI response", async ({ page }) => {
  const rawResponse = '{"summary":"Incomplete proposal"';
  await page.route("https://api.openai.com/v1/responses", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: rawResponse }],
          },
        ],
      }),
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Ask AI to edit" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Describe a program change",
  });
  await dialog.getByLabel("OpenAI API key").fill("sk-test-key");
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Move the first skater.");
  await dialog.getByRole("button", { name: "Generate proposal" }).click();

  await expect(dialog.getByRole("alert")).toContainText(
    "OpenAI returned invalid proposal JSON.",
  );
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save model response" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(
    "slidetogether-openai-response.txt",
  );
  expect(await readFile((await download.path())!, "utf8")).toBe(rawResponse);
});

test("shows only the summary for a no-change AI response", async ({ page }) => {
  const rawResponse = JSON.stringify({
    summary: "No valid program edit is needed.",
    changed: false,
  });
  await page.route("https://api.openai.com/v1/responses", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: rawResponse }],
          },
        ],
      }),
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Ask AI to edit" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Describe a program change",
  });
  await dialog.getByLabel("OpenAI API key").fill("sk-test-key");
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Make sure the program is valid.");
  await dialog.getByRole("button", { name: "Generate proposal" }).click();

  await expect(
    dialog.getByText("No valid program edit is needed.", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Apply changes" }),
  ).toHaveCount(0);
  await expect(dialog.locator(".ai-edit-change-status")).toHaveCount(0);
});

test("applies an AI JSON Patch proposal", async ({ page }) => {
  await page.route("https://api.openai.com/v1/responses", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  summary: "Renamed the first skater with a patch.",
                  changed: true,
                  patch: [
                    {
                      op: "replace",
                      path: "/performers/0/name",
                      value: "Patched Alex",
                    },
                  ],
                }),
              },
            ],
          },
        ],
      }),
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Ask AI to edit" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Describe a program change",
  });
  await dialog.getByLabel("OpenAI API key").fill("sk-test-key");
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Rename the first skater.");
  await dialog.getByRole("button", { name: "Generate proposal" }).click();
  await expect(
    dialog.getByText("Renamed the first skater with a patch.", { exact: true }),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "Apply changes" }).click();
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Patched Alex",
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("list", { name: "Performers" })).toContainText(
    "Alex",
  );
});

test("can save a response with an invalid program", async ({ page }) => {
  const rawResponse = JSON.stringify({
    summary: "Use an incomplete program.",
    changed: true,
    program: {
      rinkPreset: "iihf",
      performers: [],
      keyPoints: [],
      musicSegments: [],
    },
  });
  await page.route("https://api.openai.com/v1/responses", async (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: rawResponse }],
          },
        ],
      }),
    }),
  );

  await page.goto("/");
  await page.getByRole("button", { name: "Ask AI to edit" }).click();
  const dialog = page.getByRole("dialog", {
    name: "Describe a program change",
  });
  await dialog.getByLabel("OpenAI API key").fill("sk-test-key");
  await dialog
    .getByLabel("What would you like to change?")
    .fill("Change the program.");
  await dialog.getByRole("button", { name: "Generate proposal" }).click();

  await expect(dialog.getByRole("alert")).toContainText(
    'OpenAI returned an invalid program: program: missing "name"',
  );
  await expect(
    dialog.getByRole("button", { name: "Save model response" }),
  ).toBeVisible();
});

test("prefers a named program ZIP over its JSON file", async ({ page }) => {
  const source = await readFile(
    new URL("../public/index.json", import.meta.url),
    "utf8",
  );
  const program = JSON.parse(source) as { name: string };
  program.name = "ZIP program";
  const archive = new JSZip();
  archive.file("program.json", JSON.stringify(program));
  const archiveBuffer = await archive.generateAsync({ type: "nodebuffer" });
  let jsonRequested = false;

  await page.route("**/Synchrogaala.zip", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/zip",
      body: archiveBuffer,
    }),
  );
  await page.route("**/Synchrogaala.json", (route) => {
    jsonRequested = true;
    return route.fulfill({ status: 404 });
  });

  await page.goto("/Synchrogaala.html");

  await expect(page.locator(".program-name")).toHaveText("ZIP program");
  expect(jsonRequested).toBe(false);
});

test("falls back to a named program JSON file when its ZIP is missing", async ({
  page,
}) => {
  const source = await readFile(
    new URL("../public/index.json", import.meta.url),
    "utf8",
  );
  const program = JSON.parse(source) as { name: string };
  program.name = "JSON program";
  const requestedExtensions: string[] = [];

  await page.route("**/Synchrogaala.zip", (route) => {
    requestedExtensions.push(".zip");
    return route.fulfill({ status: 404 });
  });
  await page.route("**/Synchrogaala.json", (route) => {
    requestedExtensions.push(".json");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(program),
    });
  });

  await page.goto("/Synchrogaala.html");

  await expect(page.locator(".program-name")).toHaveText("JSON program");
  expect(requestedExtensions[0]).toBe(".zip");
  expect(requestedExtensions.at(-1)).toBe(".json");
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
  await expect(page.getByTestId("current-time")).toHaveText("00:01.0");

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
  await expect(page.getByTestId("current-time")).toHaveText("00:03.0");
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
  ).toHaveAttribute("fill", "#2e7657");

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "18110");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByTestId("performer-marker-p3").locator("circle"),
  ).toHaveAttribute("fill", "#5a78b8");
});

test("plays the sample audio from the current timeline position", async ({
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
    valueSetter?.call(input, "1500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByTestId("current-time")).toHaveText("00:01.5");

  const audio = page.locator("audio.audio-playback");
  const audioResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/AUD.mp3") && response.ok(),
  );
  await page.getByRole("button", { name: "Play preview" }).click();
  await audioResponse;
  await expect(audio).toHaveAttribute("src", "/AUD.mp3");
  await expect
    .poll(() =>
      audio.evaluate((element) => (element as HTMLAudioElement).currentTime),
    )
    .toBeGreaterThan(1.3);
  await expect
    .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).paused))
    .toBe(false);

  await page.getByRole("button", { name: "Pause preview" }).click();
  await expect
    .poll(() => audio.evaluate((element) => (element as HTMLAudioElement).paused))
    .toBe(true);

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
  await page.getByRole("button", { name: "Next beat" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:15.5");
  await page.getByRole("button", { name: "Previous beat" }).click();
  await expect(page.getByTestId("current-time")).toHaveText("00:14.8");
});

test("shows karaoke lyrics and highlights the word at the current time", async ({
  page,
}) => {
  const karaokeResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/VBSsoul.lrc") && response.ok(),
  );
  await page.goto("/");
  await karaokeResponse;

  const timeline = page.getByRole("slider", { name: "Program timeline" });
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

  await setTime(16800);
  const karaoke = page.getByLabel("Karaoke lyrics");
  await expect(karaoke).toContainText("pot-");
  await expect(karaoke.locator('[aria-current="true"]')).toHaveText("pot-");

  await setTime(17460);
  await expect(karaoke.locator('[aria-current="true"]')).toHaveText("ku (vas)");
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
  await page
    .getByRole("complementary", { name: "Editing" })
    .getByRole("button", { name: "Departing" })
    .click();
  const insertedGroups = page
    .getByRole("complementary", { name: "Skater roster" })
    .getByRole("list", { name: "Key point groups" });
  await expect(
    insertedGroups.getByRole("button", { name: "Group A+B" }),
  ).toBeVisible();
  await expect(
    insertedGroups.getByRole("button", { name: "Group C+D" }),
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
  await insertedMarker.scrollIntoViewIfNeeded();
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
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.keyboard.down("Control");
  await page.mouse.move(targetX, markerY);
  await page.mouse.up();
  await page.keyboard.up("Control");
  await page.keyboard.up("Shift");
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
  await page
    .getByRole("button", { name: "Go to key point at 00:18.0" })
    .click();
  await expect(
    page
      .getByRole("complementary", { name: "Editing" })
      .getByRole("button", { name: "Departing" }),
  ).toBeDisabled();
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
  const pageErrors: Error[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  const movedGroupMember = page.getByTestId("performer-marker-p2");
  const groupPositionBeforeMove = await movedGroupMember.getAttribute(
    "data-rink-x",
  );
  const movedGroupMemberBox = await movedGroupMember.boundingBox();
  if (!movedGroupMemberBox) {
    throw new Error("Inherited group member must be visible");
  }
  await page.mouse.move(
    movedGroupMemberBox.x + movedGroupMemberBox.width / 2,
    movedGroupMemberBox.y + movedGroupMemberBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    movedGroupMemberBox.x + movedGroupMemberBox.width / 2 + 25,
    movedGroupMemberBox.y + movedGroupMemberBox.height / 2,
  );
  await page.mouse.up();
  await expect(movedGroupMember).not.toHaveAttribute(
    "data-rink-x",
    groupPositionBeforeMove ?? "",
  );
  expect(pageErrors).toEqual([]);
  await setTime(21000);
  await expect(page.getByTestId("performer-marker-p1")).toHaveAttribute(
    "transform",
    finalPosition ?? "",
  );

  const properties = page.getByRole("complementary", { name: "Editing" });
  await page
    .getByRole("button", { name: "Go to key point at 00:18.0" })
    .click();
  await expect(properties.getByRole("button", { name: "Departing" })).toBeEnabled();
  await properties.getByRole("button", { name: "Departing" }).click();
  const inheritedGroups = page
    .getByRole("complementary", { name: "Skater roster" })
    .getByRole("list", { name: "Key point groups" });
  await expect(
    inheritedGroups.getByRole("button", { name: "Group A+C" }),
  ).toBeVisible();
  await expect(
    inheritedGroups.getByRole("button", { name: "Group B+D" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Go to key point at 00:25.0" })
    .click();
  await expect(properties.getByRole("button", { name: "Departing" })).toBeDisabled();
});

test("clicking the selected key point toggles its edit mode", async ({ page }) => {
  await page.goto("/");
  const properties = page.getByRole("complementary", { name: "Editing" });
  const arriving = properties.getByRole("button", { name: "Arriving" });
  const departing = properties.getByRole("button", { name: "Departing" });
  const firstKeyPoint = page.getByRole("button", {
    name: "Go to key point at 00:00.0",
  });

  await firstKeyPoint.click();
  await expect(firstKeyPoint).toHaveAttribute("aria-pressed", "true");
  await expect(departing).toHaveAttribute("aria-pressed", "true");
  await firstKeyPoint.click();
  await expect(departing).toHaveAttribute("aria-pressed", "true");

  const anotherKeyPoint = page.getByRole("button", {
    name: "Go to key point at 00:03.0",
  });
  await anotherKeyPoint.click();
  await expect(anotherKeyPoint).toHaveAttribute("aria-pressed", "true");
  await expect(arriving).toHaveAttribute("aria-pressed", "true");
  await anotherKeyPoint.click();
  await expect(departing).toHaveAttribute("aria-pressed", "true");

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "2000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "Add key point" }).click();
  const middleKeyPoint = page.getByRole("button", {
    name: "Go to key point at 00:02.0",
  });
  await expect(arriving).toHaveAttribute("aria-pressed", "true");
  await departing.click();
  await expect(departing).toHaveAttribute("aria-pressed", "true");
  await middleKeyPoint.click();
  await expect(arriving).toHaveAttribute("aria-pressed", "true");
  await middleKeyPoint.click();
  await expect(departing).toHaveAttribute("aria-pressed", "true");
});

test("key-point and group selection follow the playhead and active transition", async ({
  page,
}) => {
  await page.goto("/");

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await expect(timeline).toHaveAttribute("max", "30000");
  const seek = async (timeMs: number) => {
    await timeline.evaluate((element, value) => {
      const input = element as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, timeMs);
  };
  const firstKeyPoint = page.getByRole("button", {
    name: "Go to key point at 00:00.0",
  });
  const secondKeyPoint = page.getByRole("button", {
    name: "Go to key point at 00:03.0",
  });
  const editing = page.getByRole("complementary", { name: "Editing" });
  const groups = page
    .getByRole("complementary", { name: "Skater roster" })
    .getByRole("list", { name: "Key point groups" });
  const incomingGroup = groups.getByRole("button", {
    name: "Group A+B",
    exact: true,
  });
  const keyPointSection = editing.getByRole("region", { name: "Key point" });
  const selectionSection = editing.getByRole("region", {
    name: "Selected group or skater",
  });
  const p1 = page.getByTestId("performer-marker-p1");
  const p1Circle = p1.locator("circle");

  await seek(1000);
  await expect(keyPointSection).toHaveCount(0);
  await expect(firstKeyPoint).toHaveAttribute("aria-pressed", "false");
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "false");
  const p1Fill = await p1Circle.getAttribute("fill");
  await incomingGroup.click();
  await expect(incomingGroup).toHaveClass(/group-list-item-transition/);
  await expect(p1).toHaveClass(/performer-marker-transition/);
  await expect(p1).not.toHaveClass(/performer-marker-selected/);
  await expect(p1Circle).toHaveAttribute("fill", p1Fill ?? "");
  await expect(p1Circle).toHaveCSS("opacity", "1");

  await seek(2990);
  await expect(keyPointSection).toHaveCount(0);
  await expect(firstKeyPoint).toHaveAttribute("aria-pressed", "false");
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "false");
  await expect(incomingGroup).toHaveClass(/group-list-item-transition/);
  await expect(
    editing.getByText("Select a key point to edit this transition.", {
      exact: true,
    }),
  ).toHaveCount(0);
  await secondKeyPoint.click();
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "true");
  await expect(
    editing.getByRole("button", { name: "Arriving" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(incomingGroup).toHaveClass(/group-list-item-selected/);
  await expect(p1).toHaveClass(/performer-marker-selected/);

  await seek(1500);
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "false");
  await expect(incomingGroup).toHaveClass(/group-list-item-transition/);
  await expect(p1).toHaveClass(/performer-marker-transition/);

  await firstKeyPoint.click();
  await expect(firstKeyPoint).toHaveAttribute("aria-pressed", "true");
  await expect(
    editing.getByRole("button", { name: "Departing" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(incomingGroup).toHaveClass(/group-list-item-selected/);

  await seek(2990);
  await expect(keyPointSection).toHaveCount(0);
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "false");
  await expect(incomingGroup).toHaveClass(/group-list-item-transition/);
  await expect(
    editing.getByText("Select a key point to edit this transition.", {
      exact: true,
    }),
  ).toHaveCount(0);
  await secondKeyPoint.click();
  await expect(secondKeyPoint).toHaveAttribute("aria-pressed", "true");
  await expect(
    editing.getByRole("button", { name: "Arriving" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(incomingGroup).toHaveClass(/group-list-item-selected/);
  await expect(p1).toHaveClass(/performer-marker-selected/);

  await seek(4500);
  await expect(incomingGroup).toHaveCount(0);
  await expect(p1).not.toHaveClass(
    /performer-marker-selected|performer-marker-transition/,
  );
  await expect(selectionSection).toHaveCount(0);
  await seek(28000);
  await expect(keyPointSection).toHaveCount(0);
  await expect(selectionSection).toHaveCount(0);
  await expect(groups.locator("li")).toHaveCount(0);
  await expect(p1).not.toHaveClass(
    /performer-marker-selected|performer-marker-transition/,
  );
});

test("moves a selected key point only with Shift and left-drag", async ({
  page,
}) => {
  await page.goto("/");
  const marker = page.getByRole("button", {
    name: "Go to key point at 00:03.0",
  });

  await marker.click();
  await expect(marker).toHaveAttribute("aria-pressed", "true");
  await expect(marker).toHaveCSS("background-color", "rgb(36, 92, 61)");
  await expect(marker).toHaveCSS("cursor", "pointer");

  const box = await marker.boundingBox();
  if (!box) {
    throw new Error("Key point marker must be visible to test dragging");
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(marker).toHaveCSS("cursor", "pointer");
  await page.mouse.up();

  await page.keyboard.down("Shift");
  await expect(marker).toHaveCSS("cursor", "pointer");
  await expect(marker).toHaveCSS("outline-style", "none");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(marker).toHaveCSS("cursor", "grabbing");
  await page.mouse.move(
    box.x + box.width / 2 + 15,
    box.y + box.height / 2,
  );
  await page.mouse.up();
  await page.keyboard.up("Shift");

  const selectedMarker = page.locator(".key-point-marker-selected");
  await expect(selectedMarker).toHaveCount(1);
  await expect(selectedMarker).not.toHaveAttribute(
    "aria-label",
    "Go to key point at 00:03.0",
  );
});

test("allows direction editing for skaters and groups at the first key point", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();

  const properties = page.getByRole("complementary", { name: "Editing" });
  await page.getByRole("checkbox", { name: "Show group positions" }).check();
  await expect(properties.getByRole("button", { name: "Arriving" })).toBeDisabled();
  await expect(
    properties.getByRole("button", { name: "Departing" }),
  ).toHaveAttribute("aria-pressed", "true");

  const p1 = page.getByTestId("performer-marker-p1");
  const p2 = page.getByTestId("performer-marker-p2");
  await p1.click();
  const rotationKnob = page.getByTestId("performer-rotation-knob");
  await expect(rotationKnob).toBeVisible();
  const initialFacing = await p1.getAttribute("aria-label");
  const knobBounds = await rotationKnob.locator("circle").boundingBox();
  const p1Bounds = await p1.boundingBox();
  const p2Bounds = await p2.boundingBox();
  if (!knobBounds || !p1Bounds || !p2Bounds) {
    throw new Error("First-key-point rotation controls must be visible");
  }
  const groupCenterX =
    (p1Bounds.x + p1Bounds.width / 2 + p2Bounds.x + p2Bounds.width / 2) / 2;
  const groupCenterY =
    (p1Bounds.y + p1Bounds.height / 2 + p2Bounds.y + p2Bounds.height / 2) / 2;
  await page.mouse.move(
    knobBounds.x + knobBounds.width / 2,
    knobBounds.y + knobBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(groupCenterX + 30, groupCenterY - 30);
  await page.mouse.up();

  await expect(p1).not.toHaveAttribute("aria-label", initialFacing ?? "");
  const updatedFacing = await p1.getAttribute("aria-label");
  const updatedDegrees = updatedFacing?.match(/facing ([\d.]+)$/)?.[1];
  if (!updatedDegrees) {
    throw new Error("Rotated skater should expose its new facing direction");
  }
  await expect(p2).toHaveAttribute(
    "aria-label",
    new RegExp(`facing ${updatedDegrees}$`),
  );
  await expect(page.getByTestId("group-indicator-left-row")).toHaveAttribute(
    "aria-label",
    new RegExp(`facing ${updatedDegrees}$`),
  );

  const soloProgram = await page.evaluate(async () => {
    const program = JSON.parse(
      await (await fetch("/index.json")).text(),
    ) as { keyPoints: { groups: unknown[] }[] };
    program.keyPoints[0].groups = [];
    return JSON.stringify(program);
  });
  await page.getByTestId("program-file-input").setInputFiles({
    name: "solo-skater.json",
    mimeType: "application/json",
    buffer: Buffer.from(soloProgram),
  });
  await page
    .getByRole("dialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Discard and continue" })
    .click();
  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();
  await p1.click();
  await expect(rotationKnob).toBeVisible();
  const soloInitialFacing = await p1.getAttribute("aria-label");
  const soloKnobBounds = await rotationKnob.locator("circle").boundingBox();
  const soloMarkerBounds = await p1.boundingBox();
  if (!soloKnobBounds || !soloMarkerBounds) {
    throw new Error("Individual rotation controls must be visible");
  }
  await page.mouse.move(
    soloKnobBounds.x + soloKnobBounds.width / 2,
    soloKnobBounds.y + soloKnobBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    soloMarkerBounds.x + soloMarkerBounds.width / 2 + 20,
    soloMarkerBounds.y + soloMarkerBounds.height / 2 - 20,
  );
  await page.mouse.up();
  await expect(p1).not.toHaveAttribute("aria-label", soloInitialFacing ?? "");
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
      const source = await (await fetch("/index.json")).text();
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
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Imported-Routine.json");
  const downloadPath = await download.path();
  if (!downloadPath) {
    throw new Error("Export did not provide a downloaded file");
  }
  const exportedProgram = JSON.parse(
    await readFile(downloadPath, "utf8"),
  ) as {
    name: string;
    keyPoints: unknown[];
    musicSegments: { karaokeFile?: string }[];
  };
  expect(exportedProgram.name).toBe("Imported Routine");
  expect(exportedProgram.keyPoints).toHaveLength(6);
  expect(exportedProgram.musicSegments[0].karaokeFile).toBe(
    "VBSsoul.lrc",
  );

  const zipDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export ZIP" }).click();
  const zipDownload = await zipDownloadPromise;
  expect(zipDownload.suggestedFilename()).toBe("Imported-Routine.zip");
  const zipPath = await zipDownload.path();
  if (!zipPath) {
    throw new Error("ZIP export did not provide a downloaded file");
  }
  const archive = await JSZip.loadAsync(await readFile(zipPath));
  const audioEntry = archive.file("assets/AUD.mp3");
  const karaokeEntry = archive.file("assets/VBSsoul.lrc");
  expect(audioEntry).not.toBeNull();
  expect(karaokeEntry).not.toBeNull();
  expect((await audioEntry!.async("nodebuffer")).byteLength).toBeGreaterThan(0);
  expect(await karaokeEntry!.async("string")).toContain("<00:17.45>");

  await page.getByTestId("program-file-input").setInputFiles({
    name: "Imported-Routine.zip",
    mimeType: "application/zip",
    buffer: await readFile(zipPath),
  });
  await expect(page.locator(".program-name")).toHaveText("Imported Routine");
  const audio = page.locator("audio.audio-playback");
  await page.getByRole("button", { name: "Play preview" }).click();
  await expect(audio).toHaveAttribute("src", /^blob:/);
  await page.getByRole("button", { name: "Pause preview" }).click();
  const importedTimeline = page.getByRole("slider", {
    name: "Program timeline",
  });
  await importedTimeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "17460");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(
    page.getByLabel("Karaoke lyrics").locator('[aria-current="true"]'),
  ).toHaveText("ku (vas)");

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
  await expect
    .poll(() =>
      page.locator(".timeline-footer").evaluate((footer) => {
        const zoomControls = footer.querySelector(".timeline-zoom-controls");
        const playbackTimes = footer.querySelectorAll(".playback-time");
        const totalDuration = playbackTimes.item(playbackTimes.length - 1);
        return Boolean(
          zoomControls &&
            totalDuration &&
            zoomControls.nextElementSibling === totalDuration,
        );
      }),
    )
    .toBe(true);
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
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(page.locator(".program-name")).toHaveText("Practice");
  await expect(page.getByText("Unsaved changes")).toBeVisible();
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

test("warns before discarding unsaved changes", async ({ page }) => {
  await page.goto("/");

  await page.getByRole("button", { name: "New", exact: true }).click();
  const createDialog = page.getByRole("dialog", { name: "Create a program" });
  await createDialog.getByLabel("Program name").fill("Unsaved Practice");
  await createDialog.getByRole("button", { name: "Create program" }).click();
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  await page.getByRole("button", { name: "New", exact: true }).click();
  const discardDialog = page.getByRole("dialog", {
    name: "Discard your changes?",
  });
  await discardDialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.locator(".program-name")).toHaveText("Unsaved Practice");

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Discard and continue" })
    .click();
  const replacementDialog = page.getByRole("dialog", {
    name: "Create a program",
  });
  await replacementDialog.getByLabel("Program name").fill("Another Practice");
  await replacementDialog.getByRole("button", { name: "Create program" }).click();
  const exportPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  await exportPromise;
  await expect(page.getByText("Local workspace")).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit program" });
  await editDialog.getByLabel("Program name").fill("Edited Practice");
  await editDialog.getByRole("button", { name: "Save" }).click();

  const importedProgram = await page.evaluate(async () =>
    (await fetch("/index.json")).text(),
  );
  await page.getByTestId("program-file-input").setInputFiles({
    name: "replacement.json",
    mimeType: "application/json",
    buffer: Buffer.from(importedProgram),
  });
  await expect(
    page.getByRole("dialog", { name: "Discard your changes?" }),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Keep editing" })
    .click();
  await expect(page.locator(".program-name")).toHaveText("Edited Practice");

  await page.getByTestId("program-file-input").setInputFiles({
    name: "replacement.json",
    mimeType: "application/json",
    buffer: Buffer.from(importedProgram),
  });
  await page
    .getByRole("dialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Discard and continue" })
    .click();
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
  await expect(page.getByText("Local workspace")).toBeVisible();

  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Create a program" }),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Create a program" })
    .getByRole("button", { name: "Cancel" })
    .click();

  await page.getByRole("button", { name: "New", exact: true }).click();
  const reloadProgram = page.getByRole("dialog", {
    name: "Create a program",
  });
  await reloadProgram.getByLabel("Program name").fill("Reload Test");
  await reloadProgram.getByRole("button", { name: "Create program" }).click();
  const beforeUnloadDialog = page.waitForEvent("dialog");
  const reload = page.reload();
  const browserDialog = await beforeUnloadDialog;
  expect(browserDialog.type()).toBe("beforeunload");
  await browserDialog.accept();
  await reload;
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
});

test("resets rink and timeline views when creating or importing a program", async ({
  page,
}) => {
  await page.goto("/");

  const rinkViewport = page.locator(".rink-viewport");
  const timelineViewport = page.locator(".timeline-scroll-viewport");
  const zoomAndPanViews = async () => {
    for (let index = 0; index < 5; index += 1) {
      await page.getByRole("button", { name: "Zoom in rink" }).click();
    }
    for (let index = 0; index < 3; index += 1) {
      await page.getByRole("button", { name: "Zoom in timeline" }).click();
    }
    await expect(page.getByLabel("Rink zoom level")).toHaveText("4×");
    await expect(page.getByTestId("timeline-zoom-level")).toHaveText("8×");
    await rinkViewport.evaluate((element) => {
      element.scrollLeft = 80;
      element.scrollTop = 60;
    });
    await timelineViewport.evaluate((element) => {
      element.scrollLeft = 80;
    });
    await expect
      .poll(() =>
        rinkViewport.evaluate(
          (element) => element.scrollLeft > 0 && element.scrollTop > 0,
        ),
      )
      .toBe(true);
    await expect
      .poll(() => timelineViewport.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);
  };
  const expectViewsAtInitialPosition = async () => {
    await expect(page.getByLabel("Rink zoom level")).toHaveText("1×");
    await expect(page.getByTestId("timeline-zoom-level")).toHaveText("1×");
    await expect(rinkViewport).toHaveJSProperty("scrollLeft", 0);
    await expect(rinkViewport).toHaveJSProperty("scrollTop", 0);
    await expect(timelineViewport).toHaveJSProperty("scrollLeft", 0);
  };

  await zoomAndPanViews();
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a program" });
  await dialog.getByLabel("Program name").fill("Reset Test");
  await dialog.getByRole("button", { name: "Create program" }).click();
  await expectViewsAtInitialPosition();

  await zoomAndPanViews();
  const sampleProgram = await page.evaluate(async () =>
    (await fetch("/index.json")).text(),
  );
  await page.getByTestId("program-file-input").setInputFiles({
    name: "imported.json",
    mimeType: "application/json",
    buffer: Buffer.from(sampleProgram),
  });
  await page
    .getByRole("dialog", { name: "Discard your changes?" })
    .getByRole("button", { name: "Discard and continue" })
    .click();
  await expect(page.locator(".program-name")).toHaveText("Demo Sequence");
  await expectViewsAtInitialPosition();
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

test("drags performers on key points with grid snapping modifiers", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".topbar")).toHaveCSS("height", "56px");
  await expect(page.locator(".app-footer")).toHaveCount(0);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a program" });
  await dialog.getByLabel("Program name").fill("Drag test");
  await dialog.getByLabel("Number of skaters").fill("2");
  await dialog.getByRole("button", { name: "Create program" }).click();

  const gridToggle = page.getByRole("checkbox", { name: "Show grid" });
  await expect(gridToggle).not.toBeChecked();
  const grid = page.getByTestId("rink-grid");
  await expect(grid).toHaveCount(0);
  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();
  const p1 = page.getByTestId("performer-marker-p1");

  const dragMarker = async (
    controlPressed = false,
    dragX = 7,
    dragY = 5,
  ) => {
    const box = await p1.locator("circle").boundingBox();
    if (!box) {
      throw new Error("Performer marker must be visible");
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    if (controlPressed) {
      await page.keyboard.down("Control");
    }
    await page.mouse.down();
    await page.mouse.move(
      box.x + box.width / 2 + dragX,
      box.y + box.height / 2 + dragY,
    );
    await page.mouse.up();
    if (controlPressed) {
      await page.keyboard.up("Control");
    }
  };
  const position = async () =>
    p1.evaluate((element) => ({
      x: Number(element.getAttribute("data-rink-x")),
      y: Number(element.getAttribute("data-rink-y")),
    }));

  await gridToggle.check();
  await expect(grid).toBeVisible();
  await expect(grid.locator(".rink-grid-major")).toHaveCount(22);
  await expect(grid.locator(".rink-grid-minor")).toHaveCount(70);
  await dragMarker();
  const snappedPosition = await position();
  expect(Number.isInteger(snappedPosition.x)).toBe(true);
  expect(Number.isInteger(snappedPosition.y)).toBe(true);

  await dragMarker(true);
  const controlFreePosition = await position();
  expect(Number.isInteger(controlFreePosition.x)).toBe(false);
  expect(Number.isInteger(controlFreePosition.y)).toBe(false);

  await gridToggle.uncheck();
  await expect(gridToggle).not.toBeChecked();
  await expect(grid).toHaveCount(0);
  await dragMarker();
  const freePosition = await position();
  expect(Number.isInteger(freePosition.x)).toBe(false);
  expect(Number.isInteger(freePosition.y)).toBe(false);

  await dragMarker(true);
  const controlSnappedPosition = await position();
  expect(Number.isInteger(controlSnappedPosition.x)).toBe(true);
  expect(Number.isInteger(controlSnappedPosition.y)).toBe(true);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(p1).toHaveAttribute("data-rink-x", String(freePosition.x));
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(p1).toHaveAttribute("data-rink-x", String(controlSnappedPosition.x));

  await gridToggle.check();
  for (let index = 0; index < 4; index += 1) {
    await page.getByRole("button", { name: "Zoom in rink" }).click();
  }
  await expect(page.getByLabel("Rink zoom level")).toHaveText("3×");
  await expect(grid).toHaveAttribute("aria-label", "Half-meter rink grid");
  await expect(grid.locator(".rink-grid-major")).toHaveCount(22);
  await expect(grid.locator(".rink-grid-minor")).toHaveCount(160);
  await dragMarker(false, 25, 25);
  const halfMeterSnappedPosition = await position();
  expect(
    Math.abs(halfMeterSnappedPosition.x * 2 - Math.round(halfMeterSnappedPosition.x * 2)),
  ).toBeLessThan(0.001);
  expect(
    Math.abs(halfMeterSnappedPosition.y * 2 - Math.round(halfMeterSnappedPosition.y * 2)),
  ).toBeLessThan(0.001);
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(page.getByLabel("Rink zoom level")).toHaveText("4×");
  await expect(grid).toHaveAttribute("aria-label", "Half-meter rink grid");
  await expect(grid.locator(".rink-grid-minor")).toHaveCount(160);

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    valueSetter?.call(input, "500");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const positionAwayFromKeyPoint = await position();
  await dragMarker();
  await expect(p1).toHaveAttribute(
    "data-rink-x",
    String(positionAwayFromKeyPoint.x),
  );
  await expect(p1).toHaveAttribute(
    "data-rink-y",
    String(positionAwayFromKeyPoint.y),
  );
});

test("recomputes group endpoints from member positions when membership changes", async ({
  page,
}) => {
  await page.goto("/");

  const content = await page.evaluate(async () => {
    const program = JSON.parse(
      await (await fetch("/index.json")).text(),
    );
    program.name = "Group endpoint averages";
    program.performers = program.performers.slice(0, 2);
    program.keyPoints = program.keyPoints.map(
      (keyPoint: Record<string, unknown>, index: number) => ({
        ...keyPoint,
        positions:
          index === 0
            ? {
                p1: { x: -4, y: 0, directionDegrees: 350 },
                p2: { x: 4, y: 2, directionDegrees: 10 },
              }
            : index === 1
              ? {
                  p1: { x: 2, y: 4, directionDegrees: 350 },
                  p2: { x: 10, y: 6, directionDegrees: 10 },
                }
              : {
                  p1: { x: -2, y: 0, directionDegrees: 0 },
                  p2: { x: 2, y: 0, directionDegrees: 0 },
                },
        performerTransitions: {},
        groups: [],
      }),
    );
    return JSON.stringify(program);
  });
  await page.getByTestId("program-file-input").setInputFiles({
    name: "group-endpoint-averages.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });

  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();
  const properties = page.getByRole("complementary", { name: "Editing" });
  await properties.getByRole("button", { name: "Departing" }).click();
  await page.getByTestId("performer-marker-p1").click({ modifiers: ["Shift"] });
  await page.getByTestId("performer-marker-p2").click({ modifiers: ["Shift"] });

  const exportProgram = async () => {
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export JSON" }).click();
    const download = await downloadPromise;
    const path = await download.path();
    if (!path) {
      throw new Error("Export did not provide a downloaded file");
    }
    return JSON.parse(await readFile(path, "utf8")) as {
      keyPoints: {
        groups: {
          performerIds: string[];
          startPosition: { x: number; y: number; directionDegrees: number };
          endPosition: { x: number; y: number; directionDegrees: number };
        }[];
      }[];
    };
  };

  const groupedProgram = await exportProgram();
  const group = groupedProgram.keyPoints[0].groups[0];
  expect(group.performerIds).toEqual(["p1", "p2"]);
  expect(group.startPosition).toEqual({ x: 0, y: 1, directionDegrees: 0 });
  expect(group.endPosition).toEqual({ x: 6, y: 5, directionDegrees: 0 });

  await page.getByTestId("performer-marker-p1").click({ modifiers: ["Shift"] });
  const reducedGroup = (await exportProgram()).keyPoints[0].groups[0];
  expect(reducedGroup.performerIds).toEqual(["p2"]);
  expect(reducedGroup.startPosition).toEqual({
    x: 4,
    y: 2,
    directionDegrees: 10,
  });
  expect(reducedGroup.endPosition).toEqual({
    x: 10,
    y: 6,
    directionDegrees: 10,
  });
});

test("edits arriving and departing groups at selected key points", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "New", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Create a program" });
  await dialog.getByLabel("Program name").fill("Group edit test");
  await dialog.getByLabel("Number of skaters").fill("2");
  await dialog.getByRole("button", { name: "Create program" }).click();

  const roster = page.getByRole("complementary", { name: "Skater roster" });
  await roster.getByRole("button", { name: "Collapse skater list" }).click();
  await expect(page.getByRole("list", { name: "Performers" })).toHaveCount(0);
  await roster.getByRole("button", { name: "Expand skater list" }).click();

  const timeline = page.getByRole("slider", { name: "Program timeline" });
  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "2000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "Add key point" }).click();
  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();

  const properties = page.getByRole("complementary", { name: "Editing" });
  await expect(properties.locator(".panel-heading .eyebrow")).toHaveText(
    "EDITING",
  );
  await expect(properties.locator(".panel-heading h2")).toHaveCount(0);
  await expect(properties.locator("section").nth(0)).toHaveAttribute(
    "aria-label",
    "Key point",
  );
  const selectionSection = properties.getByRole("region", {
    name: "Selected group or skater",
  });
  await expect(selectionSection).toHaveCount(0);
  await expect(properties.getByRole("button", { name: "Arriving" })).toBeDisabled();
  await expect(properties.getByRole("button", { name: "Departing" })).toBeEnabled();
  await expect(
    properties.getByRole("group", { name: "Key point edit mode" }),
  ).toBeVisible();
  await properties.getByRole("button", { name: "Departing" }).click();
  await page.getByTestId("performer-marker-p1").click();
  await expect(page.getByTestId("performer-marker-p1")).toHaveClass(
    /performer-marker-selected/,
  );
  await expect(selectionSection).toBeVisible();
  await expect(properties.locator(".inspector-selected-name")).toHaveText(
    "Skater 1",
  );
  const skaterTransitionType = properties.getByRole("group", {
    name: "Skater transition type",
  });
  await expect(
    skaterTransitionType.getByRole("button", { name: "Linear clockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await skaterTransitionType
    .getByRole("button", { name: "Linear counterclockwise" })
    .click();
  await expect(
    skaterTransitionType.getByRole("button", {
      name: "Linear counterclockwise",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await skaterTransitionType
    .getByRole("button", { name: "Arc counterclockwise" })
    .click();
  await expect(
    skaterTransitionType.getByRole("button", {
      name: "Arc counterclockwise",
    }),
  ).toHaveAttribute("aria-pressed", "true");

  await page
    .getByRole("button", { name: "Go to key point at 00:02.0" })
    .click();
  await page.getByTestId("performer-marker-p1").click();
  const arrivingSkaterTransitionType = properties.getByRole("group", {
    name: "Skater transition type",
  });
  await expect(
    arrivingSkaterTransitionType.getByRole("button", {
      name: "Arc counterclockwise",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await arrivingSkaterTransitionType
    .getByRole("button", { name: "Linear counterclockwise" })
    .click();
  await expect(
    arrivingSkaterTransitionType.getByRole("button", {
      name: "Linear counterclockwise",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", { name: "Go to key point at 00:00.0" })
    .click();

  await page.getByTestId("performer-marker-p1").click({ modifiers: ["Shift"] });
  await page.getByTestId("performer-marker-p2").click({ modifiers: ["Shift"] });
  const groupRow = roster
    .getByRole("list", { name: "Key point groups" })
    .getByRole("button");
  await expect(groupRow).toHaveAccessibleName("Group 1+2");
  await expect(groupRow.locator(".group-list-color")).toHaveCSS(
    "background-color",
    "rgb(46, 118, 87)",
  );
  await expect(groupRow).toContainText("Skater 1, Skater 2");
  await expect(
    page.getByTestId("performer-marker-p1"),
  ).toHaveClass(/performer-marker-selected/);
  await expect(
    page.getByTestId("performer-marker-p2"),
  ).toHaveClass(/performer-marker-selected/);
  await expect(properties.locator(".inspector-selected-name")).toHaveText(
    "Skater 1, Skater 2",
  );
  await page.getByTestId("performer-marker-p1").click({ modifiers: ["Shift"] });
  await expect(groupRow).toHaveAccessibleName("Group 2");
  await expect(groupRow).toContainText("Skater 2");
  await expect(groupRow).not.toContainText("Skater 1");
  await page.getByTestId("performer-marker-p1").click({ modifiers: ["Shift"] });
  await expect(groupRow).toHaveAccessibleName("Group 1+2");
  await expect(groupRow).toContainText("Skater 1, Skater 2");
  const transitionType = properties.getByRole("group", {
    name: "Group transition type",
  });
  await expect(
    transitionType.getByRole("button", { name: "Linear clockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    await transitionType.locator(".transition-type-option").allTextContents(),
  ).toEqual(["Linear↻", "Linear↺", "Arc↻", "Arc↺"]);
  await transitionType
    .getByRole("button", { name: "Arc clockwise" })
    .click();
  await expect(
    transitionType.getByRole("button", { name: "Arc clockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await transitionType
    .getByRole("button", { name: "Arc counterclockwise" })
    .click();
  await expect(
    transitionType.getByRole("button", { name: "Arc counterclockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await transitionType
    .getByRole("button", { name: "Linear clockwise" })
    .click();
  await expect(
    transitionType.getByRole("button", { name: "Linear clockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(properties.getByText("MUSIC", { exact: true })).toHaveCount(0);

  await roster.getByRole("button", { name: "Collapse groups" }).click();
  await expect(roster.getByRole("list", { name: "Key point groups" })).toHaveCount(
    0,
  );
  await roster.getByRole("button", { name: "Expand groups" }).click();

  await timeline.evaluate((element) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input, "4000");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.getByRole("button", { name: "Add key point" }).click();

  await page
    .getByRole("button", { name: "Go to key point at 00:02.0" })
    .click();
  await properties.getByRole("button", { name: "Departing" }).click();
  await page.getByTestId("performer-marker-p2").click({ modifiers: ["Shift"] });
  await expect(roster.getByRole("button", { name: "Group 1" })).toBeVisible();
  await properties.getByRole("button", { name: "Arriving" }).click();
  await expect(properties.getByRole("button", { name: "Arriving" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const arrivingGroup = roster
    .getByRole("list", { name: "Key point groups" })
    .getByRole("button", { name: "Group 1+2" });
  await arrivingGroup.click();
  const arrivingTransitionType = properties.getByRole("group", {
    name: "Group transition type",
  });
  await expect(
    arrivingTransitionType.getByRole("button", { name: "Linear clockwise" }),
  ).toHaveAttribute("aria-pressed", "true");
  await arrivingTransitionType
    .getByRole("button", { name: "Arc counterclockwise" })
    .click();
  await expect(
    arrivingTransitionType.getByRole("button", {
      name: "Arc counterclockwise",
    }),
  ).toHaveAttribute("aria-pressed", "true");
  const gridToggle = page.getByRole("checkbox", { name: "Show grid" });
  await gridToggle.check();
  const groupPositionsToggle = page.getByRole("checkbox", {
    name: "Show group positions",
  });
  await groupPositionsToggle.check();
  await expect(page.getByTestId("group-indicator-group-1")).toBeVisible();
  await expect(
    page.getByTestId("group-indicator-group-1").locator("circle"),
  ).toHaveAttribute("stroke", "#2e7657");

  const p1 = page.getByTestId("performer-marker-p1");
  const p2 = page.getByTestId("performer-marker-p2");
  await expect(p2.locator("circle")).toHaveAttribute("fill", "#2e7657");
  await p1.click();
  const rotationKnob = page.getByTestId("performer-rotation-knob");
  await expect(rotationKnob).toBeVisible();
  const beforeP1 = await p1.evaluate((element) => ({
    x: Number(element.getAttribute("data-rink-x")),
    y: Number(element.getAttribute("data-rink-y")),
  }));
  const beforeP2 = await p2.evaluate((element) => ({
    x: Number(element.getAttribute("data-rink-x")),
    y: Number(element.getAttribute("data-rink-y")),
  }));
  const markerBox = await p1.boundingBox();
  if (!markerBox) throw new Error("Selected skater marker must be visible");
  await page.mouse.move(
    markerBox.x + markerBox.width / 2,
    markerBox.y + markerBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    markerBox.x + markerBox.width / 2 + 25,
    markerBox.y + markerBox.height / 2,
  );
  await page.mouse.up();

  const afterP1 = await p1.evaluate((element) => ({
    x: Number(element.getAttribute("data-rink-x")),
    y: Number(element.getAttribute("data-rink-y")),
  }));
  const afterP2 = await p2.evaluate((element) => ({
    x: Number(element.getAttribute("data-rink-x")),
    y: Number(element.getAttribute("data-rink-y")),
  }));
  expect(afterP1.x - beforeP1.x).toBe(afterP2.x - beforeP2.x);
  expect(afterP1.y - beforeP1.y).toBe(afterP2.y - beforeP2.y);
  expect(Number.isInteger(afterP1.x - beforeP1.x)).toBe(true);
  expect(Number.isInteger(afterP1.y - beforeP1.y)).toBe(true);

  const knobCircle = rotationKnob.locator("circle");
  const knobBox = await knobCircle.boundingBox();
  const p1Box = await p1.boundingBox();
  const p2Box = await p2.boundingBox();
  if (!knobBox || !p1Box || !p2Box) {
    throw new Error("Rotation knob and group markers must be visible");
  }
  const centerX =
    (p1Box.x + p1Box.width / 2 + p2Box.x + p2Box.width / 2) / 2;
  const centerY =
    (p1Box.y + p1Box.height / 2 + p2Box.y + p2Box.height / 2) / 2;
  await page.mouse.move(
    knobBox.x + knobBox.width / 2,
    knobBox.y + knobBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(centerX + 35, centerY);
  await page.mouse.up();
  const facingDegrees = async (marker: typeof p1) =>
    marker.locator(".performer-facing-line").evaluate((line) => {
      const x = Number(line.getAttribute("x2"));
      const y = Number(line.getAttribute("y2"));
      return (Math.atan2(x, -y) * 180) / Math.PI;
    });
  const p1Facing = await facingDegrees(p1);
  const p2Facing = await facingDegrees(p2);
  expect(p1Facing).toBeGreaterThan(0);
  expect(Math.abs(p1Facing / 15 - Math.round(p1Facing / 15))).toBeLessThan(
    0.001,
  );
  expect(p2Facing).toBeCloseTo(p1Facing, 3);
  const knobDirection = await rotationKnob
    .locator("line")
    .evaluate((line) => {
      const dx =
        Number(line.getAttribute("x2")) - Number(line.getAttribute("x1"));
      const dy =
        Number(line.getAttribute("y2")) - Number(line.getAttribute("y1"));
      return (Math.atan2(dx, -dy) * 180) / Math.PI;
    });
  expect(knobDirection).toBeCloseTo(p1Facing, 3);

  await roster.getByRole("button", { name: "Undo" }).click();
  await expect(p1).toHaveAttribute("aria-label", "Skater 1, facing 0");

  await page
    .getByRole("button", { name: "Go to key point at 00:04.0" })
    .click();
  await expect(properties.getByRole("button", { name: "Departing" })).toBeDisabled();
});

test("zooms, pans, and resets the rink and timeline views", async ({ page }) => {
  await page.goto("/");
  const rink = page.locator("svg.rink");
  const rinkViewport = page.locator(".rink-viewport");
  const rinkControls = page.getByRole("group", { name: "Rink zoom" });
  const timelineZoomControls = page.getByRole("group", {
    name: "Timeline zoom",
  });
  for (const controls of [rinkControls, timelineZoomControls]) {
    await expect(controls).toHaveClass(/zoom-controls/);
    await expect(controls.locator("button").first()).toHaveCSS("height", "25px");
    await expect(controls.locator("button").last()).toHaveCSS("height", "25px");
    await expect(controls.locator("output")).toHaveCSS("min-width", "34px");
  }
  await expect(rinkControls).toHaveCSS("position", "static");
  await expect
    .poll(() =>
      rinkControls.evaluate((element) =>
        Boolean(
          element.compareDocumentPosition(
            document.querySelector(".rink-viewport")!,
          ) & Node.DOCUMENT_POSITION_PRECEDING,
        ),
      ),
    )
    .toBe(true);

  const zoomLevel = page.getByLabel("Rink zoom level");
  await expect(zoomLevel).toHaveText("1×");
  await expect(rinkControls.locator("select")).toHaveCount(0);
  const documentHeightBeforeZoom = await page.evaluate(
    () => document.documentElement.scrollHeight,
  );
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(zoomLevel).toHaveText("1.2×");
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(zoomLevel).toHaveText("1.5×");
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(zoomLevel).toHaveText("2×");
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(zoomLevel).toHaveText("3×");
  await page.getByRole("button", { name: "Zoom in rink" }).click();
  await expect(zoomLevel).toHaveText("4×");
  await expect
    .poll(() =>
      rinkViewport.evaluate((element) => element.scrollWidth > element.clientWidth),
    )
    .toBe(true);
  await expect
    .poll(() =>
      rinkViewport.evaluate((element) => element.scrollHeight > element.clientHeight),
    )
    .toBe(true);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
    .toBe(documentHeightBeforeZoom);

  const rinkViewportBox = await rinkViewport.boundingBox();
  if (!rinkViewportBox) {
    throw new Error("Rink viewport must be visible to test right-drag panning");
  }
  await page.mouse.move(
    rinkViewportBox.x + rinkViewportBox.width / 2,
    rinkViewportBox.y + rinkViewportBox.height / 2,
  );
  await page.mouse.down({ button: "right" });
  await page.mouse.move(
    rinkViewportBox.x + rinkViewportBox.width / 2 - 60,
    rinkViewportBox.y + rinkViewportBox.height / 2 - 30,
  );
  await page.mouse.up({ button: "right" });
  await expect
    .poll(() =>
      rinkViewport.evaluate(
        (element) => element.scrollLeft > 0 || element.scrollTop > 0,
      ),
    )
    .toBe(true);

  await rinkControls.getByRole("button", { name: "Reset rink zoom" }).click();
  await expect(zoomLevel).toHaveText("1×");
  await expect(rinkViewport).toHaveJSProperty("scrollLeft", 0);
  await expect(rinkViewport).toHaveJSProperty("scrollTop", 0);

  const timeline = page.locator(".timeline-scroll-viewport");
  await page.getByRole("button", { name: "Zoom in timeline" }).click();
  await page.getByRole("button", { name: "Zoom in timeline" }).click();
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("4×");
  await expect
    .poll(() => timeline.evaluate((element) => element.scrollWidth > element.clientWidth))
    .toBe(true);
  const timelineBox = await timeline.boundingBox();
  if (!timelineBox) throw new Error("Timeline viewport must be visible");
  await page.mouse.move(
    timelineBox.x + timelineBox.width / 2,
    timelineBox.y + 5,
  );
  await page.mouse.down({ button: "right" });
  await page.mouse.move(
    timelineBox.x + timelineBox.width / 2 - 80,
    timelineBox.y + 5,
  );
  await page.mouse.up({ button: "right" });
  await expect.poll(() => timeline.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Reset timeline zoom and position" })
    .click();
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("1×");
  await expect(timeline).toHaveJSProperty("scrollLeft", 0);

  await page.mouse.move(
    timelineBox.x + timelineBox.width / 2,
    timelineBox.y + 5,
  );
  await page.mouse.wheel(0, -120);
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("2×");
  await page.mouse.wheel(0, 120);
  await expect(page.getByTestId("timeline-zoom-level")).toHaveText("1×");

  await page.getByRole("button", { name: "Zoom in rink" }).click();
  const box = await rink.boundingBox();
  if (!box) throw new Error("Rink must be visible to test mouse-wheel zoom");
  await rink.evaluate((element) => {
    const box = element.getBoundingClientRect();
    element.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        deltaY: -120,
      }),
    );
  });
  await expect(zoomLevel).toHaveText("1.5×");
  await page.getByRole("button", { name: "Reset rink zoom" }).click();
  await expect(zoomLevel).toHaveText("1×");
});

test("uses the rink scroll wheel only for zoom, never for scrolling", async ({
  page,
}) => {
  await page.goto("/");

  const rinkViewport = page.locator(".rink-viewport");
  for (let index = 0; index < 5; index += 1) {
    await page.getByRole("button", { name: "Zoom in rink" }).click();
  }
  await expect(page.getByLabel("Rink zoom level")).toHaveText("4×");
  await rinkViewport.evaluate((element) => {
    element.scrollTop = 50;
    element.scrollLeft = 50;
  });
  await expect(rinkViewport).toHaveJSProperty("scrollTop", 50);
  await expect(rinkViewport).toHaveJSProperty("scrollLeft", 50);

  const viewportBounds = await rinkViewport.boundingBox();
  if (!viewportBounds) {
    throw new Error("Rink viewport must be visible to test mouse-wheel behavior");
  }
  await page.mouse.move(
    viewportBounds.x + viewportBounds.width / 2,
    viewportBounds.y + viewportBounds.height / 2,
  );
  await page.mouse.wheel(0, -120);

  await expect(page.getByLabel("Rink zoom level")).toHaveText("4×");
  await expect(rinkViewport).toHaveJSProperty("scrollTop", 50);
  await expect(rinkViewport).toHaveJSProperty("scrollLeft", 50);
});

test("keeps skater graphics the same screen size when zooming the rink", async ({
  page,
}) => {
  await page.goto("/");

  const marker = page.getByTestId("performer-marker-p1");
  await expect(marker).toBeVisible();
  const initialBounds = await marker.boundingBox();
  if (!initialBounds) {
    throw new Error("Skater marker must be visible to test its zoom size");
  }

  for (let index = 0; index < 5; index += 1) {
    await page.getByRole("button", { name: "Zoom in rink" }).click();
  }
  await expect(page.getByLabel("Rink zoom level")).toHaveText("4×");

  const zoomedBounds = await marker.boundingBox();
  if (!zoomedBounds) {
    throw new Error("Zoomed skater marker must remain visible");
  }
  expect(Math.abs(zoomedBounds.width - initialBounds.width)).toBeLessThan(1);
  expect(Math.abs(zoomedBounds.height - initialBounds.height)).toBeLessThan(1);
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
    "Group left-row, facing 15",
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
        await (await fetch("/index.json")).text(),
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
  ).toHaveAttribute("aria-label", "Group a-c-outside-turn, facing 52.5");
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
    "Group a-c-outside-turn, facing 30",
  );
  await expect(
    page.getByTestId("group-indicator-b-d-outside-turn"),
  ).toHaveAttribute(
    "aria-label",
    "Group b-d-outside-turn, facing 30",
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

test("grouped performer positions adjust toward their keyed endpoint", async ({
  page,
}) => {
  await page.goto("/");

  const result = await page.evaluate(async () => {
    const [{ deserializeProgram }, calculations] = await Promise.all([
      import("/src/models/programJson.ts"),
      import("/src/models/programCalculations.ts"),
    ]);
    const program = deserializeProgram(
      await (await fetch("/index.json")).text(),
    );
    const target = program.keyPoints[1].positions.p1;
    const adjustedProgram = {
      ...program,
      keyPoints: program.keyPoints.map((keyPoint, index) =>
        index === 1
          ? {
              ...keyPoint,
              positions: {
                ...keyPoint.positions,
                p1: { ...keyPoint.positions.p1, x: target.x + 2 },
              },
            }
          : keyPoint,
      ),
    };
    const originalMidpoint = calculations.getPerformerPositionAtTime(
      program,
      "p1",
      1500,
    );
    const adjustedMidpoint = calculations.getPerformerPositionAtTime(
      adjustedProgram,
      "p1",
      1500,
    );
    const adjustedNearEndpoint = calculations.getPerformerPositionAtTime(
      adjustedProgram,
      "p1",
      2999,
    );

    return {
      midpointCorrection: adjustedMidpoint.x - originalMidpoint.x,
      targetX: target.x + 2,
      nearEndpointError: Math.abs(adjustedNearEndpoint.x - (target.x + 2)),
    };
  });

  expect(result.midpointCorrection).toBeCloseTo(1, 5);
  expect(result.nearEndpointError).toBeLessThan(0.01);
});

test("serializes and validates programs as JSON", async ({ page }) => {
  await page.goto("/");

  const result = await page.evaluate(async () => {
    const [{ deserializeProgram, serializeProgram }, calculations] =
      await Promise.all([
        import("/src/models/programJson.ts"),
        import("/src/models/programCalculations.ts"),
      ]);
    const source = await (await fetch("/index.json")).text();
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
    const getUngroupedPosition = (
      transitionType: "linear-cw" | "linear-ccw" | "arc-cw" | "arc-ccw",
    ) => {
      const keyPoints = program.keyPoints.map((keyPoint, index) => {
        if (index === 0) {
          return {
            ...keyPoint,
            groups: [],
            positions: {
              ...keyPoint.positions,
              p1: { ...keyPoint.positions.p1, directionDegrees: 0 },
            },
            performerTransitions: {
              ...keyPoint.performerTransitions,
              p1: transitionType,
            },
          };
        }
        if (index === 1) {
          return {
            ...keyPoint,
            positions: {
              ...keyPoint.positions,
              p1: { ...keyPoint.positions.p1, directionDegrees: 90 },
            },
          };
        }
        return keyPoint;
      });
      return calculations.getPerformerPositionAtTime(
        { ...program, keyPoints },
        "p1",
        1500,
      );
    };
    const ungroupedLinearCw = getUngroupedPosition("linear-cw");
    const ungroupedLinearCcw = getUngroupedPosition("linear-ccw");
    const ungroupedArcCw = getUngroupedPosition("arc-cw");
    const ungroupedArcCcw = getUngroupedPosition("arc-ccw");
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
    let unsafeAudioFileRejected = false;
    let incompleteTempoIntervalsRejected = false;

    try {
      deserializeProgram(JSON.stringify({ ...program, performers: [] }));
    } catch {
      invalidDataRejected = true;
    }
    try {
      deserializeProgram(
        JSON.stringify({
          ...program,
          musicSegments: [
            { ...program.musicSegments[0], audioFile: "../outside.mp3" },
          ],
        }),
      );
    } catch {
      unsafeAudioFileRejected = true;
    }
    try {
      deserializeProgram(
        JSON.stringify({
          ...program,
          musicSegments: [
            {
              ...program.musicSegments[0],
              tempoSegments: [
                { startMs: 1, bpm: 120, barSize: 4 },
              ],
            },
          ],
        }),
      );
    } catch {
      incompleteTempoIntervalsRejected = true;
    }
    const legacyProgram = deserializeProgram(
      JSON.stringify({
        ...program,
        keyPoints: program.keyPoints.map((keyPoint) => ({
          ...keyPoint,
          performerTransitions: undefined,
          groups: keyPoint.groups.map(({ transitionType, ...group }) => ({
            ...group,
            ...(transitionType === "arc-cw" || transitionType === "arc-ccw"
              ? {
                  rotationDirection:
                    transitionType === "arc-cw" ? "increasing" : "decreasing",
                }
              : {}),
          })),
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
      audioFilePreserved:
        reloaded.musicSegments[0].audioFile ===
        "AUD.mp3",
      unsafeAudioFileRejected,
      incompleteTempoIntervalsRejected,
      tempoIntervals: calculations
        .getMusicTempoIntervals(program)
        .map(({ startMs, endMs, bpm }) => ({ startMs, endMs, bpm })),
      legacyMusicBarSize: legacyMusicProgram.musicSegments[0].tempoSegments[0]
        .barSize,
      serializedMusicBarSize: deserializeProgram(
        JSON.stringify({
          ...program,
          musicSegments: [
            { startMs: 0, lengthMs: 1000, bpm: 120, barSize: 3 },
          ],
        }),
      ).musicSegments[0].tempoSegments[0].barSize,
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
        finalTransition.groups[0].transitionType === "arc-ccw" &&
        finalTransition.groups[1].endPosition.directionDegrees === 270 &&
        finalTransition.groups[1].transitionType === "arc-cw",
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
      fifthTransitionArcDirections: fifthTransitionGroups.map(
        (group) => group.transitionType,
      ),
      legacyArcDirections: deserializeProgram(
        JSON.stringify({
          ...program,
          keyPoints: program.keyPoints.map((keyPoint) => ({
            ...keyPoint,
            groups: keyPoint.groups.map((group) =>
              group.transitionType === "arc-cw" ||
              group.transitionType === "arc-ccw"
                ? {
                    ...group,
                    transitionType: "arc",
                    rotationDirection:
                      group.transitionType === "arc-cw"
                        ? "increasing"
                        : "decreasing",
                  }
                : group,
            ),
          })),
        }),
      ).keyPoints[4].groups.map((group) => group.transitionType),
      oppositeArcMidpoints: (() => {
        const group = program.keyPoints[4].groups[0];
        const transitionMidpoint =
          (program.keyPoints[4].timeMs + program.keyPoints[5].timeMs) / 2;
        const cw = calculations.getGroupVisualizationsAtTime(
          {
            ...program,
            keyPoints: program.keyPoints.map((keyPoint, index) =>
              index === 4
                ? {
                    ...keyPoint,
                    groups: [{ ...group, transitionType: "arc-cw" }],
                  }
                : keyPoint,
            ),
          },
          transitionMidpoint,
        )[0].position;
        const ccw = calculations.getGroupVisualizationsAtTime(
          {
            ...program,
            keyPoints: program.keyPoints.map((keyPoint, index) =>
              index === 4
                ? {
                    ...keyPoint,
                    groups: [{ ...group, transitionType: "arc-ccw" }],
                  }
                : keyPoint,
            ),
          },
          transitionMidpoint,
        )[0].position;
        return cw.x > group.startPosition.x && ccw.x < group.startPosition.x;
      })(),
      oppositeArcFacingDirections: (() => {
        const group = program.keyPoints[4].groups[0];
        const transitionMidpoint =
          (program.keyPoints[4].timeMs + program.keyPoints[5].timeMs) / 2;
        const facingGroup = {
          ...group,
          startPosition: { ...group.startPosition, directionDegrees: 0 },
          endPosition: { ...group.endPosition, directionDegrees: 90 },
        };
        const getFacing = (transitionType: "arc-cw" | "arc-ccw") =>
          calculations.getGroupVisualizationsAtTime(
            {
              ...program,
              keyPoints: program.keyPoints.map((keyPoint, index) =>
                index === 4
                  ? {
                      ...keyPoint,
                      groups: [{ ...facingGroup, transitionType }],
                    }
                  : keyPoint,
              ),
            },
            transitionMidpoint,
          )[0].position.directionDegrees;
        return [getFacing("arc-cw"), getFacing("arc-ccw")];
      })(),
      ungroupedTransitionFacingDirections: [
        ungroupedLinearCw.directionDegrees,
        ungroupedLinearCcw.directionDegrees,
        ungroupedArcCw.directionDegrees,
        ungroupedArcCcw.directionDegrees,
      ],
      ungroupedArcPathsDiffer: [
        [ungroupedArcCw, ungroupedLinearCw],
        [ungroupedArcCcw, ungroupedLinearCcw],
      ].every(
        ([arc, linear]) =>
          Math.hypot(arc.x - linear.x, arc.y - linear.y) > 0.1,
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
      olderProgramsDefaultToDirectionalLinear: legacyProgram.keyPoints
        .slice(0, -1)
        .every(
          (keyPoint) =>
            Object.values(keyPoint.performerTransitions).every((type) =>
              type.startsWith("linear-"),
            ) &&
            keyPoint.groups.every((group) =>
              group.transitionType.startsWith("linear-"),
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
    audioFilePreserved: true,
    unsafeAudioFileRejected: true,
    incompleteTempoIntervalsRejected: true,
    tempoIntervals: [
      { startMs: 0, endMs: 6410, bpm: 60 },
      { startMs: 6410, endMs: 30000, bpm: 92 },
    ],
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
    fifthTransitionArcDirections: ["arc-ccw", "arc-cw"],
    legacyArcDirections: ["arc-ccw", "arc-cw"],
    oppositeArcMidpoints: true,
    oppositeArcFacingDirections: [45, 225],
    ungroupedTransitionFacingDirections: [45, 225, 45, 225],
    ungroupedArcPathsDiffer: true,
    fifthTransitionMidpointOnCircle: true,
    fifthTransitionMidpointDiffersFromLinear: true,
    olderProgramsDefaultToDirectionalLinear: true,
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
