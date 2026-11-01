import { useEffect, useRef, useState } from "react";
import type { Program } from "./models/program";
import { RINK_DEFINITIONS } from "./models/rink";
import {
  formatProgramTime,
  getFacingFovPath,
  getPerformerDisplayColorAtTime,
  getGroupVisualizationsAtTime,
  getProgramPositionsAtTime,
  getTimelineLengthMs,
} from "./models/programCalculations";
import { deserializeProgram } from "./models/programJson";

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

function App() {
  const [program, setProgram] = useState<Program | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showGroupPositions, setShowGroupPositions] = useState(false);
  const currentTimeRef = useRef(0);
  const timelineLengthMs = program ? getTimelineLengthMs(program) : 0;

  function updateCurrentTime(timeMs: number) {
    const clampedTime = Math.min(Math.max(0, timeMs), timelineLengthMs);
    currentTimeRef.current = clampedTime;
    setCurrentTimeMs(clampedTime);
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
        setProgram(loadedProgram);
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
          <span className="local-status">
            <span className="status-dot" />
            Local workspace
          </span>
          <button className="button button-muted" type="button" disabled>
            Export
          </button>
        </div>
      </header>

      <div className="workspace">
        <aside className="roster panel" aria-label="Skater roster">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">YOUR TEAM</span>
              <h1>Skaters</h1>
            </div>
            <span className="count-badge">
              {program ? `${program.performers.length} / 20` : "— / 20"}
            </span>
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
                  <span className="performer-abbreviation">
                    {performer.abbreviation}
                  </span>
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
          <div className="editor-toolbar">
            <div className="tool-group">
              <span className="eyebrow">RINK</span>
              <button className="select-button" type="button" disabled>
                {program
                  ? RINK_DEFINITIONS[program.rinkPreset].label
                  : "Loading preset"}
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
            <div className="tool-group">
              <span className="eyebrow">TIME</span>
              <span className="time-display" data-testid="current-time">
                {formatProgramTime(currentTimeMs)}
              </span>
            </div>
            <div className="tool-spacer" />
            <button className="icon-button" type="button" disabled aria-label="Undo">
              ↶
            </button>
            <button className="icon-button" type="button" disabled aria-label="Redo">
              ↷
            </button>
          </div>

          <section className="stage panel" aria-label="Rink stage">
            <div className="stage-label">
              <span className="stage-indicator" />
              FORMATION VIEW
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
              <button className="button button-muted" type="button" disabled>
                + Key point
              </button>
            </div>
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
                type="range"
                min={0}
                max={Math.max(timelineLengthMs, 1)}
                step={10}
                value={currentTimeMs}
                disabled={!program || timelineLengthMs === 0}
                onChange={(event) => {
                  setIsPlaying(false);
                  updateCurrentTime(Number(event.currentTarget.value));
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
                      onClick={() => {
                        setIsPlaying(false);
                        updateCurrentTime(keyPoint.timeMs);
                      }}
                    />
                  ))}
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
                      title={`${segment.bpm} BPM`}
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="timeline-footer">
              <button
                className="button button-muted playback-button"
                type="button"
                aria-label={isPlaying ? "Pause preview" : "Play preview"}
                disabled={!program || timelineLengthMs === 0}
                onClick={() => {
                  if (currentTimeMs >= timelineLengthMs) {
                    updateCurrentTime(0);
                  }
                  setIsPlaying((playing) => !playing);
                }}
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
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
    </main>
  );
}

export default App;
