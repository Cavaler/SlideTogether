# SlideTogether — Synchronized Skating Choreography Planner

**Status**: Approved
**Created**: 2026-10-31
**Mode**: Manual

## 1. Project Overview

SlideTogether is a browser-based editor for creating, previewing, and exchanging synchronized-skating choreography. The initial release is private and local-first: choreography is edited in the browser and imported/exported as a data file. No account, server, cloud storage, or collaboration service is in scope.

The rink visualization supports up to 20 skaters. Each skater has a stable name and color and may have time-varying visual attributes such as a gliding-foot icon. Choreographers place timed key points, adjust skater positions and facing, optionally manipulate groups, and preview interpolated movement. Music segments can reference local audio files for playback and carry a BPM for beat snapping; audio is not embedded in or uploaded with the program.

## 2. Goals, Scope & Non-Goals

**MVP goals**
- Create and edit a choreography locally in a modern browser.
- Show a correctly proportioned hockey rink and its markings.
- Create/select timed key points; position, face, and optionally group skaters at those points.
- Preview movement between key points, with optional grid and beat snapping.
- Import and export choreography data and local audio references only; audio files are not included.
- Support up to 20 skaters and programs shorter than five minutes.
- Play locally referenced music during choreography preview, with selectable BPM for beat alignment.

**Explicitly out of scope for MVP**
- Google login, cloud persistence/sync, sharing accounts, or real-time collaboration.
- Audio upload, storage, waveform display, and automatic BPM detection.
- Video export, including video with music.
- Automated move recognition or automatic choreography generation.

Editing audio references and multiple music intervals, BPM detection, video export with music, and optional manually authored/timed karaoke-style move captions are roadmap capabilities, not MVP commitments. Video codec, supported browser/platform matrix, and the precise default rink standard remain unresolved.

## 3. Users & Primary Workflows

**Create a program**: Start a blank program, choose a rink preset, and add 1–20 skaters with a static name, abbreviation, and color. Set the initial music segment length in seconds (default 180 seconds, limited to five minutes); it starts at 120 BPM with a four-beat bar size. New skaters are suggested the first unused color from a 20-color palette. The abbreviation is shown inside the skater marker and defaults to the first letters of up to three words in the name when left blank during addition. New-program skaters are placed in a centered line on the opening key point. Skaters can be added, edited, and removed from the roster; removal also deletes their positions from every key point and removes them from group memberships. Undo and redo retain up to 100 program snapshots, including program creation, import, and roster edits.

**Choreograph movement**: Add or select a time/key point on the timeline, select one or more skaters, and drag them on the rink. Set facing direction and time-varying icon/foot state. Add further key points and scrub or play the preview to inspect interpolated movement.

**Insert and edit key points**: The add-key-point control is disabled within 100 ms of an existing point. Between points, inserting captures every performer and group at the current interpolated state and splits group motion without changing the existing path. After the final key point, insertion captures the held final formation. Key-point markers can be dragged to change their time; holding Ctrl snaps the drag to a beat, and moves keep at least 101 ms between points. A selected point can be deleted when the playhead is within 100 ms; the initial point cannot be deleted. Deleting an interior point joins the adjacent interval with ungrouped performer interpolation.

**Edit formations and groups**: Optionally group skaters for coordinated transforms. A key point stores the groups for the transition from itself to the next key point. Group membership or formation can change at each key point.

**Use timing aids**: Zoom the timeline from 1× to 8× and scroll horizontally. Every music beat has a small timeline marker; the first beat of each bar is emphasized. A music-file segment may contain consecutive tempo intervals defined by their start times; the first interval starts with the file segment, and each interval ends when the next begins or the file segment ends. Each interval stores BPM and bar size (beats per bar), defaulting to four beats for legacy files, and beat numbering restarts at each tempo interval. A segment may reference a supported local audio filename in the app's public assets. Preview playback follows the current timeline position and pauses or resumes with the transport. With beat snapping enabled, key-point times snap to the nearest beat or configured beat subdivision.

**Save and exchange**: Work locally, export a versioned choreography file, and later import it. The import flow validates the whole file and reports actionable errors before replacing the current program.

## 4. Functional Requirements & Semantics

**Rink and coordinates**: Define each rink preset in a dedicated model containing dimensions, corner radius, blue-line and red-side-line x positions measured from center, and the centers/radii of the center and face-off circles. Render only those modeled elements, keeping circles circular by using a uniform scale. IIHF is 60 × 30 m with an 8.5 m corner radius. NHL is 200 × 85 ft with a 28 ft corner radius. Positions use rink-centered meters, independent of screen size. The exact boundary policy for skater positions remains to be decided.

**Key points and interpolation**: Each key point is a complete position snapshot for all performers, with integer milliseconds as the stored time unit (the UI displays seconds). Key-point times are unique and ordered; initialize a program with a key point at time zero. Ungrouped performers interpolate linearly between their key-point positions and interpolate facing along the shortest angular path, with a deterministic tie rule for exactly opposite directions. Each key point also stores groups that define movement to the next key point; the last key point has no outgoing group motion. Each group stores its transition type (`linear` or `arc`), optional rotation direction for resolving exactly 180° turns, start and end center/direction, plus separate positive end x/y scales. Missing transition type in older JSON means `linear`. Start scale is one on both axes. Linear transitions interpolate the center and direction; arc transitions derive the rotation pivot at runtime from the start/end centers and signed shortest direction change, then move the center along that circular arc. An explicit increasing/decreasing direction resolves the otherwise ambiguous half-turn. For either type, apply x/y scale along the group's oriented local axes, then rotate and translate each member's starting displacement relative to the stored start center. Group direction uses the same convention as performer direction (0° up, increasing clockwise), and its rotation is applied consistently to both the local axes and visualization indicator. Group rotation contributes to each member's facing interpolation; any additional authored heading change is smoothly interpolated so every member reaches the next key point's facing. Apply a per-member endpoint correction over the transition so each transformed path reaches that performer's keyed position at the destination, allowing group formations to change shape instead of forcing rigid offsets. Group membership can change at a key point without teleporting performers, since the current key point's positions remain the starting positions for the next transition. Editing group motion updates the derived endpoint positions.

**Program calculations**: Keep derived choreography calculations in a pure model module, not in UI components. `getTimelineLengthMs(program)` returns the maximum of the last key-point time and the end time of every music segment. `getProgramPositionsAtTime(program, timeMs)` returns interpolated performer positions/facing, applying the starting key point's outgoing group transforms and holding the final key point after choreography ends. `formatProgramTime(timeMs)` provides consistent labels. The rink view shows each performer's facing as a 90° field-of-view sector.

**Group rendering**: During a transition, paint every group member using the color of the group's first performer in its ordered `performerIds`. Outside a grouped transition, use that performer's own color.

**Groups and transitions**: Group motion is stored on the starting key point for its transition to the next point. Each performer can belong to at most one group on a key point. Member offsets are derived from the members' current positions around the group's arithmetic-mean center and are not serialized. The group's start rotation/scale are implicitly zero/one; its end center, rotation, and positive x/y scales are stored. The next key point may define a different grouping or formation. Validate that all group members exist, no performer is in multiple groups, the final key point has no outgoing groups, scales are positive, and group-derived endpoint positions/facing match the next key point's snapshot.

**Beat timing**: Store music timing as program-level segments, separate from key points. Each file segment has a start time and length in integer milliseconds, an optional supported local audio filename, and one or more consecutive tempo intervals. Each interval has an absolute program start time; the first starts with its parent file segment, starts are strictly increasing, and an interval ends at the next interval's start or the parent file segment's end. Each tempo interval stores BPM and bar size; beat interval is `60 / BPM` seconds and beat numbering restarts at the interval's start. Snapping chooses the nearest beat/subdivision relative to the active interval's start. Legacy flat BPM fields migrate to one tempo interval. Define and test tie-breaking consistently. Timing remains in program time even when snapping is off.

**Duration and scale**: Keep MVP program duration below five minutes. Timeline zoom/scroll and time labels must remain usable across short and near-five-minute programs.

## 5. Data Model, File Format & Validation

**Conceptual entities**
- `Program`: stable ID, format version, name, duration, rink preset/coordinate convention, performers, key points, and music segments.
- `Performer`: stable ID, static name, abbreviation (up to three characters), and color. The abbreviation is rendered on the skater marker; legacy JSON pictogram fields are ignored.
- `KeyPoint`: stable ID, integer time in milliseconds, and a complete position snapshot for every performer.
- `PerformerPosition`: rink-centered x/y coordinates in meters (positive x right, positive y toward the top of the rink) and facing in degrees (0° points toward the top, increasing clockwise).
- `PerformerGroup`: stable ID, member references, start and end center/direction, and ending x/y scales; stored on the key point that starts the transition. Start scale is implicitly one; scale axes are relative to the group's direction.
- Member offsets are derived from the group's start center/direction and performer positions at the starting key point; they are not serialized.
- `MusicSegment`: start time and length in integer milliseconds, one or more consecutive `MusicTempoSegment` intervals, and an optional supported local audio filename. Audio assets are not embedded in exported programs.
- `MusicTempoSegment`: absolute start time in integer milliseconds, BPM, and bar size (beats per bar).

**Recommended file format**: The early prototype currently serializes the `Program` model directly as readable UTF-8 JSON. Validate parsed data at runtime before using it, and reject unknown or malformed fields rather than casting parsed JSON to a TypeScript type. Before relying on user files long-term, add a top-level format identifier/version and deterministic migration support. Export only choreography and placeholder metadata—never audio. Import/export must work offline and require no service.

**Import safety and compatibility**: Parse as untrusted input. Enforce reasonable file-size and nesting limits; reject malformed JSON, unknown incompatible major versions, non-finite/out-of-range coordinates or times, duplicate IDs, more than 20 skaters, duration outside MVP limits, invalid BPM, dangling references, invalid group transitions, and unsupported fields that could affect interpretation. Do not execute imported content or fetch embedded URLs. Validate into a temporary model and only commit after all checks pass. Preserve a clear error list and leave the current choreography unchanged on failure. Version migrations must be deterministic and tested; retain unknown optional metadata only when safe and specified by the schema.

**Local persistence**: Use browser IndexedDB for local drafts/recovery, with export as the portable backup and interchange mechanism. No external datastore is required. Make local-only storage behavior clear, and provide a way to delete local program data. If browser persistence is unavailable or quota is exceeded, continue editing in memory and explain that the user should export.

## 6. Design System & UI

**Primary browser**: Current desktop Google Chrome is the primary target. Support for other browsers and mobile layouts is not committed for the first release.

**Recommended editor layout**: A desktop-first editor with a dominant rink stage, timeline/key-point strip, skater roster, and contextual properties panel. Use React-rendered SVG for the interactive rink and skaters: it keeps markings crisp, supports vector hit targets and transforms, and is suitable for the 20-skater limit. Use HTML controls for the surrounding application chrome and accessible forms; Fluent UI v9 is a candidate, not a requirement. Canvas can be used separately for waveform display and video rendering.

**Interaction details**: Provide visible selected/focused states, keyboard-accessible skater and timeline selection, pointer-based drag with pointer capture, and undo/redo for destructive or multi-skater edits. The skater roster and key-point group list are independently collapsible. Selecting a key point exposes Arriving and Departing modes in Properties. Arriving is unavailable on the first key point; Departing remains selectable on the final point, which has no outgoing transition to edit. The group list follows the selected mode: incoming groups come from the preceding key point, outgoing groups from the selected point. Identify each group by the ordered member abbreviations joined with `+`, and use its first member's color as the group indicator. Arriving edits the groups and ungrouped skaters moving into that point; dragging any member moves its entire incoming group, while dragging the rotation knob rotates the selected group or skater. Departing displays the selected point's outgoing groups; select a group and Shift-click skaters to add or remove membership, or Shift-click an ungrouped skater to create a group. The rink has a one-meter grid with every fourth line emphasized. Performers are draggable within 100 ms of a selected key point; with the grid shown, positions snap to whole meters unless Ctrl is held, and with the grid hidden, Ctrl enables snapping. Group moves preserve member offsets while snapping the translation. Rotation snaps to 22.5° under the same grid/Control rule. Rink zoom uses discrete 1×, 1.2×, 1.5×, 2×, 3×, and 4× levels; keep the rink viewport at a fixed stage height with its own scrollbars. Both rink and timeline support right-button drag panning and reset zoom/position controls without changing choreography coordinates. The desktop workspace fits within the viewport height at typical display sizes; roster entries scroll within their panel rather than forcing the full page taller. Avoid relying on color alone to identify skaters; include names/labels and distinguishable selection cues. Timeline edits should show whether a change affects one skater or a group's current members.

**Accessibility and feedback**: Target keyboard operation for core editing actions, useful focus order, semantic labels, sufficient contrast, and non-color state cues. Provide validation/status feedback for import, export, local save, and unsupported browser storage. Validate the SVG interaction model with keyboard-only and screen-reader testing; determine the appropriate accessibility pattern for dense spatial editing during design validation.

## 7. Technical Architecture

**Recommended stack**: React and TypeScript with Vite for a static client application; React-rendered SVG for rink geometry and interactive skaters; ordinary HTML controls (with Fluent UI v9 as an optional component library); IndexedDB behind a small typed persistence adapter for local drafts. Use a single deterministic domain model and pure functions for validation, interpolation, beat quantization, group operations, and serialization. Keep view state (selection, zoom, active tool) separate from saved choreography state.

**Architecture**: Static browser bundle, no application server and no API in MVP or in the planned audio/video path unless a later feasibility test proves client-side export inadequate. The UI dispatches edit commands into a centralized state layer, validates mutations, persists local drafts asynchronously, and renders the resulting model. File import/export is handled locally through browser file APIs. Keep persistence and file-format adapters behind interfaces so a future cloud sync service can be added without making the MVP dependent on it.

**Client-side media direction**: In the audio phase, use browser audio APIs (for example, Web Audio) for local decoding/playback and analysis; generate a downsampled waveform representation for display and keep audio files separate from choreography files. Run longer analysis off the UI thread where practical. In the export phase, reuse the deterministic choreography renderer to render frames to Canvas and investigate browser-native recording/encoding and audio muxing in Chrome. Treat these APIs as a feasibility direction rather than a guaranteed format promise until a prototype validates synchronization, memory use, export duration, and codec support.

**Why local-first/serverless**: This matches the explicitly private initial use, avoids accounts and operating costs, supports offline choreography and local media processing, and keeps imported/exported files under the user's control. The domain model and versioned file contract create a future path to cloud backup/collaboration without requiring cloud infrastructure now. No Azure resource or backend is needed for the MVP.

## 8. MVP Acceptance Criteria

- A user can create a program with a selected rink preset and up to 20 uniquely identified skaters with static names/colors.
- The rink displays the selected standard dimensions proportionally and includes the chosen preset's documented markings.
- A user can create/select timed key points, set skater positions and facing, and see deterministic interpolated motion when scrubbing between them.
- Timeline range is zero through `max(last key-point time, latest music-segment end)`; key-point markers can be selected to scrub directly, and playback animates the interpolated rink positions/facing.
- Each performer has a visible 90° facing indicator that tracks their interpolated direction.
- Categorical skater icon/foot changes occur at authored times without visually interpolating invalid intermediate values.
- A user can toggle grid snapping, create a group, transform its current members, and change membership at a transition without prior-path changes or unintended teleportation.
- A user can preview locally referenced audio and snap key points using the BPM of each consecutive tempo interval; no audio is embedded or uploaded.
- Programs under five minutes can be edited and previewed; key points remain manageable at both short and near-limit durations.
- Export then re-import round-trips the supported choreography model and placeholder metadata.
- Invalid, oversized, incompatible, or maliciously malformed files are rejected safely, with actionable errors and no partial replacement of the current program.
- Local drafts recover after reload when browser storage is available; deletion and storage failure behavior are communicated.
- The application has no login, cloud calls, audio upload, collaboration, or video-export capability in MVP.

## 9. Phased Roadmap

**Phase 1 — MVP editor**: Build the local-first editor, rink presets, skater roster, key points, position/facing/icon state, interpolation, groups and membership transitions, optional grid snapping, music timing segments with BPM, beat snapping, IndexedDB drafts, and versioned choreography import/export. Validate the core editing loop before expanding media features.

**Phase 2 — Audio and tempo workflows**: Add separately chosen/uploaded audio and playback controls; support multiple BPM intervals and user-adjustable tempo segments; add automatic BPM detection as a suggestion users can review/edit. Keep beat-snap behavior defined against the active tempo segment. Decide local audio storage, file size limits, and privacy behavior before implementation.

**Phase 3 — Performance presentation/export**: Add optional manually authored and timed move captions (karaoke-style). Design video rendering/export with music only after validating output needs and browser/device constraints. Export container/codec (for example, MP4/H.264 versus WebM/VP9), audio muxing approach, resolution, and whether rendering is browser-local or server-assisted are unresolved and must be decided through a technical spike.

**Phase 4 — Optional connected features**: Evaluate cloud backup, Google login, sharing, and real-time collaboration as separate opt-in capabilities. Define ownership, privacy, conflict resolution, and service costs before altering the local-first data contract.

## 10. Risks, Open Decisions & Mitigations

- **Browser/platform support**: Current desktop Chrome is the primary target. Confirm minimum supported Chrome version and whether other desktop browsers are required. Validate SVG pointer handling, IndexedDB quotas, local file APIs, audio analysis, and keyboard support in the intended matrix before committing compatibility claims.
- **Rink-standard ambiguity**: Hockey rink dimensions differ by governing body. Provide explicitly labeled presets and obtain approval for default and markings; do not imply one universal standard.
- **Complexity of spatial editing**: Dense formations can make selection and dragging difficult. Prototype hit targets, overlap selection, zoom, selection cycling, and keyboard alternatives with choreographers.
- **Motion semantics**: Linear/shortest-angle interpolation is predictable but may not match artistic movement. Confirm with representative routines; defer configurable easing or path curves until there is evidence.
- **Group ambiguity**: Group membership and transforms can surprise users. Make each key point's outgoing group motion and affected performers explicit, preview group transforms and boundary positions, support undo, and validate that each performer belongs to at most one group.
- **Large or hostile imports**: Treat all files as untrusted; bound resource use, validate completely before state replacement, avoid remote fetching/execution, and fuzz the parser/validator.
- **Local data loss or quota limits**: Make persistence status visible, save defensively, test reload recovery, allow export at any time, and explain that browser storage is not a substitute for backups.
- **Client-side audio/video constraints**: Browser codec support, long renders, memory limits, audio synchronization, and local-file behavior can vary. Prototype audio decoding/analysis and a representative under-five-minute video export in Chrome before promising formats or quality; keep browser/server-assisted rendering as a fallback decision only if client-side constraints require it.
- **Schema evolution**: Version the format from the first release, document migrations, and maintain fixture-based backward-compatibility tests.

## 11. Validation & Test Strategy

- Test pure program calculations including timeline length, linear interpolation, shortest-angle interpolation/tie cases, grouped translation/rotation/x-y scale, end positions, and formatted time; test normalized rink coordinate transforms and format validation/migrations.
- Test file import/export round trips with representative programs, all rink presets, maximum skater count, near-five-minute duration, and optional placeholder fields.
- Add negative/security-oriented fixtures for malformed JSON, oversized/deep structures, duplicate IDs, invalid numbers, unsupported versions, dangling group/skater references, and invalid timing/BPM. Verify rejected imports never mutate the open program.
- Component/integration-test key-point creation, drag and facing edits, group transforms and membership changes, snapping toggles, undo/redo, save/reload, and import/export flows.
- Use Playwright for browser end-to-end tests, targeting current desktop Chrome in CI. Cover sample loading, facing indicators, timeline bounds, scrubbing/playback and visible interpolated movement, plus the core create → add skaters → create key points → drag/edit facing and icons → change group membership → export → import workflow as those editing features are implemented. Keep tests focused on observable user behavior and verify choreography data survives export/import; add audio/video browser tests in their roadmap phases when those features exist.
- Conduct usability sessions with choreographers using crowded formations and transitions; validate hit testing, timeline discoverability, group semantics, and rink readability.
- Before audio/video roadmap work, run dedicated prototypes for tempo-segment timing, audio synchronization, rendering duration/memory, and candidate codecs on target browsers.
