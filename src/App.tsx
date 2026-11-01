import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Performer, Program } from "./models/program";
import { RINK_DEFINITIONS, type RinkPreset } from "./models/rink";
import {
  formatProgramTime,
  getFacingFovPath,
  getPerformerDisplayColorAtTime,
  getGroupVisualizationsAtTime,
  getProgramPositionsAtTime,
  getTimelineLengthMs,
} from "./models/programCalculations";
import { deserializeProgram, serializeProgram } from "./models/programJson";

function RinkStage({
  program,
  loadError,
  timeMs,
  showGroupPositions,
}: {
  program: Program | null;
  loadError: string | null;
  timeMs: number;
  showGroupPositions: boolean;
}) {
  const rink = program ? RINK_DEFINITIONS[program.rinkPreset] : undefined;
  const rinkScale = rink ? Math.min(716 / rink.length, 316 / rink.width) : 1;
  const rinkWidth = rink ? rink.length * rinkScale : 716;
  const rinkHeight = rink ? rink.width * rinkScale : 316;
  const rinkX = (760 - rinkWidth) / 2;
  const rinkY = (360 - rinkHeight) / 2;
  const svgX = (x: number) => rinkX + (x + (rink?.length ?? 0) / 2) * rinkScale;
  const svgY = (y: number) => rinkY + (-(y - (rink?.width ?? 0) / 2)) * rinkScale;
  const positions = program ? getProgramPositionsAtTime(program, timeMs) : {};
  const groupVisualizations = program
    ? getGroupVisualizationsAtTime(program, timeMs)
    : [];

  return (
    <svg
      className="rink"
      viewBox="0 0 760 360"
      role="img"
      aria-labelledby="rink-title rink-description"
      preserveAspectRatio="xMidYMid meet"
    >
      <title id="rink-title">Rink workspace</title>
      <desc id="rink-description">
        A rink preview with standard hockey markings and the performers' opening
        positions.
      </desc>
      <defs>
        <clipPath id="rink-bounds">
          <rect
            x={rinkX}
            y={rinkY}
            width={rinkWidth}
            height={rinkHeight}
            rx={(rink?.cornerRadius ?? 0) * rinkScale}
          />
        </clipPath>
      </defs>
      <rect
        x={rinkX}
        y={rinkY}
        width={rinkWidth}
        height={rinkHeight}
        rx={(rink?.cornerRadius ?? 0) * rinkScale}
        className="rink-surface"
      />
      <g clipPath="url(#rink-bounds)" className="rink-markings">
        {rink?.blueLinePositions.map((x) => (
          <line
            key={`blue-${x}`}
            data-testid="rink-blue-line"
            x1={svgX(x)}
            y1={rinkY}
            x2={svgX(x)}
            y2={rinkY + rinkHeight}
            className="rink-blue-line"
          />
        ))}
        {rink?.redSideLinePositions.map((x) => (
          <line
            key={`red-${x}`}
            data-testid="rink-red-side-line"
            x1={svgX(x)}
            y1={rinkY}
            x2={svgX(x)}
            y2={rinkY + rinkHeight}
            className="rink-red-line"
          />
        ))}
        <line
          data-testid="rink-center-line"
          x1={svgX(0)}
          y1={rinkY}
          x2={svgX(0)}
          y2={rinkY + rinkHeight}
          className="rink-center-line"
        />
        {rink?.circles.map((circle) => (
          <circle
            key={circle.id}
            data-testid={`rink-circle-${circle.id}`}
            className={
              circle.id === "center"
                ? "rink-center-circle"
                : "rink-faceoff-circle"
            }
            cx={svgX(circle.x)}
            cy={svgY(circle.y)}
            r={circle.radius * rinkScale}
          />
        ))}
      </g>
      <rect
        x={rinkX}
        y={rinkY}
        width={rinkWidth}
        height={rinkHeight}
        rx={(rink?.cornerRadius ?? 0) * rinkScale}
        className="rink-outline"
      />
      {showGroupPositions && rink && (
        <g aria-label="Group positions">
          {groupVisualizations.map((group) => {
            const x = svgX(group.position.x);
            const y = svgY(group.position.y);

            return (
              <g
                key={group.id}
                data-testid={`group-indicator-${group.id}`}
                transform={`translate(${x} ${y})`}
                aria-label={`Group ${group.id}, facing ${group.position.directionDegrees.toFixed(0)} degrees`}
              >
                <title>
                  Group {group.id} · facing{" "}
                  {group.position.directionDegrees.toFixed(0)}°
                </title>
                <circle
                  r="25"
                  className="group-position-circle"
                  stroke={group.color}
                  fill={group.color}
                />
                <path
                  d="M 0 -18 L -5 -11 L -2 -11 L -2 2 L 2 2 L 2 -11 L 5 -11 Z"
                  transform={`rotate(${group.position.directionDegrees})`}
                  className="group-position-direction"
                  fill={group.color}
                />
              </g>
            );
          })}
        </g>
      )}
      {program && rink ? (
        <g aria-label="Performers at the current time">
          {program.performers.map((performer) => {
            const position = positions[performer.id];
            if (!position) {
              return null;
            }
            const x = svgX(position.x);
            const y = svgY(position.y);
            const displayColor = getPerformerDisplayColorAtTime(
              program,
              performer.id,
              timeMs,
            );

            return (
              <g
                key={performer.id}
                data-testid={`performer-marker-${performer.id}`}
                transform={`translate(${x} ${y})`}
                aria-label={`${performer.name}, facing ${position.directionDegrees.toFixed(0)} degrees`}
              >
                <title>
                  {performer.name} · facing {position.directionDegrees.toFixed(0)}°
                </title>
                <path
                  d={getFacingFovPath(position.directionDegrees, 31)}
                  className="performer-facing-fov"
                  fill={displayColor}
                />
                <line
                  x1="0"
                  y1="0"
                  x2={Math.sin((position.directionDegrees * Math.PI) / 180) * 27}
                  y2={-Math.cos((position.directionDegrees * Math.PI) / 180) * 27}
                  className="performer-facing-line"
                />
                <circle
                  r="13"
                  fill={displayColor}
                  stroke="#fff"
                  strokeWidth="2"
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="performer-marker-label"
                  data-testid={`skater-abbreviation-${performer.id}`}
                >
                  {performer.abbreviation}
                </text>
              </g>
            );
          })}
        </g>
      ) : (
        <g>
          <text x="380" y="169" textAnchor="middle" className="rink-empty-title">
            {loadError ? "Sample program unavailable" : "Loading sample program"}
          </text>
          <text x="380" y="193" textAnchor="middle" className="rink-empty-copy">
            {loadError ? "See the load error in the roster panel" : "Reading local choreography data"}
          </text>
        </g>
      )}
      {showGroupPositions && rink && (
        <g aria-label="Group coordinate markers">
          {groupVisualizations.map((group) => (
            <g
              key={group.id}
              data-testid={`group-coordinate-marker-${group.id}`}
              transform={`translate(${svgX(group.position.x)} ${svgY(group.position.y)})`}
              aria-label={`Group ${group.id} current position`}
            >
              <path
                d="M -7 0 H 7 M 0 -7 V 7"
                fill="none"
                stroke="#fff"
                strokeWidth="3"
              />
              <path
                d="M -7 0 H 7 M 0 -7 V 7"
                fill="none"
                stroke={group.color}
                strokeWidth="1.5"
              />
              <circle
                r="4"
                fill="#fff"
                stroke={group.color}
                strokeWidth="2"
                className="group-coordinate-marker"
              />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

type ProgramDialogMode = "new" | "edit";
type PerformerDialogMode = "new" | "edit";

type ProgramHistory = {
  past: Program[];
  present: Program | null;
  future: Program[];
};

type ProgramHistoryAction =
  | { type: "commit"; program: Program }
  | { type: "preview"; program: Program }
  | { type: "commit-preview"; previous: Program }
  | { type: "reset"; program: Program | null }
  | { type: "undo" }
  | { type: "redo" };

const HISTORY_LIMIT = 100;

function programHistoryReducer(
  history: ProgramHistory,
  action: ProgramHistoryAction,
): ProgramHistory {
  switch (action.type) {
    case "commit":
      return {
        past: history.present
          ? [...history.past, history.present].slice(-HISTORY_LIMIT)
          : history.past,
        present: action.program,
        future: [],
      };
    case "preview":
      return { ...history, present: action.program };
    case "commit-preview":
      if (!history.present || history.present === action.previous) {
        return history;
      }
      return {
        past: [...history.past, action.previous].slice(-HISTORY_LIMIT),
        present: history.present,
        future: [],
      };
    case "reset":
      return { past: [], present: action.program, future: [] };
    case "undo": {
      const previous = history.past.at(-1);
      if (!previous || !history.present) {
        return history;
      }
      return {
        past: history.past.slice(0, -1),
        present: previous,
        future: [history.present, ...history.future],
      };
    }
    case "redo": {
      const next = history.future[0];
      if (!next || !history.present) {
        return history;
      }
      return {
        past: [...history.past, history.present].slice(-HISTORY_LIMIT),
        present: next,
        future: history.future.slice(1),
      };
    }
  }
}

const PERFORMER_COLORS = [
  "#2e7657",
  "#d27b45",
  "#5a78b8",
  "#a65b87",
  "#7d8b3e",
  "#3f8c91",
  "#ba5d4c",
  "#785fa6",
  "#c09235",
  "#4e7092",
  "#ab6d3d",
  "#4f8a69",
  "#a64f6a",
  "#6482a8",
  "#898044",
  "#7b6690",
  "#ae795d",
  "#527d79",
  "#9a5d9c",
  "#607b42",
];

function getSuggestedPerformerColor(performers: Performer[]): string {
  const usedColors = new Set(
    performers.map(({ color }) => color.trim().toLowerCase()),
  );
  return (
    PERFORMER_COLORS.find((color) => !usedColors.has(color.toLowerCase())) ??
    PERFORMER_COLORS[performers.length % PERFORMER_COLORS.length]
  );
}

function getNearestBeatTimeMs(program: Program, timeMs: number): number {
  let nearestBeatTimeMs = timeMs;
  let nearestDistanceMs = Number.POSITIVE_INFINITY;

  for (const segment of program.musicSegments) {
    const beatLengthMs = 60000 / segment.bpm;
    const beatCount = Math.ceil(segment.lengthMs / beatLengthMs);
    const nearestBeatIndex = Math.max(
      0,
      Math.min(
        beatCount - 1,
        Math.round((timeMs - segment.startMs) / beatLengthMs),
      ),
    );
    const beatTimeMs = segment.startMs + nearestBeatIndex * beatLengthMs;
    if (beatTimeMs >= segment.startMs + segment.lengthMs) {
      continue;
    }

    const distanceMs = Math.abs(timeMs - beatTimeMs);
    if (distanceMs < nearestDistanceMs) {
      nearestDistanceMs = distanceMs;
      nearestBeatTimeMs = beatTimeMs;
    }
  }

  return nearestBeatTimeMs;
}

function getMusicSegmentAtTime(program: Program, timeMs: number) {
  return (
    program.musicSegments.find(
      (segment) =>
        timeMs >= segment.startMs &&
        timeMs < segment.startMs + segment.lengthMs,
    ) ??
    program.musicSegments.find((segment) => segment.startMs > timeMs) ??
    program.musicSegments.at(-1) ??
    null
  );
}

function getAdjacentBeatTimeMs(
  program: Program,
  timeMs: number,
  direction: "previous" | "next",
): number {
  const segment = getMusicSegmentAtTime(program, timeMs);
  if (!segment) {
    return timeMs;
  }

  const beatLengthMs = 60000 / segment.bpm;
  const lastBeatIndex = Math.max(
    0,
    Math.ceil(segment.lengthMs / beatLengthMs) - 1,
  );
  const relativeBeat = (timeMs - segment.startMs) / beatLengthMs;
  const beatIndex =
    direction === "previous"
      ? Math.max(0, Math.ceil(relativeBeat - 1e-9) - 1)
      : Math.min(lastBeatIndex, Math.floor(relativeBeat + 1e-9) + 1);
  return Math.round(segment.startMs + beatIndex * beatLengthMs);
}

function createKeyPointId(program: Program): string {
  const keyPointIds = new Set(program.keyPoints.map(({ id }) => id));
  let suffix = program.keyPoints.length;
  while (keyPointIds.has(`kp-${suffix}`)) {
    suffix += 1;
  }
  return `kp-${suffix}`;
}

function moveKeyPoint(
  program: Program,
  keyPointId: string,
  requestedTimeMs: number,
): Program {
  const index = program.keyPoints.findIndex(({ id }) => id === keyPointId);
  if (index <= 0) {
    return program;
  }

  const previous = program.keyPoints[index - 1];
  const next = program.keyPoints[index + 1];
  const minimumTimeMs = previous.timeMs + 101;
  const maximumTimeMs = next ? next.timeMs - 101 : 300000;
  if (maximumTimeMs < minimumTimeMs) {
    return program;
  }
  const timeMs = Math.round(
    Math.min(Math.max(requestedTimeMs, minimumTimeMs), maximumTimeMs),
  );
  if (timeMs === program.keyPoints[index].timeMs) {
    return program;
  }

  const keyPoints = [...program.keyPoints];
  keyPoints[index] = { ...keyPoints[index], timeMs };
  return { ...program, keyPoints };
}

function createProgram(
  name: string,
  rinkPreset: RinkPreset,
  performerCount: number,
  musicLengthSeconds: number,
): Program {
  const rink = RINK_DEFINITIONS[rinkPreset];
  const spacing = Math.min(2, rink.length / (performerCount + 1));
  const positions = Object.fromEntries(
    Array.from({ length: performerCount }, (_, index) => {
      const performerId = `p${index + 1}`;
      return [
        performerId,
        {
          x: (index - (performerCount - 1) / 2) * spacing,
          y: 0,
          directionDegrees: 0,
        },
      ];
    }),
  );

  return {
    name,
    rinkPreset,
    performers: Array.from({ length: performerCount }, (_, index) => ({
      id: `p${index + 1}`,
      name: `Skater ${index + 1}`,
      abbreviation: `${index + 1}`,
      color: PERFORMER_COLORS[index],
    })),
    keyPoints: [{ id: "kp-0", timeMs: 0, positions, groups: [] }],
    musicSegments: [
      {
        startMs: 0,
        lengthMs: musicLengthSeconds * 1000,
        bpm: 120,
        barSize: 4,
      },
    ],
  };
}

function App() {
  const [programHistory, dispatchProgramHistory] = useReducer(
    programHistoryReducer,
    { past: [], present: null, future: [] },
  );
  const program = programHistory.present;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [showGroupPositions, setShowGroupPositions] = useState(false);
  const [selectedKeyPointId, setSelectedKeyPointId] = useState<string | null>(
    null,
  );
  const [programDialogMode, setProgramDialogMode] =
    useState<ProgramDialogMode | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftRinkPreset, setDraftRinkPreset] = useState<RinkPreset>("iihf");
  const [draftPerformerCount, setDraftPerformerCount] = useState(16);
  const [draftMusicLengthSeconds, setDraftMusicLengthSeconds] = useState(180);
  const [performerDialogMode, setPerformerDialogMode] =
    useState<PerformerDialogMode | null>(null);
  const [editingPerformerId, setEditingPerformerId] = useState<string | null>(
    null,
  );
  const [draftPerformerName, setDraftPerformerName] = useState("");
  const [draftPerformerAbbreviation, setDraftPerformerAbbreviation] =
    useState("");
  const [draftPerformerColor, setDraftPerformerColor] = useState(
    PERFORMER_COLORS[0],
  );
  const keyPointDragRef = useRef<{
    id: string;
    pointerId: number;
    previousProgram: Program;
    laneLeft: number;
    laneWidth: number;
    timelineLengthMs: number;
  } | null>(null);
  const controlPressedRef = useRef(false);
  const currentTimeRef = useRef(0);
  const importInputRef = useRef<HTMLInputElement>(null);
  const timelineLengthMs = program ? getTimelineLengthMs(program) : 0;

  useEffect(() => {
    const updateControlKey = (event: KeyboardEvent) => {
      controlPressedRef.current = event.ctrlKey;
    };
    const clearControlKey = () => {
      controlPressedRef.current = false;
    };
    window.addEventListener("keydown", updateControlKey);
    window.addEventListener("keyup", updateControlKey);
    window.addEventListener("blur", clearControlKey);
    return () => {
      window.removeEventListener("keydown", updateControlKey);
      window.removeEventListener("keyup", updateControlKey);
      window.removeEventListener("blur", clearControlKey);
    };
  }, []);

  function updateCurrentTime(timeMs: number) {
    const clampedTime = Math.min(Math.max(0, timeMs), timelineLengthMs);
    currentTimeRef.current = clampedTime;
    setCurrentTimeMs(clampedTime);
  }

  const keyPointTimeMs = Math.round(currentTimeMs);
  const keyPointTooCloseToExisting = program?.keyPoints.some(
    (keyPoint) => Math.abs(keyPoint.timeMs - keyPointTimeMs) <= 100,
  ) ?? true;
  const selectedKeyPoint = program?.keyPoints.find(
    ({ id }) => id === selectedKeyPointId,
  );
  const selectedKeyPointIndex = program?.keyPoints.findIndex(
    ({ id }) => id === selectedKeyPointId,
  ) ?? -1;
  const canDeleteSelectedKeyPoint =
    !!selectedKeyPoint &&
    selectedKeyPointIndex > 0 &&
    Math.abs(selectedKeyPoint.timeMs - currentTimeMs) <= 100;

  function deleteSelectedKeyPoint() {
    if (!program || !selectedKeyPoint || !canDeleteSelectedKeyPoint) {
      return;
    }

    const keyPoints = program.keyPoints.filter(
      ({ id }) => id !== selectedKeyPoint.id,
    );
    const previousIndex = selectedKeyPointIndex - 1;
    keyPoints[previousIndex] = { ...keyPoints[previousIndex], groups: [] };
    dispatchProgramHistory({
      type: "commit",
      program: { ...program, keyPoints },
    });
    setSelectedKeyPointId(null);
    setIsPlaying(false);
    updateCurrentTime(keyPoints[previousIndex].timeMs);
  }

  function beginKeyPointDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    keyPointId: string,
  ) {
    if (!program || program.keyPoints[0]?.id === keyPointId || event.button !== 0) {
      return;
    }

    const lane = event.currentTarget.parentElement;
    if (!lane) {
      return;
    }
    const rect = lane.getBoundingClientRect();
    keyPointDragRef.current = {
      id: keyPointId,
      pointerId: event.pointerId,
      previousProgram: program,
      laneLeft: rect.left + 6,
      laneWidth: rect.width - 12,
      timelineLengthMs,
    };
    setSelectedKeyPointId(keyPointId);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateKeyPointDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = keyPointDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !program) {
      return;
    }

    const ratio = Math.min(
      Math.max((event.clientX - drag.laneLeft) / drag.laneWidth, 0),
      1,
    );
    let timeMs = ratio * drag.timelineLengthMs;
    if (event.ctrlKey) {
      const snappedTimeMs = getNearestBeatTimeMs(program, timeMs);
      const keyPointIndex = drag.previousProgram.keyPoints.findIndex(
        ({ id }) => id === drag.id,
      );
      const minimumTimeMs =
        drag.previousProgram.keyPoints[keyPointIndex - 1].timeMs + 101;
      const nextKeyPoint = drag.previousProgram.keyPoints[keyPointIndex + 1];
      const maximumTimeMs = nextKeyPoint
        ? nextKeyPoint.timeMs - 101
        : 300000;
      if (snappedTimeMs < minimumTimeMs || snappedTimeMs > maximumTimeMs) {
        return;
      }
      timeMs = snappedTimeMs;
    }
    dispatchProgramHistory({
      type: "preview",
      program: moveKeyPoint(drag.previousProgram, drag.id, timeMs),
    });
    setIsPlaying(false);
  }

  function finishKeyPointDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = keyPointDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !program) {
      return;
    }
    dispatchProgramHistory({
      type: "commit-preview",
      previous: drag.previousProgram,
    });
    keyPointDragRef.current = null;
    const keyPoint = program.keyPoints.find(({ id }) => id === drag.id);
    if (keyPoint) {
      updateCurrentTime(keyPoint.timeMs);
    }
  }

  function addKeyPoint() {
    if (!program || keyPointTooCloseToExisting) {
      return;
    }

    const timeMs = keyPointTimeMs;
    const positions = getProgramPositionsAtTime(program, timeMs);
    const startIndex = program.keyPoints.findIndex(
      (keyPoint, index) =>
        index < program.keyPoints.length - 1 &&
        timeMs > keyPoint.timeMs &&
        timeMs < program.keyPoints[index + 1].timeMs,
    );
    let updatedKeyPoints = [...program.keyPoints];

    if (startIndex >= 0) {
      const start = program.keyPoints[startIndex];
      const visualizations = getGroupVisualizationsAtTime(program, timeMs);
      const visualizationsById = new Map(
        visualizations.map((visualization) => [
          visualization.id,
          visualization,
        ]),
      );
      const splitGroups = start.groups.map((group) => {
        const visualization = visualizationsById.get(group.id);
        if (!visualization) {
          throw new Error(`Missing interpolated position for group "${group.id}"`);
        }
        return {
          ...group,
          endPosition: visualization.position,
          endScaleX: visualization.scaleX,
          endScaleY: visualization.scaleY,
        };
      });
      const groups = start.groups.map((group) => {
        const visualization = visualizationsById.get(group.id);
        if (!visualization) {
          throw new Error(`Missing interpolated position for group "${group.id}"`);
        }
        return {
          ...group,
          startPosition: visualization.position,
          endScaleX: group.endScaleX / visualization.scaleX,
          endScaleY: group.endScaleY / visualization.scaleY,
        };
      });
      const newKeyPointId = createKeyPointId(program);
      updatedKeyPoints[startIndex] = { ...start, groups: splitGroups };
      updatedKeyPoints.splice(startIndex + 1, 0, {
        id: newKeyPointId,
        timeMs,
        positions,
        groups,
      });
      setSelectedKeyPointId(newKeyPointId);
    } else {
      const insertIndex = program.keyPoints.findIndex(
        (keyPoint) => keyPoint.timeMs > timeMs,
      );
      const insertionIndex =
        insertIndex < 0 ? program.keyPoints.length : insertIndex;
      const newKeyPointId = createKeyPointId(program);
      updatedKeyPoints.splice(insertionIndex, 0, {
        id: newKeyPointId,
        timeMs,
        positions,
        groups: [],
      });
      setSelectedKeyPointId(newKeyPointId);
    }

    dispatchProgramHistory({
      type: "commit",
      program: { ...program, keyPoints: updatedKeyPoints },
    });
  }

  function openProgramDialog(mode: ProgramDialogMode) {
    setDraftName(mode === "edit" ? program?.name ?? "" : "Untitled Program");
    setDraftRinkPreset(
      mode === "edit" ? program?.rinkPreset ?? "iihf" : "iihf",
    );
    setDraftPerformerCount(16);
    setDraftMusicLengthSeconds(180);
    setProgramDialogMode(mode);
  }

  function saveProgramDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draftName.trim();
    if (!name) {
      return;
    }

    if (programDialogMode === "new") {
      dispatchProgramHistory({
        type: "commit",
        program: createProgram(
          name,
          draftRinkPreset,
          draftPerformerCount,
          draftMusicLengthSeconds,
        ),
      });
      currentTimeRef.current = 0;
      setCurrentTimeMs(0);
      setIsPlaying(false);
      setFileError(null);
    } else if (program) {
      dispatchProgramHistory({
        type: "commit",
        program: { ...program, name, rinkPreset: draftRinkPreset },
      });
    }
    setProgramDialogMode(null);
  }

  function openPerformerDialog(
    mode: PerformerDialogMode,
    performer?: Performer,
  ) {
    setEditingPerformerId(performer?.id ?? null);
    setDraftPerformerName(performer?.name ?? "");
    setDraftPerformerAbbreviation(performer?.abbreviation ?? "");
    setDraftPerformerColor(
      performer?.color ??
        getSuggestedPerformerColor(program?.performers ?? []),
    );
    setPerformerDialogMode(mode);
  }

  function savePerformer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!program) {
      return;
    }

    const name = draftPerformerName.trim();
    const enteredAbbreviation = draftPerformerAbbreviation.trim();
    const abbreviation =
      enteredAbbreviation ||
      (performerDialogMode === "new"
        ? Array.from(
            name
              .split(/\s+/)
              .map((word) => Array.from(word)[0])
              .join("")
              .toUpperCase(),
          )
            .slice(0, 3)
            .join("")
        : "");
    if (
      !name ||
      !abbreviation ||
      Array.from(abbreviation).length > 3
    ) {
      return;
    }

    if (performerDialogMode === "edit" && editingPerformerId) {
      dispatchProgramHistory({
        type: "commit",
        program: {
          ...program,
          performers: program.performers.map((performer) =>
            performer.id === editingPerformerId
              ? {
                  ...performer,
                  name,
                  abbreviation,
                  color: draftPerformerColor,
                }
              : performer,
          ),
        },
      });
    } else {
      const performerIds = new Set(program.performers.map(({ id }) => id));
      let nextId = program.performers.length + 1;
      while (performerIds.has(`p${nextId}`)) {
        nextId += 1;
      }
      const newPerformer = {
        id: `p${nextId}`,
        name,
        abbreviation,
        color: draftPerformerColor,
      };
      dispatchProgramHistory({
        type: "commit",
        program: {
          ...program,
          performers: [...program.performers, newPerformer],
          keyPoints: program.keyPoints.map((keyPoint) => ({
            ...keyPoint,
            positions: {
              ...keyPoint.positions,
              [newPerformer.id]: { x: 0, y: 0, directionDegrees: 0 },
            },
          })),
        },
      });
    }
    setPerformerDialogMode(null);
  }

  function removePerformer(performerId: string) {
    if (
      !program ||
      !window.confirm("Remove this skater from the program and all key points?")
    ) {
      return;
    }

    dispatchProgramHistory({
      type: "commit",
      program: {
        ...program,
        performers: program.performers.filter(({ id }) => id !== performerId),
        keyPoints: program.keyPoints.map((keyPoint) => ({
          ...keyPoint,
          positions: Object.fromEntries(
            Object.entries(keyPoint.positions).filter(([id]) => id !== performerId),
          ),
          groups: keyPoint.groups
            .map((group) => ({
              ...group,
              performerIds: group.performerIds.filter((id) => id !== performerId),
            }))
            .filter((group) => group.performerIds.length > 0),
        })),
      },
    });
    setPerformerDialogMode(null);
  }

  function exportProgram() {
    if (!program) {
      return;
    }

    try {
      const file = new Blob([serializeProgram(program)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      const fileName =
        program.name
          .trim()
          .replace(/[^a-z0-9_-]+/gi, "-")
          .replace(/^-+|-+$/g, "") || "program";
      link.href = url;
      link.download = `${fileName}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setFileError(null);
    } catch (error) {
      setFileError(
        error instanceof Error
          ? `Could not export program: ${error.message}`
          : "Could not export program",
      );
    }
  }

  async function importProgram(file: File) {
    try {
      const importedProgram = deserializeProgram(await file.text());
      dispatchProgramHistory({ type: "commit", program: importedProgram });
      setIsPlaying(false);
      currentTimeRef.current = 0;
      setCurrentTimeMs(0);
      setFileError(null);
    } catch (error) {
      setFileError(
        error instanceof Error
          ? `Could not import program: ${error.message}`
          : "Could not import program",
      );
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    async function loadSampleProgram() {
      try {
        const response = await fetch("/sample-program.json", {
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(
            `Could not load sample program (${response.status} ${response.statusText})`,
          );
        }

        const loadedProgram = deserializeProgram(await response.text());
        dispatchProgramHistory({ type: "reset", program: loadedProgram });
        currentTimeRef.current = 0;
        setCurrentTimeMs(0);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        setLoadError(
          error instanceof Error ? error.message : "Could not load sample program",
        );
      }
    }

    void loadSampleProgram();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!isPlaying || !program) {
      return;
    }

    const startTimeMs = currentTimeRef.current;
    const startTimestamp = performance.now();
    let animationFrame = 0;

    const advance = (timestamp: number) => {
      const nextTimeMs = Math.min(
        startTimeMs + timestamp - startTimestamp,
        timelineLengthMs,
      );
      currentTimeRef.current = nextTimeMs;
      setCurrentTimeMs(nextTimeMs);

      if (nextTimeMs >= timelineLengthMs) {
        setIsPlaying(false);
        return;
      }
      animationFrame = requestAnimationFrame(advance);
    };

    animationFrame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(animationFrame);
  }, [isPlaying, program, timelineLengthMs]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SlideTogether home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 28 28">
              <path d="M5 8.5 14 4l9 4.5v11L14 24l-9-4.5z" />
              <path d="m9 14 3.2 3.2L19 10.5" />
            </svg>
          </span>
          <span>SlideTogether</span>
        </a>
        <div className="program-title">
          <span className="eyebrow">PROGRAM</span>
          <span className="program-name">
            {program?.name ??
              (loadError ? "Sample unavailable" : "Loading sample…")}
          </span>
        </div>
        <div className="topbar-actions">
          <button
            className="button button-muted"
            type="button"
            onClick={() => openProgramDialog("new")}
          >
            New
          </button>
          <input
            ref={importInputRef}
            className="visually-hidden"
            type="file"
            accept=".json,application/json"
            aria-label="Import program file"
            data-testid="program-file-input"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) {
                void importProgram(file);
              }
            }}
          />
          <span className="local-status">
            <span className="status-dot" />
            Local workspace
          </span>
          <button
            className="button button-muted"
            type="button"
            disabled={!program}
            onClick={() => importInputRef.current?.click()}
          >
            Import
          </button>
          <button
            className="button button-muted"
            type="button"
            disabled={!program}
            onClick={exportProgram}
          >
            Export
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="roster panel" aria-label="Skater roster">
          {fileError && (
            <p className="load-error file-error" role="alert">
              {fileError}
            </p>
          )}
          <div className="roster-toolbar">
            <div className="roster-toolbar-heading">
              <span className="eyebrow">PROGRAM</span>
              <div className="roster-toolbar-actions">
                <div className="roster-history-controls">
                  <button
                    className="icon-button"
                    type="button"
                    disabled={programHistory.past.length === 0}
                    aria-label="Undo"
                    title="Undo"
                    onClick={() => dispatchProgramHistory({ type: "undo" })}
                  >
                    ↶
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    disabled={programHistory.future.length === 0}
                    aria-label="Redo"
                    title="Redo"
                    onClick={() => dispatchProgramHistory({ type: "redo" })}
                  >
                    ↷
                  </button>
                </div>
                <button
                  className="button button-muted"
                  type="button"
                  disabled={!program}
                  onClick={() => openProgramDialog("edit")}
                >
                  Edit
                </button>
              </div>
            </div>
          </div>
          <div className="panel-heading roster-heading">
            <div>
              <span className="eyebrow">YOUR TEAM</span>
              <h1>Skaters</h1>
            </div>
            <div className="roster-count-actions">
              <span className="count-badge">
                {program ? `${program.performers.length} / 20` : "— / 20"}
              </span>
              <button
                className="icon-button add-performer-button"
                type="button"
                aria-label="Add skater"
                disabled={!program || program.performers.length >= 20}
                onClick={() => openPerformerDialog("new")}
              >
                +
              </button>
            </div>
          </div>
          {loadError ? (
            <p className="load-error" role="alert">
              {loadError}
            </p>
          ) : program ? (
            <ul className="performer-list" aria-label="Performers">
              {program.performers.map((performer) => (
                <li key={performer.id} className="performer-list-item">
                  <span
                    className="performer-color"
                    style={{ backgroundColor: performer.color }}
                    aria-hidden="true"
                  />
                  <span className="performer-list-name">{performer.name}</span>
                  <span
                    className="performer-list-abbreviation"
                    aria-label={`Abbreviation ${performer.abbreviation}`}
                  >
                    {performer.abbreviation}
                  </span>
                  <button
                    className="performer-action-button"
                    type="button"
                    aria-label={`Edit ${performer.name}`}
                    onClick={() => openPerformerDialog("edit", performer)}
                  >
                    …
                  </button>
                  <button
                    className="performer-action-button performer-remove-button"
                    type="button"
                    aria-label={`Remove ${performer.name}`}
                    onClick={() => removePerformer(performer.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="roster-empty">Loading sample performers…</div>
          )}
          <div className="roster-footer">
            <span className="eyebrow">FORMATION</span>
            <span className="muted-copy">
              {program
                ? `${program.keyPoints[0].groups.length} outgoing groups`
                : "Loading"}
            </span>
          </div>
        </aside>

        <section className="editor" aria-label="Choreography editor">
          <section className="stage panel" aria-label="Rink stage">
            <div className="stage-label">
              <span className="stage-indicator" />
              FORMATION VIEW
              {program && (
                <span className="stage-rink-name">
                  · {RINK_DEFINITIONS[program.rinkPreset].label}
                </span>
              )}
            </div>
            <label className="group-visualization-toggle">
              <input
                type="checkbox"
                checked={showGroupPositions}
                onChange={(event) =>
                  setShowGroupPositions(event.currentTarget.checked)
                }
              />
              Show group positions
            </label>
            <RinkStage
              program={program}
              loadError={loadError}
              timeMs={currentTimeMs}
              showGroupPositions={showGroupPositions}
            />
          </section>

          <section className="timeline panel" aria-label="Timeline">
            <div className="timeline-heading">
              <div>
                <span className="eyebrow">CHOREOGRAPHY</span>
                <h2>Timeline</h2>
              </div>
              <output
                className="time-display timeline-current-time"
                data-testid="current-time"
              >
                {formatProgramTime(currentTimeMs)}
              </output>
              <div className="key-point-actions">
                <button
                  className="button button-muted key-point-action-button"
                  type="button"
                  aria-label="Add key point"
                  disabled={!program || keyPointTooCloseToExisting}
                  onClick={addKeyPoint}
                >
                  <svg
                    className="key-point-action-icon"
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                  >
                    <path d="M10 4v12M4 10h12" />
                  </svg>
                  KP
                </button>
                <button
                  className="button button-muted key-point-action-button"
                  type="button"
                  aria-label="Delete selected key point"
                  title="Delete selected key point"
                  disabled={!canDeleteSelectedKeyPoint}
                  onClick={deleteSelectedKeyPoint}
                >
                  <svg
                    className="key-point-action-icon"
                    viewBox="0 0 20 20"
                    aria-hidden="true"
                  >
                    <path d="M4 6h12M8 6V4h4v2m3 0-.7 10H5.7L5 6m3 3v4m4-4v4" />
                  </svg>
                  KP
                </button>
              </div>
            </div>
            <div className="timeline-scale-controls">
              <div className="timeline-zoom-controls" aria-label="Timeline zoom">
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Zoom out timeline"
                  disabled={timelineZoom <= 1}
                  onClick={() => setTimelineZoom((zoom) => Math.max(1, zoom / 2))}
                >
                  −
                </button>
                <span aria-live="polite" data-testid="timeline-zoom-level">
                  {timelineZoom}×
                </span>
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Zoom in timeline"
                  disabled={timelineZoom >= 8}
                  onClick={() => setTimelineZoom((zoom) => Math.min(8, zoom * 2))}
                >
                  +
                </button>
              </div>
            </div>
            <div className="timeline-scroll-viewport" aria-label="Timeline track">
              <div
                className="timeline-content"
                style={{ width: `${timelineZoom * 100}%` }}
              >
                <div className="timeline-scale">
                  <span>{formatProgramTime(0)}</span>
                  <output data-testid="timeline-length">
                    {formatProgramTime(timelineLengthMs)}
                  </output>
                </div>
                <div className="timeline-track">
                  <input
                    className="timeline-slider"
                    aria-label="Program timeline"
                    aria-description="Hold Control while scrubbing to snap to beats"
                    type="range"
                    min={0}
                    max={Math.max(timelineLengthMs, 1)}
                    step={10}
                    value={currentTimeMs}
                    disabled={!program || timelineLengthMs === 0}
                    onPointerDown={(event) => {
                      controlPressedRef.current = event.ctrlKey;
                    }}
                    onPointerMove={(event) => {
                      controlPressedRef.current = event.ctrlKey;
                    }}
                    onPointerUp={(event) => {
                      controlPressedRef.current = event.ctrlKey;
                    }}
                    onInput={(event) => {
                      setIsPlaying(false);
                      const nativeEvent = event.nativeEvent as Event & {
                        ctrlKey?: boolean;
                      };
                      const shouldSnap =
                        controlPressedRef.current || nativeEvent.ctrlKey === true;
                      const selectedTimeMs = Number(event.currentTarget.value);
                      updateCurrentTime(
                        shouldSnap && program
                          ? getNearestBeatTimeMs(program, selectedTimeMs)
                          : selectedTimeMs,
                      );
                    }}
                  />
                </div>
                {program && timelineLengthMs > 0 && (
                  <div className="timeline-events" aria-label="Timeline events">
                    <div className="timeline-event-lane" aria-label="Key points">
                      {program.keyPoints.map((keyPoint) => (
                        <button
                          key={keyPoint.id}
                          className="key-point-marker"
                          type="button"
                          style={{
                            left: `${(keyPoint.timeMs / timelineLengthMs) * 100}%`,
                          }}
                          aria-label={`Go to key point at ${formatProgramTime(keyPoint.timeMs)}`}
                          title={`Key point · ${formatProgramTime(keyPoint.timeMs)}`}
                          onPointerDown={(event) =>
                            beginKeyPointDrag(event, keyPoint.id)
                          }
                          onPointerMove={updateKeyPointDrag}
                          onPointerUp={finishKeyPointDrag}
                          onPointerCancel={finishKeyPointDrag}
                          onClick={() => {
                            setSelectedKeyPointId(keyPoint.id);
                            setIsPlaying(false);
                            updateCurrentTime(keyPoint.timeMs);
                          }}
                        />
                      ))}
                    </div>
                    <div className="timeline-event-lane beat-marker-lane" aria-label="Beats">
                      {program.musicSegments.flatMap((segment, segmentIndex) => {
                        const beatLengthMs = 60000 / segment.bpm;
                        const beatCount = Math.ceil(segment.lengthMs / beatLengthMs);
                        return Array.from({ length: beatCount }, (_, beatIndex) => {
                          const beatTimeMs =
                            segment.startMs + beatIndex * beatLengthMs;
                          if (beatTimeMs >= segment.startMs + segment.lengthMs) {
                            return null;
                          }
                          const isBarStart = beatIndex % segment.barSize === 0;
                          return (
                            <span
                              key={`${segmentIndex}-${beatIndex}`}
                              className={`beat-marker${isBarStart ? " beat-marker-bar" : ""}`}
                              style={{
                                left: `${(beatTimeMs / timelineLengthMs) * 100}%`,
                              }}
                              title={`${isBarStart ? "Bar" : "Beat"} · ${formatProgramTime(beatTimeMs)}`}
                              aria-hidden="true"
                            />
                          );
                        });
                      })}
                    </div>
                    <div className="timeline-event-lane" aria-label="Music segments">
                      {program.musicSegments.map((segment, index) => (
                        <span
                          key={`${segment.startMs}-${segment.lengthMs}-${index}`}
                          className="music-segment-bar"
                          style={{
                            left: `${(segment.startMs / timelineLengthMs) * 100}%`,
                            width: `${(segment.lengthMs / timelineLengthMs) * 100}%`,
                          }}
                          title={`${segment.bpm} BPM · ${segment.barSize} beats per bar`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="timeline-footer">
              <div className="playback-controls" aria-label="Playback controls">
                <button
                  className="icon-button playback-control-button"
                  type="button"
                  aria-label="Go to segment start"
                  title="Go to segment start"
                  disabled={!program?.musicSegments.length}
                  onClick={() => {
                    if (!program) return;
                    const segment = getMusicSegmentAtTime(program, currentTimeMs);
                    if (segment) {
                      setIsPlaying(false);
                      updateCurrentTime(segment.startMs);
                    }
                  }}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M1 4v12M12 4 6 10l6 6zM19 4l-6 6 6 6z" />
                  </svg>
                </button>
                <button
                  className="icon-button playback-control-button"
                  type="button"
                  aria-label="Previous beat"
                  title="Previous beat"
                  disabled={!program?.musicSegments.length}
                  onClick={() => {
                    if (!program) return;
                    setIsPlaying(false);
                    updateCurrentTime(
                      getAdjacentBeatTimeMs(program, currentTimeMs, "previous"),
                    );
                  }}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M4 4v12M16 4 8 10l8 6z" />
                  </svg>
                </button>
                <button
                  className="icon-button playback-control-button playback-toggle-button"
                  type="button"
                  aria-label={isPlaying ? "Pause preview" : "Play preview"}
                  title={isPlaying ? "Pause" : "Play"}
                  disabled={!program || timelineLengthMs === 0}
                  onClick={() => {
                    if (currentTimeMs >= timelineLengthMs) {
                      updateCurrentTime(0);
                    }
                    setIsPlaying((playing) => !playing);
                  }}
                >
                  {isPlaying ? (
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="M6 4v12M14 4v12" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" aria-hidden="true">
                      <path d="m6 3 11 7-11 7z" />
                    </svg>
                  )}
                </button>
                <button
                  className="icon-button playback-control-button"
                  type="button"
                  aria-label="Next beat"
                  title="Next beat"
                  disabled={!program?.musicSegments.length}
                  onClick={() => {
                    if (!program) return;
                    setIsPlaying(false);
                    updateCurrentTime(
                      getAdjacentBeatTimeMs(program, currentTimeMs, "next"),
                    );
                  }}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M16 4v12M4 4l8 6-8 6z" />
                  </svg>
                </button>
                <button
                  className="icon-button playback-control-button"
                  type="button"
                  aria-label="Go to segment end"
                  title="Go to segment end"
                  disabled={!program?.musicSegments.length}
                  onClick={() => {
                    if (!program) return;
                    const segment = getMusicSegmentAtTime(program, currentTimeMs);
                    if (segment) {
                      setIsPlaying(false);
                      updateCurrentTime(segment.startMs + segment.lengthMs);
                    }
                  }}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d="M19 4v12M8 4l6 6-6 6zM1 4l6 6-6 6z" />
                  </svg>
                </button>
              </div>
              <span className="playback-time" data-testid="timeline-current-time">
                {formatProgramTime(currentTimeMs)}
              </span>
              <span className="music-placeholder">
                <span aria-hidden="true">♫</span>{" "}
                {program?.musicSegments.length ?? 0} music segments
              </span>
              <span className="timeline-spacer" />
              <span className="playback-time">
                {formatProgramTime(timelineLengthMs)}
              </span>
            </div>
          </section>
        </section>

        <aside className="inspector panel" aria-label="Properties">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">EDITING</span>
              <h2>Properties</h2>
            </div>
          </div>
          <div className="inspector-empty">
            <span className="selection-mark" aria-hidden="true">◎</span>
            <p className="empty-heading">Nothing selected</p>
            <p className="muted-copy">
              Select a skater or key point to see its properties.
            </p>
          </div>
          <div className="inspector-note">
            <span className="eyebrow">MUSIC</span>
            <p className="muted-copy">
              Set a BPM to align choreography with the beat. No audio is stored
              in your program.
            </p>
          </div>
        </aside>
      </div>
      <footer className="app-footer">
        <span>Local-first choreography workspace</span>
        <span>Nothing is uploaded</span>
      </footer>
      {programDialogMode && (
        <div className="dialog-backdrop">
          <form
            className="program-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="program-dialog-title"
            onSubmit={saveProgramDetails}
          >
            <div className="program-dialog-heading">
              <span className="eyebrow">
                {programDialogMode === "new" ? "NEW PROGRAM" : "PROGRAM SETTINGS"}
              </span>
              <h2 id="program-dialog-title">
                {programDialogMode === "new" ? "Create a program" : "Edit program"}
              </h2>
            </div>
            <label className="form-field">
              <span>Program name</span>
              <input
                autoFocus
                required
                maxLength={100}
                value={draftName}
                onChange={(event) => setDraftName(event.currentTarget.value)}
              />
            </label>
            <label className="form-field">
              <span>Rink type</span>
              <select
                value={draftRinkPreset}
                onChange={(event) =>
                  setDraftRinkPreset(event.currentTarget.value as RinkPreset)
                }
              >
                {Object.values(RINK_DEFINITIONS).map((rink) => (
                  <option key={rink.id} value={rink.id}>
                    {rink.label}
                  </option>
                ))}
              </select>
            </label>
            {programDialogMode === "new" && (
              <label className="form-field">
                <span>Number of skaters</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={1}
                  required
                  value={draftPerformerCount}
                  onChange={(event) =>
                    setDraftPerformerCount(
                      Number(event.currentTarget.value),
                    )
                  }
                />
              </label>
            )}
            {programDialogMode === "new" && (
              <label className="form-field">
                <span>Music segment length (seconds)</span>
                <input
                  type="number"
                  min={1}
                  max={300}
                  step={1}
                  required
                  value={draftMusicLengthSeconds}
                  onChange={(event) =>
                    setDraftMusicLengthSeconds(Number(event.currentTarget.value))
                  }
                />
              </label>
            )}
            {programDialogMode === "new" && (
              <p className="muted-copy">
                Skaters will be placed in a centered line at rink center.
              </p>
            )}
            <div className="program-dialog-actions">
              <button
                className="button button-muted"
                type="button"
                onClick={() => setProgramDialogMode(null)}
              >
                Cancel
              </button>
              <button className="button button-primary" type="submit">
                {programDialogMode === "new" ? "Create program" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
      {performerDialogMode && (
        <div className="dialog-backdrop">
          <form
            className="program-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="performer-dialog-title"
            onSubmit={savePerformer}
          >
            <div className="program-dialog-heading">
              <span className="eyebrow">
                {performerDialogMode === "new" ? "ROSTER" : "SKATER SETTINGS"}
              </span>
              <h2 id="performer-dialog-title">
                {performerDialogMode === "new" ? "Add skater" : "Edit skater"}
              </h2>
            </div>
            <label className="form-field">
              <span>Name</span>
              <input
                autoFocus
                required
                maxLength={60}
                value={draftPerformerName}
                onChange={(event) =>
                  setDraftPerformerName(event.currentTarget.value)
                }
              />
            </label>
            <label className="form-field">
              <span>Abbreviation</span>
              <input
                required={performerDialogMode === "edit"}
                maxLength={6}
                value={draftPerformerAbbreviation}
                onChange={(event) =>
                  setDraftPerformerAbbreviation(
                    Array.from(event.currentTarget.value).slice(0, 3).join(""),
                  )
                }
              />
            </label>
            <label className="form-field form-field-color">
              <span>Color</span>
              <input
                type="color"
                value={draftPerformerColor}
                onChange={(event) =>
                  setDraftPerformerColor(event.currentTarget.value)
                }
              />
            </label>
            <div className="program-dialog-actions">
              {performerDialogMode === "edit" && editingPerformerId && (
                <button
                  className="button button-danger"
                  type="button"
                  onClick={() => removePerformer(editingPerformerId)}
                >
                  Remove skater
                </button>
              )}
              <span className="dialog-actions-spacer" />
              <button
                className="button button-muted"
                type="button"
                onClick={() => setPerformerDialogMode(null)}
              >
                Cancel
              </button>
              <button className="button button-primary" type="submit">
                {performerDialogMode === "new" ? "Add skater" : "Save"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

export default App;
