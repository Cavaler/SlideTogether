import editingSkill from "../assistant/editing-skill.md?raw";
import type { Program } from "./program";
import { deserializeProgram, serializeProgram } from "./programJson";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
export const OPENAI_MODELS = [
  "gpt-6-luna",
  "gpt-6.1-terra",
  "gpt-6.2-sol",
] as const;
export type OpenAiModel = (typeof OPENAI_MODELS)[number];

export interface ProgramEditProposal {
  summary: string;
  changed: boolean;
  program: Program | null;
  responseText: string;
}

type JsonPatchOperation = {
  op: "add" | "remove" | "replace" | "move" | "copy" | "test";
  path: string;
  from?: string;
  value?: unknown;
};

const proposalSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    changed: { type: "boolean" },
    program: { type: "object" },
    patch: {
      type: "array",
      items: {
        type: "object",
        properties: {
          op: {
            type: "string",
            enum: ["add", "remove", "replace", "move", "copy", "test"],
          },
          path: { type: "string" },
          from: { type: "string" },
          value: {},
        },
        required: ["op", "path"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "changed"],
  additionalProperties: false,
} as const;

export class ProgramEditParseError extends Error {
  readonly responseText: string;

  constructor(message: string, responseText: string) {
    super(message);
    this.name = "ProgramEditParseError";
    this.responseText = responseText;
  }
}

export function getProgramEditFailureResponse(error: unknown): string | null {
  if (
    typeof error === "object" &&
    error !== null &&
    "responseText" in error &&
    typeof error.responseText === "string"
  ) {
    return error.responseText;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneJson<T>(value: T): T {
  return structuredClone(value);
}

function parsePointer(path: string): string[] {
  if (path === "") {
    return [];
  }
  if (!path.startsWith("/")) {
    throw new Error(`Invalid JSON Patch path "${path}"`);
  }
  return path
    .slice(1)
    .split("/")
    .map((token) => token.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function getPatchValue(document: unknown, path: string): unknown {
  const tokens = parsePointer(path);
  let current = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      const index = Number(token);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        throw new Error(`JSON Patch path does not exist: "${path}"`);
      }
      current = current[index];
    } else if (isRecord(current) && Object.hasOwn(current, token)) {
      current = current[token];
    } else {
      throw new Error(`JSON Patch path does not exist: "${path}"`);
    }
  }
  return current;
}

function getPatchParent(
  document: unknown,
  path: string,
): { parent: Record<string, unknown> | unknown[]; key: string } {
  const tokens = parsePointer(path);
  if (tokens.length === 0) {
    throw new Error("The program root cannot be directly patched");
  }
  const key = tokens.pop()!;
  const parent = tokens.length === 0
    ? document
    : getPatchValue(document, `/${tokens.map((token) =>
        token.replace(/~/g, "~0").replace(/\//g, "~1"),
      ).join("/")}`);
  if (!isRecord(parent) && !Array.isArray(parent)) {
    throw new Error(`JSON Patch parent is not a container: "${path}"`);
  }
  return { parent, key };
}

function addPatchValue(document: unknown, path: string, value: unknown): void {
  const { parent, key } = getPatchParent(document, path);
  if (Array.isArray(parent)) {
    if (key === "-") {
      parent.push(cloneJson(value));
      return;
    }
    const index = Number(key);
    if (!/^(0|[1-9]\d*)$/.test(key) || index > parent.length) {
      throw new Error(`Invalid JSON Patch array index in "${path}"`);
    }
    parent.splice(index, 0, cloneJson(value));
  } else {
    parent[key] = cloneJson(value);
  }
}

function removePatchValue(document: unknown, path: string): unknown {
  const { parent, key } = getPatchParent(document, path);
  if (Array.isArray(parent)) {
    const index = Number(key);
    if (!/^(0|[1-9]\d*)$/.test(key) || index >= parent.length) {
      throw new Error(`Invalid JSON Patch array index in "${path}"`);
    }
    return parent.splice(index, 1)[0];
  }
  if (!Object.hasOwn(parent, key)) {
    throw new Error(`JSON Patch path does not exist: "${path}"`);
  }
  const value = parent[key];
  delete parent[key];
  return value;
}

function applyJsonPatch(program: Program, patch: JsonPatchOperation[]): unknown {
  const document: unknown = cloneJson(program);
  for (const operation of patch) {
    switch (operation.op) {
      case "add":
        addPatchValue(document, operation.path, operation.value);
        break;
      case "remove":
        removePatchValue(document, operation.path);
        break;
      case "replace": {
        const previous = removePatchValue(document, operation.path);
        void previous;
        addPatchValue(document, operation.path, operation.value);
        break;
      }
      case "move": {
        if (!operation.from) {
          throw new Error('JSON Patch "move" requires "from"');
        }
        if (
          operation.path !== operation.from &&
          operation.path.startsWith(`${operation.from}/`)
        ) {
          throw new Error("JSON Patch cannot move a value into itself");
        }
        const value = removePatchValue(document, operation.from);
        addPatchValue(document, operation.path, value);
        break;
      }
      case "copy":
        if (!operation.from) {
          throw new Error('JSON Patch "copy" requires "from"');
        }
        addPatchValue(
          document,
          operation.path,
          getPatchValue(document, operation.from),
        );
        break;
      case "test":
        if (
          JSON.stringify(getPatchValue(document, operation.path)) !==
          JSON.stringify(operation.value)
        ) {
          throw new Error(`JSON Patch test failed at "${operation.path}"`);
        }
        break;
    }
  }
  return document;
}

function getResponseText(value: unknown): string {
  if (!isRecord(value)) {
    throw new Error("OpenAI returned an invalid response.");
  }

  if (value.status === "incomplete") {
    const details = isRecord(value.incomplete_details)
      ? value.incomplete_details
      : null;
    const reason =
      details && typeof details.reason === "string"
        ? ` (${details.reason})`
        : "";
    throw new Error(`OpenAI did not complete the proposal${reason}.`);
  }
  if (value.status === "failed") {
    const responseError = isRecord(value.error) ? value.error : null;
    throw new Error(
      responseError && typeof responseError.message === "string"
        ? responseError.message
        : "OpenAI could not complete the proposal.",
    );
  }

  if (Array.isArray(value.output)) {
    for (const item of value.output) {
      if (!isRecord(item) || !Array.isArray(item.content)) {
        continue;
      }

      for (const content of item.content) {
        if (!isRecord(content)) {
          continue;
        }
        if (
          content.type === "refusal" &&
          typeof content.refusal === "string"
        ) {
          throw new Error(`OpenAI declined the request: ${content.refusal}`);
        }
        if (
          content.type === "output_text" &&
          typeof content.text === "string"
        ) {
          return content.text;
        }
      }
    }
  }

  throw new Error("OpenAI did not return a proposal.");
}

export async function requestProgramEdit(
  apiKey: string,
  program: Program,
  prompt: string,
  model: OpenAiModel,
  signal?: AbortSignal,
): Promise<ProgramEditProposal> {
  if (!apiKey.trim()) {
    throw new Error("Enter an OpenAI API key.");
  }
  if (!prompt.trim()) {
    throw new Error("Describe the program change you want.");
  }

  const response = await fetch(OPENAI_RESPONSES_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      store: false,
      text: {
        format: {
          type: "json_schema",
          name: "slidetogether_program_edit",
          strict: false,
          schema: proposalSchema,
        },
      },
      input: [
        { role: "developer", content: editingSkill },
        {
          role: "user",
          content: `Request:\n${prompt.trim()}\n\nCurrent program:\n${serializeProgram(program)}`,
        },
      ],
    }),
    signal,
  });

  const responseBody = await response.text();
  let responseData: unknown;
  try {
    responseData = JSON.parse(responseBody) as unknown;
  } catch {
    if (!response.ok) {
      throw new Error(
        `OpenAI request failed (${response.status}): ${responseBody || response.statusText}`,
      );
    }
    throw new Error("OpenAI returned an unreadable response.");
  }

  if (!response.ok) {
    const apiError =
      isRecord(responseData) && isRecord(responseData.error)
        ? responseData.error
        : null;
    const message =
      apiError && typeof apiError.message === "string"
        ? apiError.message
        : `OpenAI request failed (${response.status}).`;
    throw new Error(message);
  }

  const responseText = getResponseText(responseData);
  let proposalData: unknown;
  try {
    proposalData = JSON.parse(responseText) as unknown;
  } catch (error) {
    const detail =
      error instanceof Error ? ` ${error.message}` : "";
    throw new ProgramEditParseError(
      `OpenAI returned invalid proposal JSON.${detail}`,
      responseText,
    );
  }

  if (
    !isRecord(proposalData) ||
    typeof proposalData.summary !== "string" ||
    proposalData.summary.trim().length === 0 ||
    typeof proposalData.changed !== "boolean"
  ) {
    throw new ProgramEditParseError(
      "OpenAI returned a proposal in an unexpected format.",
      responseText,
    );
  }

  if (!proposalData.changed) {
    if (
      proposalData.program !== undefined ||
      proposalData.patch !== undefined
    ) {
      throw new ProgramEditParseError(
        'OpenAI returned edit content while "changed" is false.',
        responseText,
      );
    }

    return {
      summary: proposalData.summary,
      changed: false,
      program: null,
      responseText,
    };
  }

  const hasProgram = isRecord(proposalData.program);
  const hasPatch = Array.isArray(proposalData.patch);
  if (hasProgram === hasPatch) {
    throw new ProgramEditParseError(
      "Changed proposals must contain either one complete program or one patch.",
      responseText,
    );
  }

  try {
    const updatedValue = hasProgram
      ? proposalData.program
      : applyJsonPatch(
          program,
          (proposalData.patch as unknown[]).map((operation, index) => {
            if (
              !isRecord(operation) ||
              !["add", "remove", "replace", "move", "copy", "test"].includes(
                String(operation.op),
              ) ||
              typeof operation.path !== "string"
            ) {
              throw new Error(`Invalid patch operation at index ${index}`);
            }
            return operation as JsonPatchOperation;
          }),
        );
    const updatedProgram = deserializeProgram(JSON.stringify(updatedValue));
    const actuallyChanged =
      serializeProgram(updatedProgram) !== serializeProgram(program);
    if (actuallyChanged !== proposalData.changed) {
      throw new Error(
        `"changed" is ${String(proposalData.changed)}, but the program was${actuallyChanged ? "" : " not"} changed`,
      );
    }

    return {
      summary: proposalData.summary,
      changed: proposalData.changed,
      program: updatedProgram,
      responseText,
    };
  } catch (error) {
    throw new ProgramEditParseError(
      error instanceof Error
        ? `OpenAI returned an invalid program: ${error.message}`
        : "OpenAI returned an invalid program.",
      responseText,
    );
  }
}
