import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  createProgramArchive,
  readProgramArchive,
} from "./models/programArchive";
import { AiEditingDialog } from "./components/AiEditingDialog";
import type {
  KeyPoint,
  Performer,
  Program,
  TransitionType,
} from "./models/program";
import { parseKaraokeLrc, type KaraokeLine } from "./models/karaoke";
import { RINK_DEFINITIONS, type RinkPreset } from "./models/rink";
import {
  formatProgramTime,
  formatAngleMinutes,
  getFacingFovPath,
  getMusicTempoIntervals,
  getPerformerDisplayColorAtTime,
  getGroupVisualizationsAtTime,
  getProgramPositionsAtTime,
  getTimelineLengthMs,
} from "./models/programCalculations";
import { deserializeProgram, serializeProgram } from "./models/programJson";

const RINK_ZOOM_LEVELS = [1, 1.2, 1.5, 2, 3, 4] as const;
const TRANSITION_OPTIONS = [
  {
    type: "linear-cw",
    label: "Linear",
    direction: "clockwise",
    accessibleLabel: "Linear clockwise",
    icon: "↻",
  },
  {
    type: "linear-ccw",
    label: "Linear",
    direction: "counterclockwise",
    accessibleLabel: "Linear counterclockwise",
    icon: "↺",
  },
  {
    type: "arc-cw",
    label: "Arc",
    direction: "clockwise",
    accessibleLabel: "Arc clockwise",
    icon: "↻",
  },
  {
    type: "arc-ccw",
    label: "Arc",
    direction: "counterclockwise",
    accessibleLabel: "Arc counterclockwise",
    icon: "↺",
  },
] as const;

function getAverageGroupPosition(
  performerIds: string[],
  positions: Program["keyPoints"][number]["positions"],
  fallbackDirectionDegrees: number,
): Program["keyPoints"][number]["groups"][number]["startPosition"] {
  const memberCount = performerIds.length;
  const directionVector = performerIds.reduce(
    (vector, id) => {
      const radians = (positions[id].directionDegrees * Math.PI) / 180;
      return {
        x: vector.x + Math.sin(radians),
        y: vector.y + Math.cos(radians),
      };
    },
    { x: 0, y: 0 },
  );
  const directionDegrees =
    Math.hypot(directionVector.x, directionVector.y) <= memberCount * 1e-8
      ? fallbackDirectionDegrees
      : (Math.atan2(directionVector.x, directionVector.y) * 180) / Math.PI;

  return {
    x:
      performerIds.reduce((total, id) => total + positions[id].x, 0) /
      memberCount,
    y:
      performerIds.reduce((total, id) => total + positions[id].y, 0) /
      memberCount,
    directionDegrees: (directionDegrees + 360) % 360,
  };
}

function RinkStage({
  program,
  loadError,
  timeMs,
  groupDisplayTimeMs,
  karaokeSource,
  karaokeTimeMs,
  showGrid,
  showGroupPositions,
  editableKeyPointId,
  isFirstKeyPoint,
  editMode,
  canDragPerformers,
  rotationGroups,
  selectedPerformerIds,
  highlightedPerformerIds,
  isTransitionHighlight,
  controlKeyPressed,
  onPerformerDragStart,
  onPerformerClick,
  onPerformerPositionChange,
  onPerformerDragEnd,
  onPerformerRotationStart,
  onPerformerRotationChange,
  onPerformerRotationEnd,
}: {
  program: Program | null;
  loadError: string | null;
  timeMs: number;
  groupDisplayTimeMs: number;
  karaokeSource: string | null;
  karaokeTimeMs: number;
  showGrid: boolean;
  showGroupPositions: boolean;
  editableKeyPointId: string | null;
  isFirstKeyPoint: boolean;
  editMode: KeyPointEditMode;
  canDragPerformers: boolean;
  rotationGroups: Program["keyPoints"][number]["groups"];
  selectedPerformerIds: string[];
  highlightedPerformerIds: string[];
  isTransitionHighlight: boolean;
  controlKeyPressed: boolean;
  onPerformerDragStart: (
    performerId: string,
    startPosition: { x: number; y: number },
  ) => void;
  onPerformerClick: (performerId: string, shiftKey: boolean) => void;
  onPerformerPositionChange: (
    performerId: string,
    position: { x: number; y: number },
    controlPressed: boolean,
    gridSpacing: number,
  ) => void;
  onPerformerDragEnd: () => void;
  onPerformerRotationStart: (position: { x: number; y: number }) => void;
  onPerformerRotationChange: (
    position: { x: number; y: number },
    controlPressed: boolean,
  ) => void;
  onPerformerRotationEnd: () => void;
}) {
  const [zoomLevel, setZoomLevel] = useState(1);
  const [isRotating, setIsRotating] = useState(false);
  const [karaokeLines, setKaraokeLines] = useState<KaraokeLine[]>([]);
  const [karaokeError, setKaraokeError] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 760, height: 360 });
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const panRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const pendingZoomAnchorRef = useRef<{
    ratioX: number;
    ratioY: number;
    viewportX: number;
    viewportY: number;
  } | null>(null);
  const baseSvgSize = {
    width: Math.min(
      760,
      viewportSize.width,
      (viewportSize.height * 760) / 360,
    ),
    height: Math.min(
      360,
      viewportSize.height,
      (viewportSize.width * 360) / 760,
    ),
  };
  const scaledSvgSize = {
    width: baseSvgSize.width * zoomLevel,
    height: baseSvgSize.height * zoomLevel,
  };
  const canvasSize = {
    width: Math.max(viewportSize.width, scaledSvgSize.width),
    height: Math.max(viewportSize.height, scaledSvgSize.height),
  };
  const gridSpacing = zoomLevel >= 3 ? 0.5 : 1;
  const gridCoordinates = (dimension: number) => {
    const firstIndex = Math.ceil(-dimension / 2 / gridSpacing);
    const lastIndex = Math.floor(dimension / 2 / gridSpacing);
    return Array.from(
      { length: lastIndex - firstIndex + 1 },
      (_, index) => (firstIndex + index) * gridSpacing,
    );
  };
  const rink = program ? RINK_DEFINITIONS[program.rinkPreset] : undefined;
  const rinkScale = rink ? Math.min(716 / rink.length, 316 / rink.width) : 1;
  const rinkWidth = rink ? rink.length * rinkScale : 716;
  const rinkHeight = rink ? rink.width * rinkScale : 316;
  const rinkX = (760 - rinkWidth) / 2;
  const rinkY = (360 - rinkHeight) / 2;
  const svgX = (x: number) => rinkX + (x + (rink?.length ?? 0) / 2) * rinkScale;
  const svgY = (y: number) => rinkY + (-(y - (rink?.width ?? 0) / 2)) * rinkScale;
  const positions = program ? getProgramPositionsAtTime(program, timeMs) : {};
  const performerDragRef = useRef<{
    performerId: string;
    pointerId: number;
  } | null>(null);
  const groupVisualizations = program
    ? getGroupVisualizationsAtTime(program, groupDisplayTimeMs)
    : [];

  useEffect(() => {
    if (!karaokeSource) {
      setKaraokeLines([]);
      setKaraokeError(null);
      return;
    }

    const controller = new AbortController();
    setKaraokeLines([]);
    setKaraokeError(null);
    fetch(karaokeSource, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(
            `Could not load karaoke file (${response.status} ${response.statusText})`,
          );
        }
        return response.text();
      })
      .then((source) => setKaraokeLines(parseKaraokeLrc(source)))
      .catch((error: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setKaraokeError(
          error instanceof Error ? error.message : "Could not load karaoke file",
        );
      });

    return () => controller.abort();
  }, [karaokeSource]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const measure = () =>
      setViewportSize((size) =>
        viewport.clientWidth > 0 && viewport.clientHeight > 0
          ? {
              width: viewport.clientWidth,
              height: viewport.clientHeight,
            }
          : size,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    const anchor = pendingZoomAnchorRef.current;
    if (!viewport || !anchor) return;
    viewport.scrollLeft = Math.max(0, anchor.ratioX * canvasSize.width - anchor.viewportX);
    viewport.scrollTop = Math.max(0, anchor.ratioY * canvasSize.height - anchor.viewportY);
    pendingZoomAnchorRef.current = null;
  }, [zoomLevel, canvasSize.width, canvasSize.height]);

  function changeZoom(nextZoom: number, anchor?: { x: number; y: number }) {
    const viewport = viewportRef.current;
    const currentZoom = zoomLevel;
    const viewportX = anchor ? anchor.x : (viewport?.clientWidth ?? 0) / 2;
    const viewportY = anchor ? anchor.y : (viewport?.clientHeight ?? 0) / 2;
    const ratioX =
      ((viewport?.scrollLeft ?? 0) + viewportX) /
      Math.max(canvasSize.width, 1);
    const ratioY =
      ((viewport?.scrollTop ?? 0) + viewportY) /
      Math.max(canvasSize.height, 1);
    const nextLevel = RINK_ZOOM_LEVELS.reduce((nearest, level) =>
      Math.abs(level - nextZoom) < Math.abs(nearest - nextZoom) ? level : nearest,
    );
    if (nextLevel === currentZoom) return;
    pendingZoomAnchorRef.current = {
      ratioX,
      ratioY,
      viewportX,
      viewportY,
    };
    setZoomLevel(nextLevel);
  }

  function handleWheelZoom(event: WheelEvent) {
    event.preventDefault();
    const index = RINK_ZOOM_LEVELS.indexOf(
      zoomLevel as (typeof RINK_ZOOM_LEVELS)[number],
    );
    const nextIndex = Math.min(
      RINK_ZOOM_LEVELS.length - 1,
      Math.max(0, index + (event.deltaY < 0 ? 1 : -1)),
    );
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const bounds = viewport.getBoundingClientRect();
    changeZoom(RINK_ZOOM_LEVELS[nextIndex], {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }

    viewport.addEventListener("wheel", handleWheelZoom, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheelZoom);
  }, [zoomLevel, canvasSize.width, canvasSize.height]);

  function startViewportPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 2) return;
    const viewport = event.currentTarget;
    panRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveViewportPan(event: ReactPointerEvent<HTMLDivElement>) {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft = pan.scrollLeft - (event.clientX - pan.clientX);
    event.currentTarget.scrollTop = pan.scrollTop - (event.clientY - pan.clientY);
  }

  function finishViewportPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (panRef.current?.pointerId === event.pointerId) {
      panRef.current = null;
    }
  }

  function resetZoomAndPosition() {
    setZoomLevel(1);
    pendingZoomAnchorRef.current = null;
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ left: 0, top: 0 });
    }
  }

  const activeKaraokeLine = [...karaokeLines]
    .reverse()
    .find((line) => line.startMs <= karaokeTimeMs);
  const activeKaraokeWordIndex = activeKaraokeLine
    ? activeKaraokeLine.words.reduce(
        (activeIndex, word, index) =>
          word.startMs <= karaokeTimeMs ? index : activeIndex,
        -1,
      )
    : -1;

  function getRinkPosition(
    event: ReactPointerEvent<SVGGraphicsElement>,
  ) {
    const svg = event.currentTarget.ownerSVGElement;
    const screenMatrix = svg?.getScreenCTM();
    if (!svg || !screenMatrix || !rink) {
      return null;
    }

    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const svgPoint = point.matrixTransform(screenMatrix.inverse());
    return {
      x: (svgPoint.x - rinkX) / rinkScale - rink.length / 2,
      y: rink.width / 2 - (svgPoint.y - rinkY) / rinkScale,
    };
  }

  function startPerformerDrag(
    event: ReactPointerEvent<SVGGElement>,
    performerId: string,
  ) {
    if (!editableKeyPointId || event.button !== 0) {
      return;
    }
    if (!canDragPerformers) {
      return;
    }
    const position = getRinkPosition(event);
    if (!position) return;
    performerDragRef.current = { performerId, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
    onPerformerDragStart(performerId, position);
    event.preventDefault();
  }

  function movePerformer(event: ReactPointerEvent<SVGGElement>) {
    const drag = performerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !editableKeyPointId) {
      return;
    }
    const position = getRinkPosition(event);
    if (position) {
      onPerformerPositionChange(
        drag.performerId,
        position,
        event.ctrlKey || controlKeyPressed,
        gridSpacing,
      );
    }
  }

  function finishPerformerDrag(event: ReactPointerEvent<SVGGElement>) {
    const drag = performerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    performerDragRef.current = null;
    onPerformerDragEnd();
  }

  const selectedPosition =
    selectedPerformerIds.length === 1
      ? positions[selectedPerformerIds[0]]
      : null;
  const selectedRotationGroup = rotationGroups.find(
    (group) =>
      group.performerIds.length === selectedPerformerIds.length &&
      group.performerIds.every((id) => selectedPerformerIds.includes(id)),
  );
  const rotationCenter = selectedRotationGroup
    ? isFirstKeyPoint
      ? selectedRotationGroup.startPosition
      : selectedRotationGroup.endPosition
    : selectedPosition;
  const rotationDirectionDegrees = selectedRotationGroup
    ? isFirstKeyPoint
      ? selectedRotationGroup.startPosition.directionDegrees
      : selectedRotationGroup.endPosition.directionDegrees
    : selectedPosition?.directionDegrees ?? 0;
  const rotationDirectionRadians =
    (rotationDirectionDegrees * Math.PI) / 180;
  const rotationHandleLength = 36 / zoomLevel;
  const rotationHandleX =
    Math.sin(rotationDirectionRadians) * rotationHandleLength;
  const rotationHandleY =
    -Math.cos(rotationDirectionRadians) * rotationHandleLength;

  return (
    <>
    <div
      className="rink-viewport"
      ref={viewportRef}
      onPointerDown={startViewportPan}
      onPointerMove={moveViewportPan}
      onPointerUp={finishViewportPan}
      onPointerCancel={finishViewportPan}
      onContextMenu={(event) => event.preventDefault()}
      aria-label="Rink view; right-drag to pan"
    >
      <div
        className="rink-canvas"
        style={{ width: canvasSize.width, height: canvasSize.height }}
      >
      <svg
        ref={svgRef}
        className="rink"
        viewBox="0 0 760 360"
        width={scaledSvgSize.width}
        height={scaledSvgSize.height}
        role="img"
        aria-label="Rink workspace"
        aria-describedby="rink-description"
        preserveAspectRatio="xMidYMid meet"
      >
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
      {showGrid && rink && (
        <g
          clipPath="url(#rink-bounds)"
          className="rink-grid"
          data-testid="rink-grid"
          aria-label={`${gridSpacing === 0.5 ? "Half-meter" : "One-meter"} rink grid`}
        >
          {gridCoordinates(rink.length).map((x) => (
            <line
              key={`grid-x-${x}`}
              x1={svgX(x)}
              y1={rinkY}
              x2={svgX(x)}
              y2={rinkY + rinkHeight}
              className={
                Math.abs(x % 4) < 1e-10
                  ? "rink-grid-major"
                  : "rink-grid-minor"
              }
            />
          ))}
          {gridCoordinates(rink.width).map((y) => (
            <line
              key={`grid-y-${y}`}
              x1={rinkX}
              y1={svgY(y)}
              x2={rinkX + rinkWidth}
              y2={svgY(y)}
              className={
                Math.abs(y % 4) < 1e-10
                  ? "rink-grid-major"
                  : "rink-grid-minor"
              }
            />
          ))}
        </g>
      )}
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
                transform={`translate(${x} ${y}) scale(${1 / zoomLevel})`}
                aria-label={`Group ${group.id}, facing ${formatAngleMinutes(group.position.directionDegrees)}`}
              >
                <title>
                  {group.label} · facing{" "}
                  {formatAngleMinutes(group.position.directionDegrees)}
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
              groupDisplayTimeMs,
            );

            return (
              <g
                key={performer.id}
                data-testid={`performer-marker-${performer.id}`}
                data-rink-x={position.x}
                data-rink-y={position.y}
                transform={`translate(${x} ${y}) scale(${1 / zoomLevel})`}
                aria-label={`${performer.name}, facing ${formatAngleMinutes(position.directionDegrees)}`}
                className={[
                  editableKeyPointId && "performer-marker-editable",
                  !isTransitionHighlight &&
                    highlightedPerformerIds.includes(performer.id) &&
                    "performer-marker-selected",
                  isTransitionHighlight &&
                    highlightedPerformerIds.includes(performer.id) &&
                    "performer-marker-transition",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onPointerDown={(event) =>
                  startPerformerDrag(event, performer.id)
                }
                onClick={(event) => {
                  if (editableKeyPointId) {
                    onPerformerClick(performer.id, event.shiftKey);
                  }
                }}
                onPointerMove={movePerformer}
                onPointerUp={finishPerformerDrag}
                onPointerCancel={finishPerformerDrag}
              >
                <title>
                  {performer.name} ·                   facing {formatAngleMinutes(position.directionDegrees)}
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
            {loadError ? "Program unavailable" : "Loading program"}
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
              transform={`translate(${svgX(group.position.x)} ${svgY(group.position.y)}) scale(${1 / zoomLevel})`}
              aria-label={`Group ${group.id} current position`}
            >
              <title>
                {group.label} · facing{" "}
                {formatAngleMinutes(group.position.directionDegrees)}
              </title>
              <circle r="10" fill="transparent" pointerEvents="all" />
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
      {editableKeyPointId &&
        (editMode === "arriving" || isFirstKeyPoint) &&
        rotationCenter &&
        selectedPerformerIds.length > 0 && (
          <g
            className="performer-rotation-knob"
            data-testid="performer-rotation-knob"
            data-direction-degrees={rotationDirectionDegrees}
            aria-label="Rotate selected skater or group"
          >
            <line
              x1={svgX(rotationCenter.x)}
              y1={svgY(rotationCenter.y)}
              x2={svgX(rotationCenter.x) + rotationHandleX}
              y2={svgY(rotationCenter.y) + rotationHandleY}
            />
            <circle
              cx={svgX(rotationCenter.x) + rotationHandleX}
              cy={svgY(rotationCenter.y) + rotationHandleY}
              r={7 / zoomLevel}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                const position = getRinkPosition(event);
                if (!position) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                onPerformerRotationStart(position);
                setIsRotating(true);
                event.preventDefault();
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                  return;
                }
                const position = getRinkPosition(event);
                if (position) {
                  onPerformerRotationChange(
                    position,
                    event.ctrlKey || controlKeyPressed,
                  );
                }
              }}
              onPointerUp={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  onPerformerRotationEnd();
                  setIsRotating(false);
                }
              }}
              onPointerCancel={() => {
                onPerformerRotationEnd();
                setIsRotating(false);
              }}
            />
            {isRotating && (
              <text
                data-testid="rotation-angle-label"
                x={svgX(rotationCenter.x) + rotationHandleX * 1.5 + 10 / zoomLevel}
                y={svgY(rotationCenter.y) + rotationHandleY * 1.5}
                fontSize={14 / zoomLevel}
                className="rotation-angle-label"
                pointerEvents="none"
              >
                {formatAngleMinutes(rotationDirectionDegrees)}
              </text>
            )}
          </g>
        )}
        </svg>
        </div>
      </div>
        <div className="rink-controls-row">
        {karaokeSource && (
          <div
            className={`karaoke-display${karaokeError ? " karaoke-error" : ""}`}
            role="group"
            aria-label="Karaoke lyrics"
            title={karaokeError ?? undefined}
          >
            {karaokeError ? (
              "Lyrics unavailable"
            ) : (
              activeKaraokeLine?.words.map((word, index) => (
                <span
                  key={`${word.startMs}-${index}`}
                  className={
                    index === activeKaraokeWordIndex
                      ? "karaoke-word karaoke-word-active"
                      : "karaoke-word"
                  }
                  aria-current={
                    index === activeKaraokeWordIndex ? "true" : undefined
                  }
                >
                  {word.text}
                  {index < activeKaraokeLine.words.length - 1 ? " " : ""}
                </span>
              ))
            )}
          </div>
        )}
        <div className="zoom-controls rink-zoom-controls" role="group" aria-label="Rink zoom">
          <button
            type="button"
            aria-label="Zoom out rink"
            title="Zoom out"
            disabled={zoomLevel <= RINK_ZOOM_LEVELS[0]}
            onClick={() => {
              const index = RINK_ZOOM_LEVELS.indexOf(
                zoomLevel as (typeof RINK_ZOOM_LEVELS)[number],
              );
              changeZoom(RINK_ZOOM_LEVELS[Math.max(0, index - 1)]);
            }}
          >
            −
          </button>
          <output aria-label="Rink zoom level">{zoomLevel}×</output>
          <button
            type="button"
            aria-label="Zoom in rink"
            title="Zoom in"
            disabled={zoomLevel >= RINK_ZOOM_LEVELS.at(-1)!}
            onClick={() => {
              const index = RINK_ZOOM_LEVELS.indexOf(
                zoomLevel as (typeof RINK_ZOOM_LEVELS)[number],
              );
              changeZoom(
                RINK_ZOOM_LEVELS[Math.min(RINK_ZOOM_LEVELS.length - 1, index + 1)],
              );
            }}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Reset rink zoom"
            title="Reset zoom"
            onClick={resetZoomAndPosition}
          >
            Reset
          </button>
        </div>
      </div>
    </>
  );
}

type ProgramDialogMode = "new" | "edit";
type PerformerDialogMode = "new" | "edit";
type KeyPointEditMode = "arriving" | "departing";
type PendingReplacement =
  | { type: "new" }
  | { type: "import"; file: File };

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

  for (const segment of getMusicTempoIntervals(program)) {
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
  let adjacentBeatTimeMs: number | null = null;
  for (const segment of getMusicTempoIntervals(program)) {
    const beatLengthMs = 60000 / segment.bpm;
    const lastBeatIndex = Math.ceil(segment.lengthMs / beatLengthMs) - 1;
    const relativeBeat = (timeMs - segment.startMs) / beatLengthMs;
    const beatIndex =
      direction === "previous"
        ? Math.min(lastBeatIndex, Math.ceil(relativeBeat - 1e-9) - 1)
        : Math.max(0, Math.floor(relativeBeat + 1e-9) + 1);
    if (beatIndex < 0 || beatIndex > lastBeatIndex) {
      continue;
    }

    const beatTimeMs = segment.startMs + beatIndex * beatLengthMs;
    if (direction === "previous" && beatTimeMs >= timeMs) {
      continue;
    }
    if (direction === "next" && beatTimeMs <= timeMs) {
      continue;
    }
    if (
      adjacentBeatTimeMs === null ||
      (direction === "previous"
        ? beatTimeMs > adjacentBeatTimeMs
        : beatTimeMs < adjacentBeatTimeMs)
    ) {
      adjacentBeatTimeMs = beatTimeMs;
    }
  }
  return adjacentBeatTimeMs ?? timeMs;
}

function createKeyPointId(program: Program): string {
  const keyPointIds = new Set(program.keyPoints.map(({ id }) => id));
  let suffix = program.keyPoints.length;
  while (keyPointIds.has(`kp-${suffix}`)) {
    suffix += 1;
  }
  return `kp-${suffix}`;
}

function createGroupId(keyPoint: KeyPoint): string {
  const groupIds = new Set(keyPoint.groups.map(({ id }) => id));
  let suffix = keyPoint.groups.length + 1;
  while (groupIds.has(`group-${suffix}`)) {
    suffix += 1;
  }
  return `group-${suffix}`;
}

function rotateRinkPoint(
  point: { x: number; y: number },
  center: { x: number; y: number },
  degrees: number,
) {
  const radians = (degrees * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const x = point.x - center.x;
  const y = point.y - center.y;
  return {
    x: center.x + x * cosine + y * sine,
    y: center.y - x * sine + y * cosine,
  };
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
    keyPoints: [
      {
        id: "kp-0",
        timeMs: 0,
        positions,
        performerTransitions: {},
        groups: [],
      },
    ],
    musicSegments: [
      {
        startMs: 0,
        lengthMs: musicLengthSeconds * 1000,
        tempoSegments: [
          { startMs: 0, bpm: 120, barSize: 4 },
        ],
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
  const [cleanProgramSnapshot, setCleanProgramSnapshot] = useState<
    string | null
  >(null);
  const programSnapshot = useMemo(
    () => (program ? JSON.stringify(program) : null),
    [program],
  );
  const hasUnsavedChanges =
    !!program && cleanProgramSnapshot !== programSnapshot;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [rinkViewResetKey, setRinkViewResetKey] = useState(0);
  const timelineViewportRef = useRef<HTMLDivElement>(null);
  const timelinePanRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showGroupPositions, setShowGroupPositions] = useState(false);
  const [controlKeyPressed, setControlKeyPressed] = useState(false);
  const [shiftKeyPressed, setShiftKeyPressed] = useState(false);
  const [draggingKeyPointId, setDraggingKeyPointId] = useState<string | null>(
    null,
  );
  const [isTimelinePanning, setIsTimelinePanning] = useState(false);
  const [rosterExpanded, setRosterExpanded] = useState(true);
  const [groupsExpanded, setGroupsExpanded] = useState(true);
  const [editMode, setEditMode] = useState<KeyPointEditMode>("arriving");
  const [selectedPerformerIds, setSelectedPerformerIds] = useState<string[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedSourceKeyPointId, setSelectedSourceKeyPointId] = useState<
    string | null
  >(null);
  const [programDialogMode, setProgramDialogMode] =
    useState<ProgramDialogMode | null>(null);
  const [pendingReplacement, setPendingReplacement] =
    useState<PendingReplacement | null>(null);
  const [isAiEditingDialogOpen, setIsAiEditingDialogOpen] = useState(false);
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
  const suppressKeyPointClickRef = useRef(false);
  const performerDragRef = useRef<{
    performerId: string;
    keyPointId: string;
    previousProgram: Program;
    startPosition: { x: number; y: number };
  } | null>(null);
  const rotationDragRef = useRef<{
    keyPointId: string;
    previousProgram: Program;
    performerIds: string[];
    center: { x: number; y: number; directionDegrees: number };
    startAngle: number;
    initialPositions: Program["keyPoints"][number]["positions"];
    groupId: string | null;
  } | null>(null);
  const controlPressedRef = useRef(false);
  const currentTimeRef = useRef(0);
  const importInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const importedAssetUrlsRef = useRef<Record<string, string>>({});
  const [importedAssetUrls, setImportedAssetUrls] = useState<
    Record<string, string>
  >({});
  const timelineLengthMs = program ? getTimelineLengthMs(program) : 0;
  const pageFileName = window.location.pathname.split("/").at(-1) ?? "";
  const pageProgramName = pageFileName.toLowerCase().endsWith(".html")
    ? decodeURIComponent(pageFileName.slice(0, -".html".length)) || "index"
    : "index";
  const pageResourceBase = pageFileName.toLowerCase().endsWith(".html")
    ? new URL(".", window.location.href)
    : new URL(import.meta.env.BASE_URL, window.location.origin);
  const getMediaUrl = (fileName: string) =>
    importedAssetUrls[fileName] ??
    new URL(encodeURIComponent(fileName), pageResourceBase).pathname;
  const activeMusicSegment =
    program?.musicSegments.find(
      (segment) =>
        currentTimeMs >= segment.startMs &&
        currentTimeMs < segment.startMs + segment.lengthMs,
    ) ?? null;

  useEffect(() => {
    const updateModifierKeys = (event: KeyboardEvent) => {
      controlPressedRef.current = event.ctrlKey;
      setControlKeyPressed(event.ctrlKey);
      setShiftKeyPressed(event.shiftKey);
    };
    const clearModifierKeys = () => {
      controlPressedRef.current = false;
      setControlKeyPressed(false);
      setShiftKeyPressed(false);
    };
    window.addEventListener("keydown", updateModifierKeys);
    window.addEventListener("keyup", updateModifierKeys);
    window.addEventListener("blur", clearModifierKeys);
    return () => {
      window.removeEventListener("keydown", updateModifierKeys);
      window.removeEventListener("keyup", updateModifierKeys);
      window.removeEventListener("blur", clearModifierKeys);
    };
  }, []);

  function updateCurrentTime(timeMs: number) {
    const clampedTime = Math.min(Math.max(0, timeMs), timelineLengthMs);
    currentTimeRef.current = clampedTime;
    setCurrentTimeMs(clampedTime);
  }

  function applyAiProgramEdit(nextProgram: Program) {
    dispatchProgramHistory({ type: "commit", program: nextProgram });
    setIsPlaying(false);
    setSelectedPerformerIds([]);
    setSelectedGroupId(null);
    setSelectedSourceKeyPointId(null);
    updateCurrentTime(
      Math.min(currentTimeRef.current, getTimelineLengthMs(nextProgram)),
    );
    setIsAiEditingDialogOpen(false);
  }

  function startPreview() {
    if (!program) return;

    let startTimeMs = currentTimeRef.current;
    if (startTimeMs >= timelineLengthMs) {
      startTimeMs = 0;
      updateCurrentTime(startTimeMs);
    }

    const audioSegment = program.musicSegments.find(
      (segment) =>
        segment.audioFile &&
        startTimeMs >= segment.startMs &&
        startTimeMs < segment.startMs + segment.lengthMs,
    );
    setPlaybackError(null);
    if (!audioSegment?.audioFile) {
      setIsPlaying(true);
      return;
    }

    const audio = audioRef.current;
    if (!audio) {
      setPlaybackError("Audio playback is unavailable in this browser.");
      return;
    }

    const source = getMediaUrl(audioSegment.audioFile);
    if (audio.getAttribute("src") !== source) {
      audio.src = source;
    }
    try {
      audio.pause();
      audio.currentTime = (startTimeMs - audioSegment.startMs) / 1000;
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch((error: unknown) => {
          setIsPlaying(false);
          setPlaybackError(
            error instanceof Error
              ? `Could not play music: ${error.message}`
              : "Could not play music.",
          );
        });
    } catch (error) {
      setIsPlaying(false);
      setPlaybackError(
        error instanceof Error
          ? `Could not play music: ${error.message}`
          : "Could not play music.",
      );
    }
  }

  function startTimelinePan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 2) return;
    const viewport = event.currentTarget;
    timelinePanRef.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };
    setIsTimelinePanning(true);
    viewport.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveTimelinePan(event: ReactPointerEvent<HTMLDivElement>) {
    const pan = timelinePanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft =
      pan.scrollLeft - (event.clientX - pan.clientX);
    event.currentTarget.scrollTop =
      pan.scrollTop - (event.clientY - pan.clientY);
  }

  function finishTimelinePan(event: ReactPointerEvent<HTMLDivElement>) {
    if (timelinePanRef.current?.pointerId === event.pointerId) {
      timelinePanRef.current = null;
      setIsTimelinePanning(false);
    }
  }

  function resetTimelineZoomAndPosition() {
    setTimelineZoom(1);
    timelineViewportRef.current?.scrollTo({ left: 0, top: 0 });
  }

  function resetViewsForProgramChange() {
    setRinkViewResetKey((key) => key + 1);
    resetTimelineZoomAndPosition();
  }

  const keyPointTimeMs = Math.round(currentTimeMs);
  const playheadKeyPoint =
    program?.keyPoints.find(({ timeMs }) => timeMs === currentTimeMs) ?? null;

  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }

    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedChanges]);
  const selectedKeyPoint = playheadKeyPoint;
  const editableKeyPoint = playheadKeyPoint;
  const editableKeyPointIndex = editableKeyPoint
    ? program?.keyPoints.findIndex(({ id }) => id === editableKeyPoint.id) ?? -1
    : -1;
  const selectedKeyPointIndex =
    selectedKeyPoint
      ? program?.keyPoints.findIndex(({ id }) => id === selectedKeyPoint.id) ?? -1
      : -1;
  const activeTransitionSourceIndex =
    program && editableKeyPointIndex >= 0
      ? editMode === "arriving"
        ? editableKeyPointIndex - 1
        : editableKeyPointIndex < program.keyPoints.length - 1
          ? editableKeyPointIndex
          : -1
      : program
        ? program.keyPoints.findIndex(
            (keyPoint, index) =>
              index < program.keyPoints.length - 1 &&
              currentTimeMs > keyPoint.timeMs &&
              currentTimeMs < program.keyPoints[index + 1].timeMs,
          )
        : -1;
  const activeTransitionSourceKeyPoint =
    activeTransitionSourceIndex >= 0
      ? program?.keyPoints[activeTransitionSourceIndex] ?? null
      : null;
  const arrivingGroups =
    program && editableKeyPointIndex > 0
      ? program.keyPoints[editableKeyPointIndex - 1].groups
      : [];
  const departingGroups = editableKeyPoint?.groups ?? [];
  const rotationGroups =
    editMode === "arriving"
      ? arrivingGroups
      : editableKeyPointIndex === 0
        ? departingGroups
        : [];
  const canEditArriving = editableKeyPointIndex > 0;
  const hasDepartingTransition =
    !!program &&
    editableKeyPointIndex >= 0 &&
    editableKeyPointIndex < program.keyPoints.length - 1;
  const canEditDeparting =
    editableKeyPointIndex === 0 || hasDepartingTransition;
  const selectedTransitionSourceKeyPoint =
    program && editableKeyPointIndex >= 0
      ? editMode === "arriving"
        ? canEditArriving
          ? program.keyPoints[editableKeyPointIndex - 1]
          : null
        : hasDepartingTransition
          ? editableKeyPoint
          : null
      : null;
  const selectedTransitionGroups =
    editMode === "arriving" ? arrivingGroups : departingGroups;
  const selectedTransitionGroup =
    selectedTransitionSourceKeyPoint?.id === selectedSourceKeyPointId
      ? selectedTransitionGroups.find(
          (group) =>
            group.id === selectedGroupId &&
            group.performerIds.length === selectedPerformerIds.length &&
            group.performerIds.every((id) =>
              selectedPerformerIds.includes(id),
            ),
        ) ?? null
      : null;
  const selectedTransitionPerformerId =
    selectedTransitionSourceKeyPoint &&
    selectedTransitionSourceKeyPoint.id === selectedSourceKeyPointId &&
    selectedPerformerIds.length === 1 &&
    !selectedTransitionGroups.some(({ performerIds }) =>
      performerIds.includes(selectedPerformerIds[0]),
    )
      ? selectedPerformerIds[0]
      : null;
  const displayedGroups = activeTransitionSourceKeyPoint?.groups ?? [];
  const selectedDisplayedGroup =
    selectedSourceKeyPointId === activeTransitionSourceKeyPoint?.id
      ? displayedGroups.find(
          (group) =>
            group.id === selectedGroupId &&
            group.performerIds.length === selectedPerformerIds.length &&
            group.performerIds.every((id) =>
              selectedPerformerIds.includes(id),
            ),
        ) ?? null
      : null;
  const selectedDisplayedPerformerId =
    selectedSourceKeyPointId === activeTransitionSourceKeyPoint?.id &&
    selectedGroupId === null &&
    selectedPerformerIds.length === 1 &&
    !displayedGroups.some(({ performerIds }) =>
      performerIds.includes(selectedPerformerIds[0]),
    )
      ? selectedPerformerIds[0]
      : null;
  const highlightedPerformerIds = selectedDisplayedGroup
    ? selectedDisplayedGroup.performerIds
    : selectedDisplayedPerformerId
      ? [selectedDisplayedPerformerId]
      : [];
  const isTransitionHighlight =
    !!activeTransitionSourceKeyPoint && !playheadKeyPoint;
  const selectedPerformerNames =
    program &&
    highlightedPerformerIds.length > 0 &&
    selectedPerformerIds
      .map((id) =>
        program.performers.find(({ id: performerId }) => performerId === id)
          ?.name,
      )
      .filter((name): name is string => name !== undefined)
      .join(", ");
  const keyPointTooCloseToExisting = program?.keyPoints.some(
    (keyPoint) => Math.abs(keyPoint.timeMs - keyPointTimeMs) <= 100,
  ) ?? true;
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
    keyPoints[previousIndex] = {
      ...keyPoints[previousIndex],
      groups: [],
      performerTransitions:
        previousIndex === keyPoints.length - 1
          ? {}
          : keyPoints[previousIndex].performerTransitions,
    };
    dispatchProgramHistory({
      type: "commit",
      program: { ...program, keyPoints },
    });
    setSelectedSourceKeyPointId(null);
    setIsPlaying(false);
    updateCurrentTime(keyPoints[previousIndex].timeMs);
  }

  function getKeyPointEditContext(keyPointId: string): {
    editMode: KeyPointEditMode;
    keepSelectedGroup: boolean;
  } {
    const keyPointIndex =
      program?.keyPoints.findIndex(({ id }) => id === keyPointId) ?? -1;
    const selectedSourceIndex =
      program?.keyPoints.findIndex(
        ({ id }) => id === selectedSourceKeyPointId,
      ) ?? -1;
    const keepSelectedGroup =
      selectedGroupId !== null &&
      selectedPerformerIds.length > 0 &&
      selectedSourceIndex >= 0 &&
      (selectedSourceIndex === keyPointIndex ||
        selectedSourceIndex === keyPointIndex - 1);

    return {
      editMode: keepSelectedGroup
        ? selectedSourceIndex === keyPointIndex
          ? "departing"
          : "arriving"
        : keyPointIndex > 0
          ? "arriving"
          : "departing",
      keepSelectedGroup,
    };
  }

  function beginKeyPointDrag(
    event: ReactPointerEvent<HTMLButtonElement>,
    keyPointId: string,
  ) {
    if (
      !program ||
      program.keyPoints[0]?.id === keyPointId ||
      event.button !== 0 ||
      !event.shiftKey
    ) {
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
    setDraggingKeyPointId(keyPointId);
    if (playheadKeyPoint?.id !== keyPointId) {
      const { editMode: nextEditMode, keepSelectedGroup } =
        getKeyPointEditContext(keyPointId);
      setEditMode(nextEditMode);
      if (!keepSelectedGroup) {
        setSelectedPerformerIds([]);
        setSelectedGroupId(null);
        setSelectedSourceKeyPointId(null);
      }
    }
    suppressKeyPointClickRef.current = true;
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
    setDraggingKeyPointId(null);
    const keyPoint = program.keyPoints.find(({ id }) => id === drag.id);
    if (keyPoint) {
      updateCurrentTime(keyPoint.timeMs);
    }
  }

  function selectKeyPoint(keyPointId: string) {
    if (suppressKeyPointClickRef.current) {
      suppressKeyPointClickRef.current = false;
      return;
    }
    if (playheadKeyPoint?.id === keyPointId) {
      const nextMode = editMode === "arriving" ? "departing" : "arriving";
      const keyPointIndex =
        program?.keyPoints.findIndex(({ id }) => id === keyPointId) ?? -1;
      const canSelectMode =
        nextMode === "arriving"
          ? keyPointIndex > 0
          : keyPointIndex === 0 ||
            keyPointIndex < (program?.keyPoints.length ?? 0) - 1;
      if (canSelectMode) {
        setEditMode(nextMode);
      }
    } else {
      const { editMode: nextEditMode, keepSelectedGroup } =
        getKeyPointEditContext(keyPointId);
      setEditMode(nextEditMode);
      if (!keepSelectedGroup) {
        setSelectedPerformerIds([]);
        setSelectedGroupId(null);
        setSelectedSourceKeyPointId(null);
      }
    }
    setIsPlaying(false);
    const keyPoint = program?.keyPoints.find(({ id }) => id === keyPointId);
    if (keyPoint) {
      updateCurrentTime(keyPoint.timeMs);
    }
  }

  function startPerformerDrag(
    performerId: string,
    startPosition: { x: number; y: number },
  ) {
    if (!program || !editableKeyPoint) {
      return;
    }
    const arrivingGroup = arrivingGroups.find(({ performerIds }) =>
      performerIds.includes(performerId),
    );
    const performerIds = arrivingGroup?.performerIds ?? [performerId];
    if (editMode === "arriving") {
      setSelectedPerformerIds(performerIds);
      setSelectedGroupId(arrivingGroup?.id ?? null);
      setSelectedSourceKeyPointId(selectedTransitionSourceKeyPoint?.id ?? null);
    }
    performerDragRef.current = {
      performerId,
      keyPointId: editableKeyPoint.id,
      previousProgram: program,
      startPosition,
    };
    setIsPlaying(false);
    updateCurrentTime(editableKeyPoint.timeMs);
  }

  function selectPerformer(performerId: string) {
    const groups = editMode === "arriving" ? arrivingGroups : departingGroups;
    const group = groups.find(({ performerIds }) =>
      performerIds.includes(performerId),
    );
    setSelectedPerformerIds(group?.performerIds ?? [performerId]);
    setSelectedGroupId(group?.id ?? null);
    setSelectedSourceKeyPointId(selectedTransitionSourceKeyPoint?.id ?? null);
  }

  function handlePerformerClick(performerId: string, shiftKey: boolean) {
    if (editMode === "departing") {
      toggleDepartingGroupMember(performerId, shiftKey);
    } else {
      selectPerformer(performerId);
    }
  }

  function toggleDepartingGroupMember(
    performerId: string,
    shiftKey: boolean,
  ) {
    if (
      !program ||
      !editableKeyPoint ||
      editMode !== "departing" ||
      !hasDepartingTransition
    ) {
      selectPerformer(performerId);
      return;
    }

    if (!shiftKey) {
      selectPerformer(performerId);
      return;
    }

    let targetGroupId = selectedGroupId;
    const memberGroup = departingGroups.find(({ performerIds }) =>
      performerIds.includes(performerId),
    );
    if (!targetGroupId && memberGroup) {
      targetGroupId = memberGroup.id;
    }
    if (!targetGroupId) {
      targetGroupId = createGroupId(editableKeyPoint);
    }

    const currentPositions = editableKeyPoint.positions;
    const nextKeyPoint = program.keyPoints[editableKeyPointIndex + 1];
    if (!nextKeyPoint) {
      throw new Error(
        "Departing group membership edits require a following key point.",
      );
    }

    const groups = editableKeyPoint.groups.map((group) => ({
      ...group,
      performerIds: group.performerIds.filter((id) => id !== performerId),
    }));
    const targetGroup = groups.find(({ id }) => id === targetGroupId);
    const wasInTarget = memberGroup?.id === targetGroupId;
    let nextGroups = groups;

    if (!wasInTarget) {
      if (targetGroup) {
        targetGroup.performerIds.push(performerId);
        targetGroup.performerIds.sort(
          (left, right) =>
            program.performers.findIndex(({ id }) => id === left) -
            program.performers.findIndex(({ id }) => id === right),
        );
      } else {
        const center = currentPositions[performerId];
        const endCenter = nextKeyPoint.positions[performerId];
        nextGroups = [
          ...groups,
          {
            id: targetGroupId,
            performerIds: [performerId],
            transitionType: "linear-cw",
            startPosition: {
              x: center.x,
              y: center.y,
              directionDegrees: center.directionDegrees,
            },
            endPosition: {
              x: endCenter.x,
              y: endCenter.y,
              directionDegrees: endCenter.directionDegrees,
            },
            endScaleX: 1,
            endScaleY: 1,
          },
        ];
      }
    }

    const originalGroups = editableKeyPoint.groups;
    nextGroups = nextGroups
      .filter(({ performerIds }) => performerIds.length > 0)
      .map((group) => {
        const original = originalGroups.find(({ id }) => id === group.id);
        const unchanged =
          original &&
          original.performerIds.length === group.performerIds.length &&
          original.performerIds.every((id, i) => id === group.performerIds[i]);
        if (unchanged) return original;
        return {
          ...group,
          startPosition: getAverageGroupPosition(
            group.performerIds,
            currentPositions,
            group.startPosition.directionDegrees,
          ),
          endPosition: getAverageGroupPosition(
            group.performerIds,
            nextKeyPoint.positions,
            group.endPosition.directionDegrees,
          ),
        };
      });
    const updatedKeyPoints = program.keyPoints.map((keyPoint) =>
      keyPoint.id === editableKeyPoint.id
        ? { ...keyPoint, groups: nextGroups }
        : keyPoint,
    );
    dispatchProgramHistory({
      type: "commit",
      program: { ...program, keyPoints: updatedKeyPoints },
    });
    setSelectedGroupId(targetGroupId);
    setSelectedSourceKeyPointId(editableKeyPoint.id);
    setSelectedPerformerIds(
      wasInTarget
        ? []
        : (nextGroups.find(({ id }) => id === targetGroupId)?.performerIds ?? [
            performerId,
          ]),
    );
  }

  function updateSelectedGroupTransitionType(
    transitionType: TransitionType,
  ) {
    if (
      !program ||
      !selectedTransitionSourceKeyPoint ||
      !selectedTransitionGroup
    ) {
      return;
    }

    dispatchProgramHistory({
      type: "commit",
      program: {
        ...program,
        keyPoints: program.keyPoints.map((keyPoint) =>
          keyPoint.id === selectedTransitionSourceKeyPoint.id
            ? {
                ...keyPoint,
                groups: keyPoint.groups.map((group) =>
                  group.id === selectedTransitionGroup.id
                    ? { ...group, transitionType }
                    : group,
                ),
              }
            : keyPoint,
        ),
      },
    });
  }

  function updateSelectedPerformerTransitionType(
    transitionType: TransitionType,
  ) {
    if (
      !program ||
      !selectedTransitionSourceKeyPoint ||
      !selectedTransitionPerformerId
    ) {
      return;
    }

    dispatchProgramHistory({
      type: "commit",
      program: {
        ...program,
        keyPoints: program.keyPoints.map((keyPoint) =>
          keyPoint.id === selectedTransitionSourceKeyPoint.id
            ? {
                ...keyPoint,
                performerTransitions: {
                  ...keyPoint.performerTransitions,
                  [selectedTransitionPerformerId]: transitionType,
                },
              }
            : keyPoint,
        ),
      },
    });
  }

  function updatePerformerPosition(
    performerId: string,
    position: { x: number; y: number },
    controlPressed: boolean,
    gridSpacing: number,
  ) {
    const drag = performerDragRef.current;
    if (!drag || drag.performerId !== performerId) {
      return;
    }

    const arrivingGroup = arrivingGroups.find(({ performerIds: ids }) =>
      ids.includes(performerId),
    );
    let deltaX = position.x - drag.startPosition.x;
    let deltaY = position.y - drag.startPosition.y;
    const snapToGrid = showGrid !== controlPressed;
    if (arrivingGroup && snapToGrid) {
      deltaX = Math.round(deltaX / gridSpacing) * gridSpacing;
      deltaY = Math.round(deltaY / gridSpacing) * gridSpacing;
    }
    const positions = drag.previousProgram.keyPoints.find(
      ({ id }) => id === drag.keyPointId,
    )?.positions;
    if (!positions) return;
    const keyPoints = drag.previousProgram.keyPoints.map((keyPoint) =>
      keyPoint.id === drag.keyPointId
        ? {
            ...keyPoint,
            positions: Object.fromEntries(
              Object.entries(keyPoint.positions).map(([id, original]) => {
                if (
                  id !== performerId &&
                  !arrivingGroup?.performerIds.includes(id)
                ) {
                  return [id, original];
                }
                const x = original.x + deltaX;
                const y = original.y + deltaY;
                return [
                  id,
                  {
                    ...original,
                    x:
                      snapToGrid && !arrivingGroup
                        ? Math.round(x / gridSpacing) * gridSpacing
                        : x,
                    y:
                      snapToGrid && !arrivingGroup
                        ? Math.round(y / gridSpacing) * gridSpacing
                        : y,
                  },
                ];
              }),
            ),
          }
        : keyPoint,
    );
    if (arrivingGroup) {
      const previousKeyPointIndex =
        drag.previousProgram.keyPoints.findIndex(
          ({ id }) => id === drag.keyPointId,
        ) - 1;
      if (previousKeyPointIndex >= 0) {
        const previous = keyPoints[previousKeyPointIndex];
        keyPoints[previousKeyPointIndex] = {
          ...previous,
          groups: previous.groups.map((group) =>
            group.id === arrivingGroup.id
              ? {
                  ...group,
                  endPosition: {
                    ...group.endPosition,
                    x: group.endPosition.x + deltaX,
                    y: group.endPosition.y + deltaY,
                  },
                }
              : group,
          ),
        };
      }
    }
    dispatchProgramHistory({
      type: "preview",
      program: { ...drag.previousProgram, keyPoints },
    });
  }

  function startPerformerRotation(pointer: { x: number; y: number }) {
    if (!program || !editableKeyPoint || selectedPerformerIds.length === 0) {
      return;
    }
    const group = selectedGroupId
      ? rotationGroups.find(({ id }) => id === selectedGroupId)
      : undefined;
    const keyPointPositions = editableKeyPoint.positions;
    const center = group
      ? editableKeyPointIndex === 0
        ? group.startPosition
        : group.endPosition
      : keyPointPositions[selectedPerformerIds[0]];
    if (!center) return;

    rotationDragRef.current = {
      keyPointId: editableKeyPoint.id,
      previousProgram: program,
      performerIds: group?.performerIds ?? selectedPerformerIds,
      center,
      startAngle:
        (Math.atan2(pointer.x - center.x, pointer.y - center.y) * 180) /
        Math.PI,
      initialPositions: keyPointPositions,
      groupId: group?.id ?? null,
    };
  }

  function updatePerformerRotation(
    pointer: { x: number; y: number },
    controlPressed: boolean,
  ) {
    const drag = rotationDragRef.current;
    if (!drag) return;

    const pointerAngle =
      (Math.atan2(
        pointer.x - drag.center.x,
        pointer.y - drag.center.y,
      ) *
        180) /
      Math.PI;
    let rotationDegrees = pointerAngle - drag.startAngle;
    rotationDegrees = ((rotationDegrees + 540) % 360) - 180;
    if (showGrid !== controlPressed) {
      const referenceDirection = drag.center.directionDegrees;
      const snappedDirection =
        Math.round((referenceDirection + rotationDegrees) / 15) * 15;
      rotationDegrees = snappedDirection - referenceDirection;
    }

    const keyPoints = drag.previousProgram.keyPoints.map((keyPoint, index) => {
      if (keyPoint.id === drag.keyPointId) {
        const positions = { ...keyPoint.positions };
        for (const id of drag.performerIds) {
          const initial = drag.initialPositions[id];
          const rotated = rotateRinkPoint(initial, drag.center, rotationDegrees);
          positions[id] = {
            ...initial,
            ...rotated,
            directionDegrees:
              ((initial.directionDegrees + rotationDegrees) % 360 + 360) % 360,
          };
        }
        return {
          ...keyPoint,
          positions,
          groups:
            drag.groupId && index === 0
              ? keyPoint.groups.map((group) =>
                  group.id === drag.groupId
                    ? {
                        ...group,
                        startPosition: {
                          ...group.startPosition,
                          directionDegrees:
                            ((group.startPosition.directionDegrees +
                              rotationDegrees) %
                              360 +
                              360) %
                            360,
                        },
                      }
                    : group,
                )
              : keyPoint.groups,
        };
      }
      if (
        drag.groupId &&
        index ===
          drag.previousProgram.keyPoints.findIndex(
            ({ id }) => id === drag.keyPointId,
          ) -
            1
      ) {
        return {
          ...keyPoint,
          groups: keyPoint.groups.map((group) =>
            group.id === drag.groupId
              ? {
                  ...group,
                  endPosition: {
                    ...group.endPosition,
                    directionDegrees:
                      ((group.endPosition.directionDegrees + rotationDegrees) %
                        360 +
                        360) %
                      360,
                  },
                }
              : group,
          ),
        };
      }
      return keyPoint;
    });
    dispatchProgramHistory({
      type: "preview",
      program: { ...drag.previousProgram, keyPoints },
    });
  }

  function finishPerformerRotation() {
    const drag = rotationDragRef.current;
    if (!drag) return;
    dispatchProgramHistory({
      type: "commit-preview",
      previous: drag.previousProgram,
    });
    rotationDragRef.current = null;
  }

  function finishPerformerDrag() {
    const drag = performerDragRef.current;
    if (!drag) {
      return;
    }
    const originalPosition =
      drag.previousProgram.keyPoints.find(
        ({ id }) => id === drag.keyPointId,
      )?.positions[drag.performerId];
    const currentPosition =
      program?.keyPoints.find(({ id }) => id === drag.keyPointId)?.positions[
        drag.performerId
      ];
    if (
      originalPosition &&
      currentPosition &&
      (originalPosition.x !== currentPosition.x ||
        originalPosition.y !== currentPosition.y)
    ) {
      dispatchProgramHistory({
        type: "commit-preview",
        previous: drag.previousProgram,
      });
    } else {
      dispatchProgramHistory({
        type: "preview",
        program: drag.previousProgram,
      });
    }
    performerDragRef.current = null;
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
        performerTransitions: { ...start.performerTransitions },
        groups,
      });
      setEditMode("arriving");
      setSelectedPerformerIds([]);
      setSelectedGroupId(null);
      setSelectedSourceKeyPointId(null);
    } else {
      const insertIndex = program.keyPoints.findIndex(
        (keyPoint) => keyPoint.timeMs > timeMs,
      );
      const insertionIndex =
        insertIndex < 0 ? program.keyPoints.length : insertIndex;
      const newKeyPointId = createKeyPointId(program);
      if (insertionIndex === updatedKeyPoints.length && insertionIndex > 1) {
        const previousIndex = insertionIndex - 1;
        const inheritedGroups = updatedKeyPoints[previousIndex - 1].groups;
        updatedKeyPoints[previousIndex] = {
          ...updatedKeyPoints[previousIndex],
          groups: inheritedGroups.map((group) => ({
            ...group,
            performerIds: [...group.performerIds],
            startPosition: { ...group.endPosition },
            endPosition: { ...group.endPosition },
            endScaleX: 1,
            endScaleY: 1,
          })),
          performerTransitions: {
            ...updatedKeyPoints[previousIndex - 1].performerTransitions,
          },
        };
      }
      if (insertionIndex === updatedKeyPoints.length && insertionIndex === 1) {
        updatedKeyPoints[0] = {
          ...updatedKeyPoints[0],
          performerTransitions: Object.fromEntries(
            program.performers.map(({ id }) => [id, "linear-cw"]),
          ),
        };
      }
      const precedingKeyPoint =
        insertionIndex < updatedKeyPoints.length
          ? updatedKeyPoints[insertionIndex - 1]
          : undefined;
      updatedKeyPoints.splice(insertionIndex, 0, {
        id: newKeyPointId,
        timeMs,
        positions,
        performerTransitions: precedingKeyPoint
          ? { ...precedingKeyPoint.performerTransitions }
          : {},
        groups: [],
      });
      setEditMode("arriving");
      setSelectedPerformerIds([]);
      setSelectedGroupId(null);
      setSelectedSourceKeyPointId(null);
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

  function requestNewProgram() {
    if (hasUnsavedChanges) {
      setPendingReplacement({ type: "new" });
      return;
    }
    openProgramDialog("new");
  }

  function confirmProgramReplacement() {
    if (!pendingReplacement) {
      return;
    }

    const replacement = pendingReplacement;
    setPendingReplacement(null);
    if (replacement.type === "new") {
      openProgramDialog("new");
    } else {
      void importProgram(replacement.file);
    }
  }

  function saveProgramDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draftName.trim();
    if (!name) {
      return;
    }

    if (programDialogMode === "new") {
      const newProgram = createProgram(
        name,
        draftRinkPreset,
        draftPerformerCount,
        draftMusicLengthSeconds,
      );
      dispatchProgramHistory({
        type: "commit",
        program: newProgram,
      });
      currentTimeRef.current = 0;
      setCurrentTimeMs(0);
      setIsPlaying(false);
      setFileError(null);
      resetViewsForProgramChange();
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
          keyPoints: program.keyPoints.map((keyPoint, index) => ({
            ...keyPoint,
            positions: {
              ...keyPoint.positions,
              [newPerformer.id]: { x: 0, y: 0, directionDegrees: 0 },
            },
            performerTransitions:
              index === program.keyPoints.length - 1
                ? keyPoint.performerTransitions
                : {
                    ...keyPoint.performerTransitions,
                    [newPerformer.id]: "linear-cw",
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
          performerTransitions: Object.fromEntries(
            Object.entries(keyPoint.performerTransitions).filter(
              ([id]) => id !== performerId,
            ),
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

  function downloadFile(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function getProgramFileName(extension: string) {
    return (
      program?.name
        .trim()
        .replace(/[^a-z0-9_-]+/gi, "-")
        .replace(/^-+|-+$/g, "") || "program"
    ) + extension;
  }

  function exportProgramJson() {
    if (!program) {
      return;
    }

    try {
      const file = new Blob([serializeProgram(program)], {
        type: "application/json",
      });
      downloadFile(file, getProgramFileName(".json"));
      setCleanProgramSnapshot(programSnapshot);
      setFileError(null);
    } catch (error) {
      setFileError(
        error instanceof Error
          ? `Could not export program: ${error.message}`
          : "Could not export program",
      );
    }
  }

  async function exportProgramZip() {
    if (!program) {
      return;
    }

    try {
      const exportedSnapshot = programSnapshot;
      const archive = await createProgramArchive(program, async (fileName) => {
        const source =
          importedAssetUrlsRef.current[fileName] ??
          `/${encodeURIComponent(fileName)}`;
        const response = await fetch(source);
        if (!response.ok) {
          throw new Error(
            `Could not load "${fileName}" for export (${response.status} ${response.statusText}).`,
          );
        }
        return response.blob();
      });
      downloadFile(archive, getProgramFileName(".zip"));
      setCleanProgramSnapshot(exportedSnapshot);
      setFileError(null);
    } catch (error) {
      setFileError(
        error instanceof Error
          ? `Could not export project bundle: ${error.message}`
          : "Could not export project bundle.",
      );
    }
  }

  function replaceImportedAssets(assets: Map<string, Blob>) {
    const nextUrls: Record<string, string> = {};
    for (const [fileName, asset] of assets) {
      nextUrls[fileName] = URL.createObjectURL(asset);
    }
    for (const url of Object.values(importedAssetUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    importedAssetUrlsRef.current = nextUrls;
    setImportedAssetUrls(nextUrls);
  }

  async function importProgram(file: File) {
    try {
      const isArchive = file.name.toLowerCase().endsWith(".zip");
      const importedArchive = isArchive ? await readProgramArchive(file) : null;
      const importedProgram = importedArchive
        ? importedArchive.program
        : deserializeProgram(await file.text());
      setCleanProgramSnapshot(JSON.stringify(importedProgram));
      replaceImportedAssets(importedArchive?.assets ?? new Map());
      dispatchProgramHistory({ type: "reset", program: importedProgram });
      resetViewsForProgramChange();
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

  useEffect(
    () => () => {
      for (const url of Object.values(importedAssetUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
    },
    [],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadSampleProgram() {
      try {
        const zipUrl = new URL(
          `${encodeURIComponent(pageProgramName)}.zip`,
          pageResourceBase,
        );
        const zipResponse = await fetch(zipUrl, {
          signal: controller.signal,
        });
        let loadedProgram: Program;
        let loadedAssets = new Map<string, Blob>();

        const zipIsMissing =
          zipResponse.status === 404 ||
          (zipResponse.ok &&
            zipResponse.headers
              .get("content-type")
              ?.toLowerCase()
              .includes("text/html"));

        if (zipIsMissing) {
          const jsonUrl = new URL(
            `${encodeURIComponent(pageProgramName)}.json`,
            pageResourceBase,
          );
          const jsonResponse = await fetch(jsonUrl, {
            signal: controller.signal,
          });
          if (!jsonResponse.ok) {
            throw new Error(
              `Could not load program JSON (${jsonResponse.status} ${jsonResponse.statusText})`,
            );
          }
          loadedProgram = deserializeProgram(await jsonResponse.text());
        } else {
          if (!zipResponse.ok) {
            throw new Error(
              `Could not load program ZIP (${zipResponse.status} ${zipResponse.statusText})`,
            );
          }
          const archive = await readProgramArchive(await zipResponse.blob());
          loadedProgram = archive.program;
          loadedAssets = archive.assets;
        }

        setCleanProgramSnapshot(JSON.stringify(loadedProgram));
        replaceImportedAssets(loadedAssets);
        dispatchProgramHistory({ type: "reset", program: loadedProgram });
        currentTimeRef.current = 0;
        setCurrentTimeMs(0);
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }
        setLoadError(
          error instanceof Error ? error.message : "Could not load initial program",
        );
      }
    }

    void loadSampleProgram();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (editableKeyPointIndex < 0) {
      return;
    }
    if (editMode === "arriving" && !canEditArriving && canEditDeparting) {
      setEditMode("departing");
    } else if (editMode === "departing" && !canEditDeparting) {
      setEditMode("arriving");
    }
  }, [canEditArriving, canEditDeparting, editableKeyPointIndex, editMode]);

  useEffect(() => {
    if (!isPlaying || !program) {
      return;
    }

    const startTimeMs = currentTimeRef.current;
    const startTimestamp = performance.now();
    let animationFrame = 0;

    const advance = (timestamp: number) => {
      let nextTimeMs = Math.min(
        startTimeMs + timestamp - startTimestamp,
        timelineLengthMs,
      );
      const audioSegment = program.musicSegments.find(
        (segment) =>
          segment.audioFile &&
          nextTimeMs >= segment.startMs &&
          nextTimeMs < segment.startMs + segment.lengthMs,
      );
      const audio = audioRef.current;
      const audioSource = audioSegment?.audioFile
        ? getMediaUrl(audioSegment.audioFile)
        : null;
      if (
        audio &&
        audioSegment &&
        audioSource &&
        audio.getAttribute("src") === audioSource &&
        !audio.paused
      ) {
        nextTimeMs = Math.min(
          audioSegment.startMs + audio.currentTime * 1000,
          audioSegment.startMs + audioSegment.lengthMs,
        );
      }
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
  }, [importedAssetUrls, isPlaying, program, timelineLengthMs]);

  useEffect(() => {
    if (!isPlaying) {
      audioRef.current?.pause();
    }
  }, [isPlaying]);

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
            onClick={requestNewProgram}
          >
            New
          </button>
          <input
            ref={importInputRef}
            className="visually-hidden"
            type="file"
            accept=".json,.zip,application/json,application/zip"
            aria-label="Import program file"
            data-testid="program-file-input"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) {
                if (hasUnsavedChanges) {
                  setPendingReplacement({ type: "import", file });
                } else {
                  void importProgram(file);
                }
              }
            }}
          />
          <span className="local-status">
            <span className="status-dot" />
            {hasUnsavedChanges ? "Unsaved changes" : "Local workspace"}
          </span>
          <button
            className="button button-muted"
            type="button"
            onClick={() => importInputRef.current?.click()}
          >
            Import
          </button>
          <button
            className="button button-muted"
            type="button"
            disabled={!program}
            title="Export program JSON only; media files are not included"
            onClick={exportProgramJson}
          >
            Export JSON
          </button>
          <button
            className="button button-muted"
            type="button"
            disabled={!program}
            title="Export program and referenced media files as a ZIP bundle"
            onClick={() => void exportProgramZip()}
          >
            Export ZIP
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
                className="section-collapse-button"
                type="button"
                aria-label={rosterExpanded ? "Collapse skater list" : "Expand skater list"}
                aria-expanded={rosterExpanded}
                onClick={() => setRosterExpanded((expanded) => !expanded)}
              >
                {rosterExpanded ? "⌃" : "⌄"}
              </button>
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
          ) : program && rosterExpanded ? (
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
            program ? null : (
              <div className="roster-empty">Loading sample performers…</div>
            )
          )}
          <section className="group-list-section" aria-label="Groups">
            <button
              className="group-list-heading"
              type="button"
              aria-label={groupsExpanded ? "Collapse groups" : "Expand groups"}
              aria-expanded={groupsExpanded}
              onClick={() => setGroupsExpanded((expanded) => !expanded)}
            >
              <span>
                <span className="eyebrow">FORMATION</span>
                <span className="group-list-title">Groups</span>
              </span>
              <span className="group-list-heading-actions">
                <span className="count-badge">{displayedGroups.length}</span>
                <span aria-hidden="true">{groupsExpanded ? "⌃" : "⌄"}</span>
              </span>
            </button>
            {groupsExpanded && (
              <div className="group-list-content">
                {displayedGroups.length ? (
                  <ul className="group-list" aria-label="Key point groups">
                    {displayedGroups.map((group) => {
                      const memberPerformers = group.performerIds.map((id) => {
                        const performer = program?.performers.find(
                          ({ id: performerId }) => performerId === id,
                        );
                        if (!performer) {
                          throw new Error(
                            `Group "${group.id}" references unknown performer "${id}"`,
                          );
                        }
                        return performer;
                      });
                      const groupLabel = memberPerformers
                        .map(({ abbreviation }) => abbreviation)
                        .join("+");
                      const groupColor = memberPerformers[0].color;
                      return (
                        <li key={group.id}>
                          <button
                            className={`group-list-item${
                              selectedDisplayedGroup?.id === group.id
                                ? playheadKeyPoint
                                  ? " group-list-item-selected"
                                  : " group-list-item-transition"
                                : ""
                            }`}
                            type="button"
                            aria-label={`Group ${groupLabel}`}
                            aria-pressed={selectedDisplayedGroup?.id === group.id}
                            disabled={!activeTransitionSourceKeyPoint}
                            onClick={() => {
                              setSelectedGroupId(group.id);
                              setSelectedPerformerIds(group.performerIds);
                              setSelectedSourceKeyPointId(
                                activeTransitionSourceKeyPoint?.id ?? null,
                              );
                            }}
                          >
                            <span
                              className="group-list-color"
                              style={{ backgroundColor: groupColor }}
                              aria-hidden="true"
                            />
                            <span className="group-list-name">{groupLabel}</span>
                            <span className="group-list-members">
                              {memberPerformers.map(({ name }) => name).join(", ")}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="group-list-empty">
                    {activeTransitionSourceKeyPoint
                      ? "No groups in the current transition."
                      : selectedKeyPoint && editMode === "arriving" &&
                          selectedKeyPointIndex === 0
                        ? "No arriving groups at the first key point."
                        : selectedKeyPoint &&
                            editMode === "departing" &&
                            selectedKeyPointIndex ===
                              (program?.keyPoints.length ?? 0) - 1
                          ? "No outgoing transition from the last key point."
                          : selectedKeyPoint
                            ? `No ${editMode} groups in this key point.`
                            : "Select a key point to view its groups."}
                  </p>
                )}
              </div>
            )}
          </section>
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
            <div className="stage-visualization-toggles">
              <label>
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(event) => setShowGrid(event.currentTarget.checked)}
                />
                Show grid
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={showGroupPositions}
                  onChange={(event) =>
                    setShowGroupPositions(event.currentTarget.checked)
                  }
                />
                Show group positions
              </label>
            </div>
            <RinkStage
              key={rinkViewResetKey}
              program={program}
              loadError={loadError}
              timeMs={currentTimeMs}
              karaokeSource={
                activeMusicSegment?.karaokeFile
                  ? getMediaUrl(activeMusicSegment.karaokeFile)
                  : null
              }
              karaokeTimeMs={
                activeMusicSegment
                  ? currentTimeMs - activeMusicSegment.startMs
                  : 0
              }
              groupDisplayTimeMs={
                editMode === "arriving" && editableKeyPoint
                  ? Math.min(currentTimeMs, editableKeyPoint.timeMs - 0.001)
                  : currentTimeMs
              }
              showGrid={showGrid}
              showGroupPositions={showGroupPositions}
              editableKeyPointId={editableKeyPoint?.id ?? null}
              isFirstKeyPoint={editableKeyPointIndex === 0}
              rotationGroups={rotationGroups}
              editMode={editMode}
              canDragPerformers={
                editMode === "arriving" || editableKeyPointIndex === 0
              }
              selectedPerformerIds={highlightedPerformerIds}
              highlightedPerformerIds={highlightedPerformerIds}
              isTransitionHighlight={isTransitionHighlight}
              controlKeyPressed={controlKeyPressed}
              onPerformerDragStart={startPerformerDrag}
              onPerformerClick={handlePerformerClick}
              onPerformerPositionChange={updatePerformerPosition}
              onPerformerDragEnd={finishPerformerDrag}
              onPerformerRotationStart={startPerformerRotation}
              onPerformerRotationChange={updatePerformerRotation}
              onPerformerRotationEnd={finishPerformerRotation}
            />
          </section>

          <section className="timeline panel" aria-label="Timeline">
            <div className="timeline-heading">
              <div>
                <span className="eyebrow">TIMELINE</span>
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
            <div
              className={`timeline-scroll-viewport${
                isTimelinePanning ? " timeline-panning" : ""
              }`}
              aria-label="Timeline track; scroll to zoom, right-drag to pan"
              ref={timelineViewportRef}
              onWheel={(event) => {
                event.preventDefault();
                if (event.deltaY === 0) return;
                setTimelineZoom((zoom) =>
                  event.deltaY < 0
                    ? Math.min(8, zoom * 2)
                    : Math.max(1, zoom / 2),
                );
              }}
              onPointerDownCapture={startTimelinePan}
              onPointerMoveCapture={moveTimelinePan}
              onPointerUpCapture={finishTimelinePan}
              onPointerCancelCapture={finishTimelinePan}
              onContextMenu={(event) => event.preventDefault()}
            >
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
                          className={`key-point-marker${
                            playheadKeyPoint?.id === keyPoint.id
                              ? " key-point-marker-selected"
                              : ""
                          }${
                            draggingKeyPointId === keyPoint.id
                              ? " key-point-marker-dragging"
                              : ""
                          }${
                            shiftKeyPressed &&
                            keyPoint.id !== program.keyPoints[0]?.id
                              ? " key-point-marker-shift-held"
                              : ""
                          }`}
                          type="button"
                          aria-pressed={playheadKeyPoint?.id === keyPoint.id}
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
                          onClick={() => selectKeyPoint(keyPoint.id)}
                        />
                      ))}
                    </div>
                    <div className="timeline-event-lane beat-marker-lane" aria-label="Beats">
                      {getMusicTempoIntervals(program).flatMap((segment, segmentIndex) => {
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
                    <div className="timeline-event-lane" aria-label="Tempo intervals">
                      {getMusicTempoIntervals(program).map((segment, index) => (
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
                    if (isPlaying) {
                      setIsPlaying(false);
                    } else {
                      startPreview();
                    }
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
                {playbackError && (
                  <span className="playback-error" role="alert">
                    {playbackError}
                  </span>
                )}
              </span>
              <span className="timeline-spacer" />
              <div
                className="zoom-controls timeline-zoom-controls"
                role="group"
                aria-label="Timeline zoom"
              >
                <button
                  type="button"
                  aria-label="Zoom out timeline"
                  disabled={timelineZoom <= 1}
                  onClick={() => setTimelineZoom((zoom) => Math.max(1, zoom / 2))}
                >
                  −
                </button>
                <output aria-live="polite" data-testid="timeline-zoom-level">
                  {timelineZoom}×
                </output>
                <button
                  type="button"
                  aria-label="Zoom in timeline"
                  disabled={timelineZoom >= 8}
                  onClick={() => setTimelineZoom((zoom) => Math.min(8, zoom * 2))}
                >
                  +
                </button>
                <button
                  type="button"
                  aria-label="Reset timeline zoom and position"
                  title="Reset zoom and position"
                  onClick={resetTimelineZoomAndPosition}
                >
                  Reset
                </button>
              </div>
              <span className="playback-time">
                {formatProgramTime(timelineLengthMs)}
              </span>
            </div>
          </section>
        </section>

        <aside className="inspector panel" aria-label="Editing">
          <div className="panel-heading">
            <span className="eyebrow">EDITING</span>
          </div>
          {editableKeyPoint && (
            <section className="inspector-keypoint" aria-label="Key point">
              <span className="eyebrow">KEY POINT</span>
              <p className="inspector-keypoint-time">
                {formatProgramTime(editableKeyPoint.timeMs, 2)}
              </p>
              <div
                className="edit-mode-switch"
                role="group"
                aria-label="Key point edit mode"
              >
                <button
                  type="button"
                  aria-pressed={editMode === "arriving"}
                  disabled={!canEditArriving}
                  onClick={() => setEditMode("arriving")}
                >
                  Arriving
                </button>
                <button
                  type="button"
                  aria-pressed={editMode === "departing"}
                  disabled={!canEditDeparting}
                  onClick={() => setEditMode("departing")}
                >
                  Departing
                </button>
              </div>
            </section>
          )}
          {selectedPerformerNames && (
            <section
              className="inspector-selection"
              aria-label="Selected group or skater"
              aria-live="polite"
            >
              <span className="eyebrow">
                {selectedGroupId ? "GROUP" : "SKATER"}
              </span>
              <p className="inspector-selected-name">
                {selectedPerformerNames}
              </p>
              {(selectedTransitionGroup ||
                selectedTransitionPerformerId) && (
                <div className="transition-type-control">
                  <span className="eyebrow">
                    {selectedTransitionGroup
                      ? "GROUP TRANSITION"
                      : "SKATER TRANSITION"}
                  </span>
                  <div
                    className="edit-mode-switch"
                    role="group"
                    aria-label={
                      selectedTransitionGroup
                        ? "Group transition type"
                        : "Skater transition type"
                    }
                  >
                    {TRANSITION_OPTIONS.map(
                      ({
                        type,
                        label,
                        direction,
                        accessibleLabel,
                        icon,
                      }) => {
                        const selectedTransitionType =
                          selectedTransitionGroup?.transitionType ??
                          (selectedTransitionPerformerId
                            ? (selectedTransitionSourceKeyPoint
                                ?.performerTransitions[
                                  selectedTransitionPerformerId
                                ] ?? "linear-cw")
                            : undefined);
                        return (
                          <button
                            key={type}
                            className="transition-type-option"
                            type="button"
                            aria-label={accessibleLabel}
                            aria-pressed={selectedTransitionType === type}
                            title={accessibleLabel}
                            onClick={() => {
                              if (selectedTransitionGroup) {
                                updateSelectedGroupTransitionType(type);
                              } else {
                                updateSelectedPerformerTransitionType(type);
                              }
                            }}
                          >
                            <span>{label}</span>
                            <span
                              className={`transition-direction-icon transition-direction-${direction}`}
                              aria-hidden="true"
                            >
                              {icon}
                            </span>
                          </button>
                        );
                      },
                    )}
                  </div>
                </div>
              )}
              {editableKeyPoint && (
                <p className="muted-copy">
                  {editMode === "arriving"
                    ? canEditArriving
                      ? "Drag the selected skater or group to move it. Select a skater or group to rotate."
                      : "There is no arriving transition at the first key point."
                    : hasDepartingTransition
                      ? "Shift-click skaters to add them to or remove them from the selected group."
                      : "The final key point has no outgoing transition to edit."}
                </p>
              )}
            </section>
          )}
          <div className="inspector-assistant-action">
            <button
              className="button button-primary"
              type="button"
              disabled={!program}
              onClick={() => setIsAiEditingDialogOpen(true)}
            >
              Ask AI to edit
            </button>
            <p className="muted-copy">AI proposals can be undone.</p>
          </div>
        </aside>
      </div>
      <audio
        ref={audioRef}
        preload="metadata"
        className="audio-playback"
        aria-hidden="true"
      />
      {pendingReplacement && (
        <div className="dialog-backdrop">
          <section
            className="program-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="unsaved-dialog-title"
            aria-describedby="unsaved-dialog-description"
          >
            <div className="program-dialog-heading">
              <span className="eyebrow">UNSAVED CHANGES</span>
              <h2 id="unsaved-dialog-title">Discard your changes?</h2>
            </div>
            <p id="unsaved-dialog-description" className="muted-copy">
              Your changes have not been exported. Continue and discard them?
            </p>
            <div className="program-dialog-actions">
              <button
                className="button button-muted"
                type="button"
                autoFocus
                onClick={() => setPendingReplacement(null)}
              >
                Keep editing
              </button>
              <button
                className="button button-danger"
                type="button"
                onClick={confirmProgramReplacement}
              >
                Discard and continue
              </button>
            </div>
          </section>
        </div>
      )}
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
      {isAiEditingDialogOpen && program && (
        <AiEditingDialog
          program={program}
          onApply={applyAiProgramEdit}
          onClose={() => setIsAiEditingDialogOpen(false)}
        />
      )}
    </main>
  );
}

export default App;
