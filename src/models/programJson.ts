import type {
  GroupPosition,
  KeyPoint,
  MusicSegment,
  MusicTempoSegment,
  Performer,
  PerformerGroup,
  PerformerPosition,
  Program,
  TransitionType,
} from "./program";

const MAX_PERFORMERS = 20;
const MAX_PROGRAM_LENGTH_MS = 5 * 60 * 1000;

export class ProgramFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProgramFormatError";
  }
}

function fail(path: string, message: string): never {
  throw new ProgramFormatError(`${path}: ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordAt(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) {
    fail(path, "expected an object");
  }
  return value;
}

function arrayAt(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    fail(path, "expected an array");
  }
  return value;
}

function exactKeys(
  value: Record<string, unknown>,
  keys: string[],
  path: string,
  optionalKeys: string[] = [],
): void {
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) {
      fail(path, `missing "${key}"`);
    }
  }

  for (const key of Object.keys(value)) {
    if (!keys.includes(key) && !optionalKeys.includes(key)) {
      fail(path, `unexpected "${key}"`);
    }
  }
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(path, "expected a non-empty string");
  }
  return value;
}

function finiteNumberAt(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "expected a finite number");
  }
  return value;
}

function integerAt(value: unknown, path: string): number {
  const number = finiteNumberAt(value, path);
  if (!Number.isInteger(number)) {
    fail(path, "expected an integer");
  }
  return number;
}

function validatePerformer(value: unknown, path: string): Performer {
  const performer = recordAt(value, path);
  exactKeys(performer, ["id", "name", "abbreviation", "color"], path, [
    "pictogram",
  ]);
  const abbreviation = stringAt(
    performer.abbreviation,
    `${path}.abbreviation`,
  );
  if (Array.from(abbreviation).length > 3) {
    fail(`${path}.abbreviation`, "must contain at most three characters");
  }

  return {
    id: stringAt(performer.id, `${path}.id`),
    name: stringAt(performer.name, `${path}.name`),
    abbreviation,
    color: stringAt(performer.color, `${path}.color`),
  };
}

function validatePerformerPosition(
  value: unknown,
  path: string,
): PerformerPosition {
  const position = recordAt(value, path);
  exactKeys(position, ["x", "y", "directionDegrees"], path);

  return {
    x: finiteNumberAt(position.x, `${path}.x`),
    y: finiteNumberAt(position.y, `${path}.y`),
    directionDegrees: finiteNumberAt(
      position.directionDegrees,
      `${path}.directionDegrees`,
    ),
  };
}

function validateGroupPosition(value: unknown, path: string): GroupPosition {
  return validatePerformerPosition(value, path);
}

function legacyTransitionType(
  startDegrees: number,
  endDegrees: number,
  rotationDirection?: "increasing" | "decreasing",
  arc = false,
): TransitionType {
  let directionChange = ((endDegrees - startDegrees + 540) % 360) - 180;
  if (directionChange === -180) {
    directionChange = 180;
  }
  if (Math.abs(directionChange) === 180 && rotationDirection) {
    directionChange = rotationDirection === "increasing" ? 180 : -180;
  }
  if (directionChange < 0) {
    return arc ? "arc-ccw" : "linear-ccw";
  }
  return arc ? "arc-cw" : "linear-cw";
}

function transitionTypeAt(value: unknown, path: string): TransitionType {
  if (
    value === "linear-cw" ||
    value === "linear-ccw" ||
    value === "arc-cw" ||
    value === "arc-ccw"
  ) {
    return value;
  }
  fail(path, 'expected "linear-cw", "linear-ccw", "arc-cw", or "arc-ccw"');
}

function validateGroup(value: unknown, path: string): PerformerGroup {
  const group = recordAt(value, path);
  exactKeys(
    group,
    [
      "id",
      "performerIds",
      "startPosition",
      "endPosition",
      "endScaleX",
      "endScaleY",
    ],
    path,
    ["transitionType", "rotationDirection"],
  );

  const performerIds = arrayAt(group.performerIds, `${path}.performerIds`).map(
    (id, index) => stringAt(id, `${path}.performerIds[${index}]`),
  );
  if (performerIds.length === 0) {
    fail(`${path}.performerIds`, "a group must contain at least one performer");
  }
  if (new Set(performerIds).size !== performerIds.length) {
    fail(`${path}.performerIds`, "performer IDs must be unique");
  }

  const endScaleX = finiteNumberAt(group.endScaleX, `${path}.endScaleX`);
  const endScaleY = finiteNumberAt(group.endScaleY, `${path}.endScaleY`);
  if (endScaleX <= 0 || endScaleY <= 0) {
    fail(path, "group scales must be greater than zero");
  }
  const rotationDirection = group.rotationDirection;
  if (
    rotationDirection !== undefined &&
    rotationDirection !== "increasing" &&
    rotationDirection !== "decreasing"
  ) {
    fail(
      `${path}.rotationDirection`,
      'expected "increasing" or "decreasing"',
    );
  }
  const startPosition = validateGroupPosition(
    group.startPosition,
    `${path}.startPosition`,
  );
  const endPosition = validateGroupPosition(
    group.endPosition,
    `${path}.endPosition`,
  );
  const storedTransitionType = group.transitionType;
  const transitionType =
    storedTransitionType === undefined || storedTransitionType === "linear"
      ? legacyTransitionType(
          startPosition.directionDegrees,
          endPosition.directionDegrees,
          rotationDirection,
        )
      : storedTransitionType === "arc"
        ? legacyTransitionType(
            startPosition.directionDegrees,
            endPosition.directionDegrees,
            rotationDirection,
            true,
          )
        : transitionTypeAt(storedTransitionType, `${path}.transitionType`);

  return {
    id: stringAt(group.id, `${path}.id`),
    performerIds,
    transitionType,
    startPosition,
    endPosition,
    endScaleX,
    endScaleY,
  };
}

function validateKeyPoint(value: unknown, path: string): KeyPoint {
  const keyPoint = recordAt(value, path);
  exactKeys(
    keyPoint,
    ["id", "timeMs", "positions", "groups"],
    path,
    ["performerTransitions"],
  );

  const positionsRecord = recordAt(keyPoint.positions, `${path}.positions`);
  const positions: Record<string, PerformerPosition> = {};
  for (const [performerId, position] of Object.entries(positionsRecord)) {
    positions[performerId] = validatePerformerPosition(
      position,
      `${path}.positions.${performerId}`,
    );
  }
  const performerTransitions: Record<string, TransitionType> = {};
  if (keyPoint.performerTransitions !== undefined) {
    const transitionRecord = recordAt(
      keyPoint.performerTransitions,
      `${path}.performerTransitions`,
    );
    for (const [performerId, transitionType] of Object.entries(
      transitionRecord,
    )) {
      performerTransitions[performerId] = transitionTypeAt(
        transitionType,
        `${path}.performerTransitions.${performerId}`,
      );
    }
  }

  return {
    id: stringAt(keyPoint.id, `${path}.id`),
    timeMs: integerAt(keyPoint.timeMs, `${path}.timeMs`),
    positions,
    performerTransitions,
    groups: arrayAt(keyPoint.groups, `${path}.groups`).map((group, index) =>
      validateGroup(group, `${path}.groups[${index}]`),
    ),
  };
}

function validateMusicSegment(value: unknown, path: string): MusicSegment {
  const segment = recordAt(value, path);
  exactKeys(segment, ["startMs", "lengthMs"], path, [
    "barSize",
    "audioFile",
    "karaokeFile",
    "bpm",
    "tempoSegments",
  ]);

  const startMs = integerAt(segment.startMs, `${path}.startMs`);
  const lengthMs = integerAt(segment.lengthMs, `${path}.lengthMs`);
  if (startMs < 0 || lengthMs <= 0 || startMs + lengthMs > MAX_PROGRAM_LENGTH_MS) {
    fail(path, "music segment must fit within the five-minute program limit");
  }
  let tempoSegments: MusicTempoSegment[];
  if (segment.tempoSegments !== undefined) {
    if (segment.bpm !== undefined || segment.barSize !== undefined) {
      fail(path, "use either tempoSegments or legacy BPM fields, not both");
    }
    tempoSegments = arrayAt(
      segment.tempoSegments,
      `${path}.tempoSegments`,
    ).map((tempoSegment, index) =>
      validateMusicTempoSegment(
        tempoSegment,
        `${path}.tempoSegments[${index}]`,
      ),
    );
    if (tempoSegments.length === 0) {
      fail(`${path}.tempoSegments`, "must contain at least one tempo segment");
    }
    if (tempoSegments[0].startMs !== startMs) {
      fail(
        `${path}.tempoSegments[0].startMs`,
        "first tempo segment must start with its music segment",
      );
    }
    for (let index = 0; index < tempoSegments.length; index += 1) {
      const tempoSegment = tempoSegments[index];
      if (
        tempoSegment.startMs < startMs ||
        tempoSegment.startMs >= startMs + lengthMs
      ) {
        fail(
          `${path}.tempoSegments[${index}].startMs`,
          "tempo segment start must be within its music segment",
        );
      }
      if (
        index > 0 &&
        tempoSegment.startMs <= tempoSegments[index - 1].startMs
      ) {
        fail(
          `${path}.tempoSegments[${index}].startMs`,
          "tempo segment start times must be strictly increasing",
        );
      }
    }
  } else {
    if (segment.bpm === undefined) {
      fail(path, 'missing "tempoSegments"');
    }
    const bpm = finiteNumberAt(segment.bpm, `${path}.bpm`);
    const barSize =
      segment.barSize === undefined
        ? 4
        : integerAt(segment.barSize, `${path}.barSize`);
    if (bpm <= 0) {
      fail(`${path}.bpm`, "BPM must be greater than zero");
    }
    if (barSize < 1 || barSize > 16) {
      fail(`${path}.barSize`, "bar size must be between 1 and 16 beats");
    }
    tempoSegments = [{ startMs, bpm, barSize }];
  }

  const audioFile =
    segment.audioFile === undefined
      ? undefined
      : stringAt(segment.audioFile, `${path}.audioFile`);
  if (
    audioFile !== undefined &&
    (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(mp3|m4a|aac|wav|ogg|webm)$/i.test(
      audioFile,
    ) ||
      audioFile.includes(".."))
  ) {
    fail(
      `${path}.audioFile`,
      "must be a supported audio filename without a directory path",
    );
  }

  const karaokeFile =
    segment.karaokeFile === undefined
      ? undefined
      : stringAt(segment.karaokeFile, `${path}.karaokeFile`);
  if (
    karaokeFile !== undefined &&
    (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.lrc$/i.test(karaokeFile) ||
      karaokeFile.includes(".."))
  ) {
    fail(
      `${path}.karaokeFile`,
      "must be an LRC filename without a directory path",
    );
  }

  return { startMs, lengthMs, tempoSegments, audioFile, karaokeFile };
}

function validateMusicTempoSegment(
  value: unknown,
  path: string,
): MusicTempoSegment {
  const segment = recordAt(value, path);
  exactKeys(segment, ["startMs", "bpm"], path, ["barSize"]);

  const startMs = integerAt(segment.startMs, `${path}.startMs`);
  const bpm = finiteNumberAt(segment.bpm, `${path}.bpm`);
  const barSize =
    segment.barSize === undefined
      ? 4
      : integerAt(segment.barSize, `${path}.barSize`);
  if (startMs < 0) {
    fail(`${path}.startMs`, "tempo segment start must not be negative");
  }
  if (bpm <= 0) {
    fail(`${path}.bpm`, "BPM must be greater than zero");
  }
  if (barSize < 1 || barSize > 16) {
    fail(`${path}.barSize`, "bar size must be between 1 and 16 beats");
  }
  return { startMs, bpm, barSize };
}

function validateProgram(value: unknown): Program {
  const root = recordAt(value, "program");
  exactKeys(
    root,
    ["name", "rinkPreset", "performers", "keyPoints", "musicSegments"],
    "program",
  );

  const rinkPresetValue = stringAt(root.rinkPreset, "program.rinkPreset");
  if (rinkPresetValue !== "nhl" && rinkPresetValue !== "iihf") {
    fail("program.rinkPreset", 'expected "nhl" or "iihf"');
  }

  const performers = arrayAt(root.performers, "program.performers").map(
    (performer, index) =>
      validatePerformer(performer, `program.performers[${index}]`),
  );
  if (performers.length > MAX_PERFORMERS) {
    fail("program.performers", `cannot contain more than ${MAX_PERFORMERS} performers`);
  }
  const performerIds = new Set(performers.map(({ id }) => id));
  if (performerIds.size !== performers.length) {
    fail("program.performers", "performer IDs must be unique");
  }

  const keyPoints = arrayAt(root.keyPoints, "program.keyPoints").map(
    (keyPoint, index) =>
      validateKeyPoint(keyPoint, `program.keyPoints[${index}]`),
  );
  if (keyPoints.length === 0 || keyPoints[0].timeMs !== 0) {
    fail("program.keyPoints", "must start with a key point at time zero");
  }

  const keyPointIds = new Set<string>();
  for (let index = 0; index < keyPoints.length; index += 1) {
    const keyPoint = keyPoints[index];
    if (keyPointIds.has(keyPoint.id)) {
      fail(`program.keyPoints[${index}].id`, "key point IDs must be unique");
    }
    keyPointIds.add(keyPoint.id);

    if (keyPoint.timeMs < 0 || keyPoint.timeMs > MAX_PROGRAM_LENGTH_MS) {
      fail(`program.keyPoints[${index}].timeMs`, "is outside the program time range");
    }
    if (index > 0 && keyPoint.timeMs <= keyPoints[index - 1].timeMs) {
      fail(`program.keyPoints[${index}].timeMs`, "key points must be ordered by time");
    }

    const positionIds = Object.keys(keyPoint.positions);
    if (
      positionIds.length !== performerIds.size ||
      positionIds.some((id) => !performerIds.has(id))
    ) {
      fail(
        `program.keyPoints[${index}].positions`,
        "must contain exactly one position for every performer",
      );
    }

    for (const performerId of Object.keys(keyPoint.performerTransitions)) {
      if (!performerIds.has(performerId)) {
        fail(
          `program.keyPoints[${index}].performerTransitions`,
          `unknown performer "${performerId}"`,
        );
      }
    }

    const groupIds = new Set<string>();
    const groupedPerformerIds = new Set<string>();
    for (let groupIndex = 0; groupIndex < keyPoint.groups.length; groupIndex += 1) {
      const group = keyPoint.groups[groupIndex];
      const groupPath = `program.keyPoints[${index}].groups[${groupIndex}]`;
      if (groupIds.has(group.id)) {
        fail(`${groupPath}.id`, "group IDs must be unique within a key point");
      }
      groupIds.add(group.id);

      for (const performerId of group.performerIds) {
        if (!performerIds.has(performerId)) {
          fail(`${groupPath}.performerIds`, `unknown performer "${performerId}"`);
        }
        if (groupedPerformerIds.has(performerId)) {
          fail(`${groupPath}.performerIds`, "a performer can belong to at most one group");
        }
        groupedPerformerIds.add(performerId);
      }
    }

    if (index === keyPoints.length - 1 && keyPoint.groups.length > 0) {
      fail(`program.keyPoints[${index}].groups`, "the final key point has no outgoing groups");
    }
    if (index === keyPoints.length - 1) {
      if (Object.keys(keyPoint.performerTransitions).length > 0) {
        fail(
          `program.keyPoints[${index}].performerTransitions`,
          "the final key point has no outgoing performer transitions",
        );
      }
      continue;
    }

    const end = keyPoints[index + 1];
    for (const performerId of performerIds) {
      keyPoint.performerTransitions[performerId] ??= legacyTransitionType(
        keyPoint.positions[performerId].directionDegrees,
        end.positions[performerId].directionDegrees,
      );
    }
  }

  const musicSegments = arrayAt(root.musicSegments, "program.musicSegments").map(
    (segment, index) =>
      validateMusicSegment(segment, `program.musicSegments[${index}]`),
  );

  return {
    name: stringAt(root.name, "program.name"),
    rinkPreset: rinkPresetValue,
    performers,
    keyPoints,
    musicSegments,
  };
}

export function serializeProgram(program: Program): string {
  const validatedProgram = validateProgram(program);
  return `${JSON.stringify(validatedProgram, null, 2)}\n`;
}

export function deserializeProgram(json: string): Program {
  let value: unknown;
  try {
    value = JSON.parse(json) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid JSON";
    throw new ProgramFormatError(`Could not parse program JSON: ${detail}`);
  }

  return validateProgram(value);
}
