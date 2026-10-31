import { useEffect, useState } from "react";
import type { Program, RinkPreset } from "./models/program";
import { deserializeProgram } from "./models/programJson";

const RINK_DIMENSIONS_METERS: Record<
  RinkPreset,
  { width: number; height: number }
> = {
  nhl: { width: 200 * 0.3048, height: 85 * 0.3048 },
  iihf: { width: 60, height: 30 },
};

const RINK_PRESET_LABELS: Record<RinkPreset, string> = {
  nhl: "NHL · 200 × 85 ft",
  iihf: "IIHF · 60 × 30 m",
};

function RinkStage({
  program,
  loadError,
}: {
  program: Program | null;
  loadError: string | null;
}) {
  const firstKeyPoint = program?.keyPoints[0];
  const dimensions = program
    ? RINK_DIMENSIONS_METERS[program.rinkPreset]
    : undefined;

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
          <rect x="22" y="22" width="716" height="316" rx="88" />
        </clipPath>
      </defs>
      <rect
        x="22"
        y="22"
        width="716"
        height="316"
        rx="88"
        className="rink-surface"
      />
      <g clipPath="url(#rink-bounds)" className="rink-markings">
        <path d="M253 22v316M507 22v316" className="rink-blue-line" />
        <path d="M380 22v316" className="rink-red-line" />
        <circle cx="380" cy="180" r="44" />
        <circle cx="380" cy="180" r="3" className="faceoff-dot" />
        <circle cx="125" cy="105" r="25" />
        <circle cx="125" cy="255" r="25" />
        <circle cx="635" cy="105" r="25" />
        <circle cx="635" cy="255" r="25" />
        <path d="M63 180h30m604 0h-30" />
      </g>
      <rect
        x="22"
        y="22"
        width="716"
        height="316"
        rx="88"
        className="rink-outline"
      />
      {program && firstKeyPoint && dimensions ? (
        <g aria-label="Performers at the first key point">
          {program.performers.map((performer) => {
            const position = firstKeyPoint.positions[performer.id];
            const x = 380 + (position.x / dimensions.width) * 716;
            const y = 180 - (position.y / dimensions.height) * 316;

            return (
              <g
                key={performer.id}
                data-testid={`performer-marker-${performer.id}`}
                transform={`translate(${x} ${y})`}
              >
                <circle r="13" fill={performer.color} stroke="#fff" strokeWidth="2" />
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
        <>
          <text x="380" y="169" textAnchor="middle" className="rink-empty-title">
            {loadError ? "Sample program unavailable" : "Loading sample program"}
          </text>
          <text x="380" y="193" textAnchor="middle" className="rink-empty-copy">
            {loadError ? "See the load error in the roster panel" : "Reading local choreography data"}
          </text>
        </>
      )}
    </svg>
  );
}

function App() {
  const [program, setProgram] = useState<Program | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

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
                  ? RINK_PRESET_LABELS[program.rinkPreset]
                  : "Loading preset"}
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
            <div className="tool-group">
              <span className="eyebrow">TIME</span>
              <span className="time-display">00:00.0</span>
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
            <RinkStage program={program} loadError={loadError} />
            <div className="stage-legend">
              <span>
                <span className="legend-line legend-blue" />
                Blue lines
              </span>
              <span>
                <span className="legend-line legend-red" />
                Center line
              </span>
              <span className="coordinate-note">Normalized rink space</span>
            </div>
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
            <div className="timeline-track" aria-label="No key points">
              <span className="playhead" />
              <span className="timeline-start">00:00</span>
              <span className="timeline-end">04:59</span>
              <span className="timeline-empty">
                Key points will appear here
              </span>
            </div>
            <div className="timeline-footer">
              <span className="music-placeholder">
                <span aria-hidden="true">♫</span> Music placeholder
              </span>
              <button className="text-button" type="button" disabled>
                Set BPM
              </button>
              <span className="timeline-spacer" />
              <span className="muted-copy">Grid snap</span>
              <span className="toggle" aria-hidden="true" />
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
