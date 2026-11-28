import type {
  GroupPosition,
  KeyPoint,
  PerformerPosition,
  PerformerGroup,
  MusicTempoSegment,
  Program,
} from "./program";

const DEGREES_TO_RADIANS = Math.PI / 180;

function interpolate(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}

function shortestAngleDelta(start: number, end: number): number {
  const delta = ((end - start + 540) % 360) - 180;
  return delta === -180 ? 180 : delta;
}

function interpolateAngle(start: number, end: number, amount: number): number {
  const angle = start + shortestAngleDelta(start, end) * amount;
  return ((angle % 360) + 360) % 360;
}

function getGroupDirectionChange(group: PerformerGroup): number {
  const shortestChange = shortestAngleDelta(
    group.startPosition.directionDegrees,
    group.endPosition.directionDegrees,
  );
  if (group.transitionType === "arc-cw") {
    return (
      ((group.endPosition.directionDegrees -
        group.startPosition.directionDegrees) %
        360 +
        360) %
      360
    );
  }
  if (group.transitionType === "arc-ccw") {
    const clockwiseChange =
      ((group.endPosition.directionDegrees -
        group.startPosition.directionDegrees) %
        360 +
        360) %
      360;
    return clockwiseChange === 0 ? 0 : clockwiseChange - 360;
  }
  if (Math.abs(shortestChange) !== 180 || !group.rotationDirection) {
    return shortestChange;
  }
  return group.rotationDirection === "increasing" ? 180 : -180;
}

function interpolateGroupDirection(group: PerformerGroup, amount: number) {
  const angle =
    group.startPosition.directionDegrees +
    getGroupDirectionChange(group) * amount;
  return ((angle % 360) + 360) % 360;
}

function rotate(x: number, y: number, degrees: number): [number, number] {
  const radians = degrees * DEGREES_TO_RADIANS;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  return [x * cosine - y * sine, x * sine + y * cosine];
}

function interpolateGroupPosition(
  start: GroupPosition,
  end: GroupPosition,
  amount: number,
): GroupPosition {
  return {
    x: interpolate(start.x, end.x, amount),
    y: interpolate(start.y, end.y, amount),
    directionDegrees: interpolateAngle(
      start.directionDegrees,
      end.directionDegrees,
      amount,
    ),
  };
}

function getGroupPositionAtAmount(
  group: PerformerGroup,
  amount: number,
): GroupPosition {
  const start = group.startPosition;
  const end = group.endPosition;
  if (group.transitionType === "linear") {
    return interpolateGroupPosition(start, end, amount);
  }

  const directionChange = getGroupDirectionChange(group);
  const arcDirection = group.transitionType === "arc-cw" ? -1 : 1;
  const worldRotationDegrees = arcDirection * Math.abs(directionChange);
  const worldRotationRadians = worldRotationDegrees * DEGREES_TO_RADIANS;
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const chordLength = Math.hypot(chordX, chordY);
  const halfRotationRadians = worldRotationRadians / 2;

  if (chordLength < 1e-10) {
    return {
      x: start.x,
      y: start.y,
      directionDegrees: interpolateGroupDirection(group, amount),
    };
  }
  if (Math.abs(Math.sin(halfRotationRadians)) < 1e-10) {
    return interpolateGroupPosition(start, end, amount);
  }

  const pivotOffset =
    chordLength / (2 * Math.tan(halfRotationRadians));
  const pivotX =
    (start.x + end.x) / 2 - (chordY / chordLength) * pivotOffset;
  const pivotY =
    (start.y + end.y) / 2 + (chordX / chordLength) * pivotOffset;
  const [offsetX, offsetY] = rotate(
    start.x - pivotX,
    start.y - pivotY,
    worldRotationDegrees * amount,
  );

  return {
    x: pivotX + offsetX,
    y: pivotY + offsetY,
    directionDegrees: interpolateGroupDirection(group, amount),
  };
}

function interpolatePerformerPosition(
  start: PerformerPosition,
  end: PerformerPosition,
  amount: number,
): PerformerPosition {
  return {
    x: interpolate(start.x, end.x, amount),
    y: interpolate(start.y, end.y, amount),
    directionDegrees: interpolateAngle(
      start.directionDegrees,
      end.directionDegrees,
      amount,
    ),
  };
}

function getGroupPerformerPosition(
  startPosition: PerformerPosition,
  endPosition: PerformerPosition,
  group: PerformerGroup,
  amount: number,
): PerformerPosition {
  const center = getGroupPositionAtAmount(group, amount);
  const localOffset = rotate(
    startPosition.x - group.startPosition.x,
    startPosition.y - group.startPosition.y,
    group.startPosition.directionDegrees,
  );
  const scaledOffset = [
    localOffset[0] * interpolate(1, group.endScaleX, amount),
    localOffset[1] * interpolate(1, group.endScaleY, amount),
  ] as const;
  const worldOffset = rotate(
    scaledOffset[0],
    scaledOffset[1],
    -center.directionDegrees,
  );
  const directionChange = getGroupDirectionChange(group);
  const groupRotatedEndDirection =
    startPosition.directionDegrees + directionChange;
  const individualFacingAdjustment = shortestAngleDelta(
    groupRotatedEndDirection,
    endPosition.directionDegrees,
  );
  const transformedEndCenter = getGroupPositionAtAmount(group, 1);
  const endScaledOffset = scaledOffsetAtEnd(localOffset, group);
  const transformedEndOffset = rotate(
    endScaledOffset[0],
    endScaledOffset[1],
    -transformedEndCenter.directionDegrees,
  );
  const transformedEndX = transformedEndCenter.x + transformedEndOffset[0];
  const transformedEndY = transformedEndCenter.y + transformedEndOffset[1];

  return {
    x:
      center.x +
      worldOffset[0] +
      (endPosition.x - transformedEndX) * amount,
    y:
      center.y +
      worldOffset[1] +
      (endPosition.y - transformedEndY) * amount,
    directionDegrees:
      startPosition.directionDegrees +
      (directionChange + individualFacingAdjustment) * amount,
  };
}

function scaledOffsetAtEnd(
  localOffset: [number, number],
  group: PerformerGroup,
): [number, number] {
  return [
    localOffset[0] * group.endScaleX,
    localOffset[1] * group.endScaleY,
  ];
}

function getKeyPointInterval(
  keyPoints: KeyPoint[],
  timeMs: number,
): { start: KeyPoint; end: KeyPoint; amount: number } | undefined {
  for (let index = 0; index < keyPoints.length - 1; index += 1) {
    const start = keyPoints[index];
    const end = keyPoints[index + 1];
    if (timeMs < end.timeMs) {
      return {
        start,
        end,
        amount: (timeMs - start.timeMs) / (end.timeMs - start.timeMs),
      };
    }
  }
  return undefined;
}

export function getTimelineLengthMs(program: Program): number {
  const lastKeyPointTime =
    program.keyPoints[program.keyPoints.length - 1]?.timeMs ?? 0;
  const lastMusicSegmentEnd = program.musicSegments.reduce(
    (latestEnd, segment) =>
      Math.max(latestEnd, segment.startMs + segment.lengthMs),
    0,
  );

  return Math.max(lastKeyPointTime, lastMusicSegmentEnd);
}

export function getMusicTempoIntervals(
  program: Program,
): Array<MusicTempoSegment & { endMs: number; lengthMs: number }> {
  return program.musicSegments.flatMap((segment) => {
    return segment.tempoSegments.map((tempoSegment, index) => {
      const endMs =
        segment.tempoSegments[index + 1]?.startMs ??
        segment.startMs + segment.lengthMs;
      return {
        ...tempoSegment,
        endMs,
        lengthMs: endMs - tempoSegment.startMs,
      };
    });
  });
}

export function getProgramPositionsAtTime(
  program: Program,
  timeMs: number,
): Record<string, PerformerPosition> {
  const keyPoints = program.keyPoints;
  if (keyPoints.length === 0) {
    return {};
  }

  const firstKeyPoint = keyPoints[0];
  if (timeMs <= firstKeyPoint.timeMs) {
    return { ...firstKeyPoint.positions };
  }

  const interval = getKeyPointInterval(keyPoints, timeMs);
  if (!interval) {
    return { ...keyPoints[keyPoints.length - 1].positions };
  }

  const { start, end, amount } = interval;
  const positions: Record<string, PerformerPosition> = {};
  const groupedPerformerIds = new Set<string>();

  for (const group of start.groups) {
    for (const performerId of group.performerIds) {
      const startPosition = start.positions[performerId];
      const endPosition = end.positions[performerId];
      if (!startPosition || !endPosition) {
        throw new Error(
          `Group "${group.id}" references performer "${performerId}" without a position at both key points`,
        );
      }

      positions[performerId] = getGroupPerformerPosition(
        startPosition,
        endPosition,
        group,
        amount,
      );
      groupedPerformerIds.add(performerId);
    }
  }

  for (const [performerId, startPosition] of Object.entries(start.positions)) {
    if (groupedPerformerIds.has(performerId)) {
      continue;
    }

    const endPosition = end.positions[performerId];
    if (!endPosition) {
      throw new Error(
        `Key point "${end.id}" is missing performer "${performerId}"`,
      );
    }
    positions[performerId] = interpolatePerformerPosition(
      startPosition,
      endPosition,
      amount,
    );
  }

  return positions;
}

export interface GroupVisualization {
  id: string;
  position: GroupPosition;
  color: string;
  scaleX: number;
  scaleY: number;
}

export function getGroupVisualizationsAtTime(
  program: Program,
  timeMs: number,
): GroupVisualization[] {
  const interval = getKeyPointInterval(program.keyPoints, timeMs);
  if (!interval) {
    return [];
  }

  return interval.start.groups.map((group) => {
    const firstPerformerId = group.performerIds[0];
    const firstPerformer = program.performers.find(
      ({ id }) => id === firstPerformerId,
    );
    if (!firstPerformer) {
      throw new Error(
        `Group "${group.id}" references unknown performer "${firstPerformerId}"`,
      );
    }

    return {
      id: group.id,
      position: getGroupPositionAtAmount(group, interval.amount),
      color: firstPerformer.color,
      scaleX: interpolate(1, group.endScaleX, interval.amount),
      scaleY: interpolate(1, group.endScaleY, interval.amount),
    };
  });
}

export function getPerformerGroupAtTime(
  program: Program,
  performerId: string,
  timeMs: number,
) {
  const keyPoints = program.keyPoints;
  for (let index = 0; index < keyPoints.length - 1; index += 1) {
    const start = keyPoints[index];
    const end = keyPoints[index + 1];
    if (timeMs < end.timeMs) {
      return start.groups.find((group) =>
        group.performerIds.includes(performerId),
      );
    }
  }
  return undefined;
}

export function getPerformerDisplayColorAtTime(
  program: Program,
  performerId: string,
  timeMs: number,
): string {
  const performer = program.performers.find(({ id }) => id === performerId);
  if (!performer) {
    throw new Error(`Program has no performer "${performerId}"`);
  }

  const group = getPerformerGroupAtTime(program, performerId, timeMs);
  if (!group) {
    return performer.color;
  }

  const firstGroupPerformer = program.performers.find(
    ({ id }) => id === group.performerIds[0],
  );
  if (!firstGroupPerformer) {
    throw new Error(
      `Group "${group.id}" references unknown performer "${group.performerIds[0]}"`,
    );
  }
  return firstGroupPerformer.color;
}

export function getPerformerPositionAtTime(
  program: Program,
  performerId: string,
  timeMs: number,
): PerformerPosition {
  const position = getProgramPositionsAtTime(program, timeMs)[performerId];
  if (!position) {
    throw new Error(`Program has no position for performer "${performerId}"`);
  }
  return position;
}

export function formatProgramTime(timeMs: number): string {
  const safeTimeMs = Math.max(0, Math.floor(timeMs));
  const wholeSeconds = Math.floor(safeTimeMs / 1000);
  const minutes = Math.floor(wholeSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (wholeSeconds % 60).toString().padStart(2, "0");
  const tenths = Math.floor((safeTimeMs % 1000) / 100);

  return `${minutes}:${seconds}.${tenths}`;
}

export function getFacingFovPath(
  directionDegrees: number,
  radius: number,
): string {
  const pointAt = (degrees: number): [number, number] => {
    const radians = degrees * DEGREES_TO_RADIANS;
    return [Math.sin(radians) * radius, -Math.cos(radians) * radius];
  };

  const [startX, startY] = pointAt(directionDegrees - 45);
  const [endX, endY] = pointAt(directionDegrees + 45);

  return `M 0 0 L ${startX} ${startY} A ${radius} ${radius} 0 0 1 ${endX} ${endY} Z`;
}
