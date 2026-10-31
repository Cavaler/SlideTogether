# SlideTogether — Synchronized Skating Choreography Planner

**Status**: Approved
**Created**: 2026-10-31
**Mode**: Manual

## 1. Project Overview

SlideTogether is a browser-based editor for creating, previewing, and exchanging synchronized-skating choreography. The initial release is private and local-first: choreography is edited in the browser and imported/exported as a data file. No account, server, cloud storage, or collaboration service is in scope.

The rink visualization supports up to 20 skaters. Each skater has a stable name and color and may have time-varying visual attributes such as a gliding-foot icon. Choreographers place timed key points, adjust skater positions and facing, optionally manipulate groups, and preview interpolated movement. A music placeholder can carry a user-selected BPM for beat snapping; it contains no audio.

## 2. Goals, Scope & Non-Goals

**MVP goals**
- Create and edit a choreography locally in a modern browser.
- Show a correctly proportioned hockey rink and its markings.
- Create/select timed key points; position, face, and optionally group skaters at those points.
- Preview movement between key points, with optional grid and beat snapping.
- Import and export choreography data only.
- Support up to 20 skaters and programs shorter than five minutes.
- Keep music as a non-audio placeholder, with selectable BPM for beat alignment.

**Explicitly out of scope for MVP**
- Google login, cloud persistence/sync, sharing accounts, or real-time collaboration.
- Audio upload, storage, playback, waveform display, and automatic BPM detection.
- Video export, including video with music.
- Automated move recognition or automatic choreography generation.

Audio playback with multiple tempo intervals, user-adjustable tempo segments, BPM detection, video export with music, and optional manually authored/timed karaoke-style move captions are roadmap capabilities, not MVP commitments. Video codec, supported browser/platform matrix, and the precise default rink standard remain unresolved.

## 3. Users & Primary Workflows

**Create a program**: Start a blank program, choose a rink preset, set duration, and add up to 20 skaters with a static name and color. The editor opens with an empty timeline and an optional music placeholder.

**Choreograph movement**: Add or select a time/key point on the timeline, select one or more skaters, and drag them on the rink. Set facing direction and time-varying icon/foot state. Add further key points and scrub or play the preview to inspect interpolated movement.

**Edit formations and groups**: Optionally group skaters for selection and coordinated transforms. Change group membership at a transition/key point. Individual positions remain editable regardless of group membership.

**Use timing aids**: Enable/disable grid snapping and choose a BPM for the music placeholder. With beat snapping enabled, key-point times snap to the nearest beat or configured beat subdivision. The placeholder communicates that music will be selected separately in a future version.

**Save and exchange**: Work locally, export a versioned choreography file, and later import it. The import flow validates the whole file and reports actionable errors before replacing the current program.

## 4. Functional Requirements & Semantics

**Rink and coordinates**: Model the rink in normalized rink coordinates, independent of screen size, and render all markings proportionally. Provide standard hockey-rink presets rather than hard-coding one jurisdiction's dimensions. Candidate presets are NHL (200 × 85 ft) and IIHF (60 × 30 m); the default preset and any additional markings/presets require product confirmation. Skater positions must remain within the playable rink bounds, with an explicit, consistent boundary policy.

**Key points and interpolation**: A key point has a program time and a snapshot of the relevant skater state. Positions interpolate continuously between adjacent defined states. Use linear interpolation for MVP position movement; interpolate facing by the shortest angular path. Attribute changes that are categorical (name, color, icon/foot state) do not blend: hold the preceding value until its next authored change. The UI should make key-point times and transitions visible and allow deterministic scrubbing. Easing curves can be considered later if choreographers need finer motion shaping.

**Groups and transitions**: Groups are editing aids, not physical objects and not a replacement for per-skater tracks. A group transform applies the same requested transform to each current member and authors/updates that member's individual state at the active time. Group membership is time-aware and changes at an explicit key point/transition. Joining or leaving a group must not teleport a skater or rewrite their prior path; newly added members retain their own existing trajectory and only receive subsequent group operations. Validate membership references and prevent ambiguous duplicate membership if the chosen UX treats groups as disjoint. Whether groups may overlap is an unresolved interaction decision to settle in prototype validation.

**Beat timing**: Store a placeholder BPM as explicit user-authored metadata, not a detected fact. Beat interval is `60 / BPM` seconds; snapping chooses the nearest beat/subdivision relative to the placeholder's defined program-time origin. Define and test tie-breaking consistently. Timing remains in program time even when snapping is off. MVP uses one placeholder/constant BPM per program; multiple tempo intervals and automatic detection are later phases.

**Duration and scale**: Keep MVP program duration below five minutes. Timeline zoom/scroll and time labels must remain usable across short and near-five-minute programs.

## 5. Data Model, File Format & Validation

**Conceptual entities**
- `Program`: stable ID, format version, title, duration, rink preset/coordinate convention, skaters, key points, groups/membership transitions, and optional music-placeholder metadata.
- `Skater`: stable ID, static name and color, plus time-varying visual attributes represented in authored state changes.
- `KeyPoint`: stable ID, integer time in milliseconds, and authored per-skater positions, facing, and categorical visual state; include group-membership changes where applicable.
- `Group`: stable ID/name and time-scoped member references; not a shared position track.
- `MusicPlaceholder`: optional BPM and beat origin/subdivision metadata only. It has no audio bytes, remote URL, or credential.

**Recommended file format**: UTF-8 JSON with a documented schema version and a dedicated extension such as `.slidetogether.json`. Include a top-level format identifier and version; keep the format human-inspectable and migration-friendly. Export only choreography and placeholder metadata—never audio. The project should remain editable offline and must not require a service to import/export.

**Import safety and compatibility**: Parse as untrusted input. Enforce reasonable file-size and nesting limits; reject malformed JSON, unknown incompatible major versions, non-finite/out-of-range coordinates or times, duplicate IDs, more than 20 skaters, duration outside MVP limits, invalid BPM, dangling references, invalid group transitions, and unsupported fields that could affect interpretation. Do not execute imported content or fetch embedded URLs. Validate into a temporary model and only commit after all checks pass. Preserve a clear error list and leave the current choreography unchanged on failure. Version migrations must be deterministic and tested; retain unknown optional metadata only when safe and specified by the schema.

**Local persistence**: Use browser IndexedDB for local drafts/recovery, with export as the portable backup and interchange mechanism. No external datastore is required. Make local-only storage behavior clear, and provide a way to delete local program data. If browser persistence is unavailable or quota is exceeded, continue editing in memory and explain that the user should export.

## 6. Design System & UI

**Primary browser**: Current desktop Google Chrome is the primary target. Support for other browsers and mobile layouts is not committed for the first release.

**Recommended editor layout**: A desktop-first editor with a dominant rink stage, timeline/key-point strip, skater roster, and contextual properties panel. Use React-rendered SVG for the interactive rink and skaters: it keeps markings crisp, supports vector hit targets and transforms, and is suitable for the 20-skater limit. Use HTML controls for the surrounding application chrome and accessible forms; Fluent UI v9 is a candidate, not a requirement. Canvas can be used separately for waveform display and video rendering.

**Interaction details**: Provide visible selected/focused states, keyboard-accessible skater and timeline selection, pointer-based drag with pointer capture, and undo/redo for destructive or multi-skater edits. Provide explicit controls for time, facing, icon/foot state, grouping, grid, beat snapping, and BPM. Avoid relying on color alone to identify skaters; include names/labels and distinguishable selection cues. Support zoom/pan without changing choreography coordinates. Timeline edits should show whether a change affects one skater or a group's current members.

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
- Categorical skater icon/foot changes occur at authored times without visually interpolating invalid intermediate values.
- A user can toggle grid snapping, create a group, transform its current members, and change membership at a transition without prior-path changes or unintended teleportation.
- A user can create a music placeholder, select a valid BPM, and snap key points to beats/subdivisions; no audio is embedded, uploaded, or played.
- Programs under five minutes can be edited and previewed; key points remain manageable at both short and near-limit durations.
- Export then re-import round-trips the supported choreography model and placeholder metadata.
- Invalid, oversized, incompatible, or maliciously malformed files are rejected safely, with actionable errors and no partial replacement of the current program.
- Local drafts recover after reload when browser storage is available; deletion and storage failure behavior are communicated.
- The application has no login, cloud calls, audio playback, collaboration, or video-export capability in MVP.

## 9. Phased Roadmap

**Phase 1 — MVP editor**: Build the local-first editor, rink presets, skater roster, key points, position/facing/icon state, interpolation, groups and membership transitions, optional grid snapping, single-BPM music placeholder, beat snapping, IndexedDB drafts, and versioned choreography import/export. Validate the core editing loop before expanding media features.

**Phase 2 — Audio and tempo workflows**: Add separately chosen/uploaded audio and playback controls; support multiple BPM intervals and user-adjustable tempo segments; add automatic BPM detection as a suggestion users can review/edit. Keep beat-snap behavior defined against the active tempo segment. Decide local audio storage, file size limits, and privacy behavior before implementation.

**Phase 3 — Performance presentation/export**: Add optional manually authored and timed move captions (karaoke-style). Design video rendering/export with music only after validating output needs and browser/device constraints. Export container/codec (for example, MP4/H.264 versus WebM/VP9), audio muxing approach, resolution, and whether rendering is browser-local or server-assisted are unresolved and must be decided through a technical spike.

**Phase 4 — Optional connected features**: Evaluate cloud backup, Google login, sharing, and real-time collaboration as separate opt-in capabilities. Define ownership, privacy, conflict resolution, and service costs before altering the local-first data contract.

## 10. Risks, Open Decisions & Mitigations

- **Browser/platform support**: Current desktop Chrome is the primary target. Confirm minimum supported Chrome version and whether other desktop browsers are required. Validate SVG pointer handling, IndexedDB quotas, local file APIs, audio analysis, and keyboard support in the intended matrix before committing compatibility claims.
- **Rink-standard ambiguity**: Hockey rink dimensions differ by governing body. Provide explicitly labeled presets and obtain approval for default and markings; do not imply one universal standard.
- **Complexity of spatial editing**: Dense formations can make selection and dragging difficult. Prototype hit targets, overlap selection, zoom, selection cycling, and keyboard alternatives with choreographers.
- **Motion semantics**: Linear/shortest-angle interpolation is predictable but may not match artistic movement. Confirm with representative routines; defer configurable easing or path curves until there is evidence.
- **Group ambiguity**: Group membership and transforms can surprise users. Make membership transitions explicit, preview affected members, support undo, and validate overlapping-group policy.
- **Large or hostile imports**: Treat all files as untrusted; bound resource use, validate completely before state replacement, avoid remote fetching/execution, and fuzz the parser/validator.
- **Local data loss or quota limits**: Make persistence status visible, save defensively, test reload recovery, allow export at any time, and explain that browser storage is not a substitute for backups.
- **Client-side audio/video constraints**: Browser codec support, long renders, memory limits, audio synchronization, and local-file behavior can vary. Prototype audio decoding/analysis and a representative under-five-minute video export in Chrome before promising formats or quality; keep browser/server-assisted rendering as a fallback decision only if client-side constraints require it.
- **Schema evolution**: Version the format from the first release, document migrations, and maintain fixture-based backward-compatibility tests.

## 11. Validation & Test Strategy

- Unit-test normalized rink coordinate transforms, boundary rules, interpolation (including angle wraparound and categorical changes), beat snapping/tie cases, group membership transitions, and format validation/migrations.
- Test file import/export round trips with representative programs, all rink presets, maximum skater count, near-five-minute duration, and optional placeholder fields.
- Add negative/security-oriented fixtures for malformed JSON, oversized/deep structures, duplicate IDs, invalid numbers, unsupported versions, dangling group/skater references, and invalid timing/BPM. Verify rejected imports never mutate the open program.
- Component/integration-test key-point creation, drag and facing edits, group transforms and membership changes, snapping toggles, undo/redo, save/reload, and import/export flows.
- Use Playwright for browser end-to-end tests, targeting current desktop Chrome in CI. Cover the core create → add skaters → create key points → drag/edit facing and icons → change group membership → scrub/preview → export → import workflow, plus beat snapping, grid snapping, and validation/error feedback. Keep tests focused on observable user behavior and verify choreography data survives export/import; add audio/video browser tests in their roadmap phases when those features exist.
- Conduct usability sessions with choreographers using crowded formations and transitions; validate hit testing, timeline discoverability, group semantics, and rink readability.
- Before audio/video roadmap work, run dedicated prototypes for tempo-segment timing, audio synchronization, rendering duration/memory, and candidate codecs on target browsers.
