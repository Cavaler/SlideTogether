# SlideTogether — Reimplementation Specification

This document describes the behavior and architecture implemented by the current
SlideTogether application. It is intended to be sufficient to rebuild the
application without relying on the existing source code. Where a capability is
not implemented, it is called out explicitly rather than implied by earlier
plans.

## 1. Product and runtime

SlideTogether is a browser-based, local-first editor for synchronized-skating
formations. It displays performers on a hockey rink, animates their positions
between timed key points, provides group editing and timing aids, and previews
referenced local audio and timed lyrics.

The current implementation is a single-page React application using TypeScript.
Choreography calculations and JSON validation are separate pure model modules.
It has no account system, remote API, cloud persistence, collaboration, or
server-side processing. The open program lives in application memory; it must
be explicitly exported to persist it. The browser warns about unsaved changes
when leaving or replacing the current program.

The application loads its initial program based on the current HTML page name:
it tries a same-basename `.zip` first, then a same-basename `.json` if the ZIP
is missing. The homepage uses `index` as its basename. Referenced JSON-program
media is served from the same public directory. Users can also import a program
JSON file or a ZIP archive containing its JSON and media.

## 2. Application layout

Use a full-viewport application shell with a compact top header and a
three-column workspace; do not render an application footer. The workspace is
centered and constrained in width. The 56 px header places the brand at the
left, the current program name next to it, and workspace status plus New,
Import, and export actions at the right. Its columns are:

1. **Left roster panel** — fixed, narrow column. A program toolbar with undo,
   redo, and program edit sits above the skater list. The skater list is
   collapsible. A separate collapsible Groups section occupies the bottom of
   the panel and scrolls independently when needed.
2. **Center editor column** — flexible and widest. A large rink stage sits
   above a shorter timeline panel. The stage and timeline share the column
   width. The rink stage has its own scrollable viewport and a control row
   directly below it. When lyrics are available, their current line occupies
   the left side of this row; rink zoom controls occupy the remaining right
   side.
3. **Right Editing panel** — fixed, narrow column. It shows the selected
   performer names, selected key point's time, Arriving/Departing controls,
   and transition controls for a selected incoming or outgoing group or
   performer. When the viewport is too narrow, this panel is hidden; the left
   roster and center editor remain.

The stage places a small rink label in its upper-left corner and grid/group
visibility checkboxes in its upper-right corner. The rink itself is centered
inside the remaining stage area. The zoom controls and optional karaoke text
sit below the rink viewport, not over the rink. Selected performers are
highlighted on the rink. The Editing panel contains only its EDITING eyebrow
in the heading, followed by separate Key Point and selected group/skater
sections only when a key point or group/skater is selected. The Key Point
section shows time and side-by-side Arriving and Departing buttons; the
selection section shows member names, instructions, and the four-way transition
control when an incoming or outgoing group or skater is selected. Empty
sections and placeholder prompts are hidden. Transition buttons show Linear or
Arc with a clockwise or counterclockwise arrow icon.
Formation and timeline zoom use the same compact control group styling: zoom
out, current level, zoom in, and Reset.

The timeline panel places its title at upper left, the current time centered,
and add/delete key-point buttons at upper right. A horizontally scrollable
track contains a playhead slider, key-point markers, beat markers, and
tempo-interval bars. The bottom row places playback controls first, timeline
current time and music segment count next, then timeline zoom controls
immediately before the total-duration label.

Dialogs appear centered above a dimmed overlay. Program creation/editing and
skater creation/editing use forms. Replacing a modified program prompts for
confirmation before discarding changes. The discard prompt offers Keep editing
and Discard and continue. Choosing the latter proceeds with the pending New or
Import action; canceling the prompt preserves the current program. Closing or
reloading the page while modified uses the browser-native before-unload
confirmation.

## 3. Program data format

The canonical program is UTF-8 JSON. JSON export is pretty-printed with two
spaces and ends with a newline. There is no top-level format version or
serialized program ID in the current format. Import parses the entire document
and validates it before replacing the active program. Unknown properties are
rejected except for the explicitly supported legacy/optional properties
described below.

### 3.1 Top-level structure

```json
{
  "name": "Routine",
  "rinkPreset": "iihf",
  "performers": [],
  "keyPoints": [],
  "musicSegments": []
}
```

The top-level object must contain exactly `name`, `rinkPreset`, `performers`,
`keyPoints`, and `musicSegments`.

### 3.2 Performers

Each performer has:

```json
{
  "id": "p1",
  "name": "Alex",
  "abbreviation": "A",
  "color": "#2e7657"
}
```

Performer IDs are unique strings. There may be no more than 20 performers.
Names and abbreviations are non-empty strings; the abbreviation is at most
three Unicode characters when imported. Color is a non-empty string. The UI
collects a name, abbreviation, and color. On addition, an omitted abbreviation
is derived from the first character of up to three words, uppercased.

The `pictogram` property is tolerated as an optional legacy import key but is
not represented in the current in-memory performer model or exported JSON.
Time-varying skater icons/foot states are not implemented.

### 3.3 Key points and positions

Each key point contains a unique ID, integer `timeMs`, a complete `positions`
map keyed by performer ID, an outgoing `performerTransitions` map, and an array
of outgoing `groups`:

```json
{
  "id": "kp-0",
  "timeMs": 0,
  "positions": {
    "p1": { "x": -2, "y": 0, "directionDegrees": 90 }
  },
  "performerTransitions": { "p1": "linear-cw" },
  "groups": []
}
```

Coordinates are rink-centered meters. Positive x points to rink-right and
positive y points toward rink-top. Facing is in degrees: 0° points rink-top;
angles increase clockwise. Coordinates and angles must be finite numbers.
Positions are not clamped to rink boundaries.

Key points must be non-empty, begin at time zero, have unique IDs, and be
strictly increasing in time. Their times are integer milliseconds within the
five-minute program bound. Every key point must contain exactly one position
for every performer and no other performer IDs.

The `performerTransitions` map and `groups` array on key point *i* describe
transitions from key point *i* to key point *i+1*. The map selects a transition
for each independently moving performer; a group transition overrides the
map for its members. The final key point has no outgoing performer transitions
or groups.

### 3.4 Groups

A group contains an ID unique within its key point, a non-empty unique
`performerIds` array, a transition type, start and end center/direction, and
positive end scales:

```json
{
  "id": "group-1",
  "performerIds": ["p1", "p2"],
  "transitionType": "linear-cw",
  "startPosition": { "x": 0, "y": 0, "directionDegrees": 0 },
  "endPosition": { "x": 4, "y": 2, "directionDegrees": 90 },
  "endScaleX": 1,
  "endScaleY": 1
}
```

`transitionType` is `linear-cw`, `linear-ccw`, `arc-cw`, or `arc-ccw`. Older
JSON that omits this field or uses `"linear"` is normalized to CW/CCW Linear
based on the previous shortest facing sweep. Legacy `"arc"` values normalize
to CW/CCW Arc by the historical facing sweep. Legacy `rotationDirection`
values (`increasing`/`decreasing`) resolve an exactly 180° migration choice;
they are not part of the normalized model. A performer can belong to at most
one group on a key point. Each group member must exist in the roster and have
positions at both endpoints. Start scale is implicitly 1 on each axis; only
end scales are serialized.

`performerTransitions` maps performer IDs to the same four transition types.
It is optional in imported legacy JSON; missing entries are inferred from the
legacy shortest facing sweep. Transition maps are serialized only for
non-final key points and may contain entries for group members, which are
ignored while those performers belong to a group.

### 3.5 Music and media references

A music segment describes a program-time interval and may reference one audio
file and one LRC lyrics file:

```json
{
  "startMs": 0,
  "lengthMs": 30000,
  "audioFile": "music.mp3",
  "karaokeFile": "lyrics.lrc",
  "tempoSegments": [
    { "startMs": 0, "bpm": 120, "barSize": 4 },
    { "startMs": 15000, "bpm": 128, "barSize": 4 }
  ]
}
```

`startMs` and `lengthMs` are integers. The start must be non-negative, the
length positive, and the end no later than 300000 ms. `audioFile` is optional
and must be a supported audio basename (`mp3`, `m4a`, `aac`, `wav`, `ogg`, or
`webm`); it cannot contain a directory path. `karaokeFile` is optional and
must be an LRC basename. Basenames are treated as local public assets or as
assets inside an imported ZIP; remote URLs and directory paths are rejected.

`tempoSegments` must contain at least one entry. Each entry has integer
absolute program `startMs`, a finite positive BPM, and integer `barSize` from
1 to 16. If `barSize` is omitted, it defaults to 4. The first tempo interval
must start at the parent music segment's `startMs`. Starts must be strictly
increasing and all lie inside the parent segment. An interval ends at the next
tempo interval's start, or at the parent music segment's end if it is the last
one. BPM beat numbering restarts at each tempo interval.

Older music-segment JSON with flat `bpm` and optional `barSize` is accepted
and normalized in memory into one tempo interval starting at the music
segment's start. Flat tempo fields cannot be combined with `tempoSegments`.
Legacy `barSize` defaults to 4. Export always writes the normalized
`tempoSegments` form.

Multiple music segments are independent ranges. The timeline duration is the
maximum of the last key-point time and the end of every music segment. The UI
does not currently provide controls for editing media references or BPM;
these values are supplied by the sample data or imported program.

### 3.6 Validation and compatibility

The JSON parser must not cast untrusted parsed data directly to the model.
Validate object/array/string/finite-number/integer types and exact properties,
then construct a fresh normalized model. Reject:

- invalid JSON, missing required values, unknown keys, and wrong types;
- more than 20 performers, duplicate performer/key-point IDs, or invalid rink
  presets;
- missing positions, extra/unknown performer positions, unknown group
  performers, duplicate membership, empty groups, and duplicate group IDs
  within a key point;
- invalid group scales, transition types, rotation directions, times, BPM,
  bar sizes, media filenames, or tempo interval order/range;
- a final key point with outgoing groups, a nonzero first key point, or a
  program/music interval exceeding five minutes.

Failures should report the property path and reason. A failed import must leave
the current program and its media intact.

## 4. Rink geometry and drawing

Two rink presets are modeled. Geometry is held in a rink-definition table;
rendering uses that model rather than hard-coding rink-specific markup.

| Preset | Dimensions | Corner radius | Blue lines from center | Red side lines from center |
|---|---:|---:|---:|---:|
| IIHF | 60 × 30 m | 8.5 m | ±7.2 m | ±26 m |
| NHL | 200 × 85 ft, converted to meters internally | 28 ft | ±25 ft | ±89 ft |

Each preset also defines a center circle of radius 15 ft (NHL) or 4.5 m
(IIHF), and four face-off circles of the same radius located symmetrically in
the end zones. The center red line passes through x=0. Draw the rink as an
SVG with uniform scaling, rounded rink outline, surface, center/blue/red lines,
and circles. Grid and performers are clipped to the rink where applicable.

The viewBox is 760×360 units. Fit the base SVG to the viewport while preserving
aspect ratio, then apply zoom. Rink zoom steps are 1×, 1.2×, 1.5×, 2×, 3×, 4×.
The controls below the rink show zoom in/out, current level, and reset. Reset
returns to 1× and scroll position zero. The mouse wheel changes zoom without
scrolling the page; zoom is anchored around the pointer. The viewport has
horizontal and vertical scrollbars and can be panned by dragging with the
right mouse button. Performer symbols, group markers, and the rotation knob
remain approximately constant in screen size while rink zoom changes.
Creating a new program or successfully importing one resets rink zoom and
scroll position to their initial values.

The optional grid uses 1 m spacing at zoom levels through 2× and 0.5 m spacing
at 3× and 4×. Minor lines are thin and gray; darker major lines appear every
fourth meter at all zoom levels.

Each performer is drawn at the calculated position as a colored circular
marker containing their abbreviation, plus a 90° field-of-view sector and a
direction line. Ungrouped performers use their roster color. Grouped performers
temporarily use the color of the first roster member listed in their current
transition group. Group position overlays show the moving center and facing
direction; a separate coordinate overlay marks group centers. Hovering a
skater, or a group marker when Show group positions is enabled, shows a popup
with its facing expressed in minutes (1 min = 6°, 0–60). The rink SVG has no
"Rink workspace" tooltip.

## 5. Choreography calculations

Put all interpolation in pure functions so rendering, snapping, and editing
share the same results.

### 5.1 Timeline and performer positions

- `getTimelineLengthMs(program)` returns the max of the last key point and
  latest music segment end.
- Between key points, use normalized linear time `t` in [0,1].
- An ungrouped performer uses its `performerTransitions` entry, defaulting to
  `linear-cw` when absent from in-memory data.
- After the final key point, hold its positions.
- During a transition, groups are those stored on the starting key point.
  Performers not in those groups interpolate independently.

### 5.2 Group motion and changing formation shape

Linear CW/CCW interpolates the center x/y on a straight line while facing turns
in the selected direction. CW uses the positive modulo-360° change; CCW uses
the negative modulo-360° change, even when it exceeds 180° (for example, from
0° to 90°, CW turns +90° and CCW turns -270°). An unchanged heading does not
make a full revolution. These same four choices apply to ungrouped performers:
Linear uses a straight path, while Arc uses the selected circular sweep.

CW Arc and CCW Arc use the same circular path construction with opposite
rotation signs, so their group centers travel on opposite sides of the
start/end chord. Group facing follows the selected CW/CCW direction. For a
zero-length chord, hold the center while changing direction. If the
half-rotation geometry is singular (including no directional rotation), fall
back to linear center interpolation instead of throwing; facing still follows
the selected arc direction.

For each group member:

1. Compute its starting displacement from the group's starting center and
   express it in the group's local axes.
2. Interpolate each local scale from 1 to `endScaleX` / `endScaleY`.
3. Rotate the scaled displacement into world axes using the current group
   direction and add the current group center.
4. Apply a linear endpoint correction so the performer reaches its authored
   destination position exactly at the end of the transition. This permits
   group members to change formation shape instead of forcing rigid offsets.
5. Add group rotation plus a shortest-angle individual heading adjustment so
   each performer reaches its authored ending direction.

This endpoint correction is part of the movement model, not an optional
rendering adjustment.

Group visualizations interpolate center, direction, and scale over the
transition. A transition's group color comes from its first roster member.

### 5.3 Time labels and beat grid

Display time as `MM:SS.t`, flooring to tenths of a second; the selected key
point time in the Editing panel uses `MM:SS.tt` (hundredths). Each tempo interval
has beat period `60000 / BPM` milliseconds. Beat markers begin at the
interval's `startMs`; every `barSize`-th beat is emphasized as a bar start.
Intervals are clipped at their derived end. Nearest-beat snapping compares
beats from all intervals and selects the nearest one.

Timeline zoom starts at 1×, doubles per step to a maximum of 8×, and changes
the track's horizontal content width while retaining a horizontally
scrollable viewport. Mouse-wheel scrolling over the track zooms in or out.
Reset returns zoom to 1× and the viewport to its initial
horizontal position. Creating a new program or successfully importing one also
resets timeline zoom and scroll position.

The timeline slider changes time freely in 10 ms increments. Holding Ctrl
snaps scrubbing to the nearest beat. Holding Ctrl while dragging a key point
snaps its time to a beat. Key-point dragging is limited to 101 ms from adjacent
key points; it cannot move the first point. Beat stepping selects the adjacent
valid beat across interval boundaries.

## 6. Key-point and formation editing

The key point exactly at the playhead is selected and editable; there is no
selection tolerance before or after it. The marker highlight follows the
playhead rather than the last clicked marker. Between key points, the group
list shows the outgoing groups on the preceding key point. At a key point,
Arriving shows groups from the preceding transition and Departing shows that
point's outgoing groups.
Adding a key point is disabled within 100 ms of an existing point. The initial
key point cannot be deleted. A point may be deleted only while the playhead is
at its exact time.

Clicking a new key-point marker selects it and moves the playhead to its time.
New selection starts in Arriving if it is not the first point; the first point
starts in Departing. Clicking the already-selected point toggles the editing
mode when the alternate mode is available. Timeline markers have a pointer
cursor; dragging a marker changes its time.

Adding a key point inside an existing transition captures the interpolated
position of every performer and the current group visualization. It splits
each existing group motion at that instant: the original starting point's
group endpoint and end scales become the interpolated center and scales; the
new point receives a copy of each group with its start center at the
interpolated center and its end center unchanged. Its end scales are the
original end scales divided by the interpolated scales. Membership, transition
type, and rotation direction are retained. The two transitions meet at the
captured group state and continue toward the original endpoint.

Adding after the last point captures the held performer positions. When there
are at least two existing points, the formerly-final point receives copies of
the preceding transition's groups. Each copy retains membership and transition
settings, uses the preceding group's end center/direction for both its start
and end, and resets its end scales to 1, making this newly available outgoing
segment stationary until edited. The new final point has no outgoing groups.
If there is no preceding transition, the new outgoing group list is empty.
New points have unique IDs. Successful New and Import operations reset rink and
timeline zoom and their pan/scroll positions. Deleting any noninitial point
removes it and clears the immediately preceding point's groups; the app does
not attempt to merge transitions across the deleted point, so the resulting
transition uses individual interpolation.

### Arriving mode

Arriving mode edits the formation as it arrives at the selected key point.
Display the groups from the preceding key point in the group list and over the
rink. A selected group or performer is strongly highlighted at a key point and
lightly highlighted while the playhead is within that same transition; it is
not highlighted in other transitions or outside a transition. Dragging any
member of an incoming group moves the entire group and adjusts its incoming
group endpoint. Dragging an ungrouped performer moves
only that performer. Select a performer/group to show its rotation knob. The
knob points along the selected performer's/group's direction; dragging it
rotates the selected performer or group around its center. The first key point
has no Arriving mode. Its performer positions remain draggable even though its
only available mode is Departing.

Grid snapping is active by default when the grid is visible and inactive when
hidden. Ctrl reverses that default. The snapping interval matches the visible
grid spacing: 1 m through 2× and 0.5 m at 3× and 4×. Group drag snapping rounds
the movement delta to this interval; ungrouped movement snaps the resulting
coordinate to its multiples. Rotation follows the same snap toggle (on by
default when the grid is shown, Ctrl reverses) and snaps the resulting absolute
direction to multiples of 15° (1/24 of a circle), independent of the previous
direction. While rotating, the current angle is shown beside the knob.

### Key-point selection and dragging

The key-point marker at the playhead is highlighted and has
`aria-pressed="true"` only at its exact time. Clicking a
timeline marker moves the playhead to that time. Clicking the marker already
under the playhead retains the existing Arriving/Departing mode toggle behavior.
When a group is selected, clicking the first point of its transition selects
Departing, while clicking the last point selects Arriving.
Hold Shift and left-drag a movable marker to move a key point; the cursor
changes to grabbing only during this drag. Shift alone does not change the
cursor or show the keyboard-focus outline. Ordinary clicks select without
starting a drag.
The initial key-point marker cannot be dragged. Ctrl during an active drag
snaps the key-point time to the nearest beat. The timeline viewport does not
show a grab cursor for ordinary left-button presses; right-drag panning uses a
grabbing cursor.

### Departing mode

Departing mode edits groups for the transition starting at the selected key
point. Shift-click a performer to add it to or remove it from the selected
group. If no target group exists, create one. Groups cannot overlap in
membership; moving a member removes it from its previous group. Only groups
whose membership changed (the source and target groups) have their center
positions and facing directions recomputed; other groups keep their stored
values. The recomputation uses the arithmetic mean of
member positions and the circular mean of member directions at both ends of
the transition. The start uses the selected key point's performer positions;
the end uses the next key point's positions. If the member directions cancel
each other out (for example, opposing headings), that endpoint retains the
group's previous direction. Removing the final member removes the empty group.
A selected incoming or outgoing group or ungrouped skater has
four mutually exclusive transition choices: Linear CW, Linear CCW, Arc CW,
and Arc CCW. Arriving mode edits the transition from the preceding key point;
Departing mode edits the transition from the selected key point. The choice is
stored on the group or in the key point's
`performerTransitions` map. CW/CCW controls both facing rotation direction and,
for Arc choices, the circular path sweep.

The final key point has no outgoing groups to edit, and its Departing mode
button is disabled; it cannot be selected by toggling from Arriving. The first
key point is the exception: Departing remains available to edit its initial
formation and outgoing group membership. Rotating a group at the first point
updates the group's start direction and the member directions/positions there.
At later key points, group rotation is done in Arriving mode and changes the
incoming group's endpoint direction and the arriving member directions.
Membership editing requires a departing transition.

### Group list

The left panel's Groups list is collapsible and reflects the currently
displayed Arriving or Departing groups. Each entry uses the first member's
color, shows member abbreviations joined with `+`, and lists full member names.
Selecting an entry selects its members; entries unavailable in the current
mode are disabled.

## 7. Roster and program operations

### Create/edit program

The New action opens a dialog with program name, rink preset, skater count
(1–20), and music duration (1–300 seconds). Defaults are “Untitled Program”,
IIHF, 16 skaters, and 180 seconds. New performers are positioned on a centered
horizontal line at rink center, facing 0°. Spacing is `min(2 m, rink.length /
(performerCount + 1))`. A new program has one key point at zero, no groups, and
one 120 BPM / 4-beat tempo interval spanning the music duration.

The Edit action changes only program name and rink preset; it does not change
skater count or music duration.

### Roster

The roster count displays `current / 20`. Add is disabled at the limit. The
default color for a new skater is the first unused entry in a fixed 20-color
palette, wrapping if necessary. New IDs use `pN` with the next unused integer
suffix. The list shows a color swatch, name, abbreviation, edit action, and
remove action.

Adding a skater appends them to the roster and inserts a center position at
(0,0), facing 0°, at every key point. Editing updates name, abbreviation, and
color without changing positions. Removing requires confirmation, removes that
skater's positions from all key points, removes them from all group
memberships, and removes groups left empty.

### Undo/redo and dirty state

Program edits use a reducer with `past`, `present`, and `future` snapshots.
Keep up to 100 committed history entries. New edits clear the redo stack.
Pointer drags can preview transient program changes and commit one history
entry on pointer-up; a no-op drag restores the previous snapshot.

Import and sample load reset history. Creating a new program is a normal
committed history edit, so it can be undone to restore the previous program.
Maintain a clean snapshot separately from the undo history. The dirty state is
true when a program exists and its serialized in-memory snapshot differs from
the last clean snapshot; comparing snapshots means undoing back to the last
saved state clears the dirty state. The initial loaded sample and successfully
imported programs are clean. A newly created program or subsequent edit is
normally dirty until exported. Exporting JSON or ZIP marks the snapshot that
was exported as clean; if the program changes while an asynchronous ZIP export
is being prepared, the newer current snapshot remains dirty.

The header displays “Unsaved changes” when dirty and “Local workspace”
otherwise. Navigating away while dirty invokes the browser's before-unload
warning. Choosing New or selecting a file to Import while dirty opens an
in-app confirm-discard dialog. Keep editing cancels that pending operation;
Discard and continue opens the New form or imports the selected file. A
cancelled file chooser or failed import does not replace the current program.

## 8. Preview, audio, and karaoke

The Play/Pause button controls both visual preview and available referenced
audio. Visual time advances with animation frames. If playback begins within a
music segment that has an audio file, set the audio source and seek to the
offset `playhead - segment.startMs`, then play. Play from the end of the
timeline restarts at zero. Segments without audio still allow visual-only
preview. Pause, scrubbing, selecting key points, and transport jumps stop audio.
Playback errors are shown in the timeline footer. Audio elements are hidden
from the UI; audio is not embedded in JSON.

During a segment, audio time is used as the visual playhead clock when that
segment's source is active and playing. The app does not provide an audio
upload/editor, waveform, BPM detector, or video export. Media references are
supplied by the sample or imported project.

An optional `.lrc` file may be associated with a music segment. Lyrics are
loaded from the segment's referenced asset and interpreted relative to that
music segment's start. Support line timestamps `[M:SS[.fraction]]` and
word timestamps `<M:SS[.fraction]>`, with 1–3 fractional digits. Ignore
malformed timestamps and lines without timed text. Display the active line
below the rink; highlight the latest word whose timestamp is not later than the
current relative playhead. If the lyrics file cannot load, show a lyrics
unavailable state.

## 9. Import/export and media packaging

### JSON

`Export JSON` downloads the canonical program JSON only; it does not include
audio or lyrics assets. The filename is based on the program name, sanitized
to letters, digits, underscore, and hyphen, with `.json`.

`Import` accepts `.json` and `.zip`. JSON import validates the model and uses
public asset paths for referenced filenames. A missing public asset is
reported by the corresponding media playback/lyrics behavior.

### ZIP

ZIP archives contain:

```text
program.json
assets/<referenced audio basename>
assets/<referenced LRC basename>
```

Only referenced assets are included. Import requires a root `program.json`,
validates it, then loads assets matching referenced `audioFile` and
`karaokeFile` properties under `assets/`. Asset blobs are exposed to the UI
through object URLs; revoke old URLs when replacing assets and on unmount.
Referenced but absent archive assets are not extracted; media lookup then
falls back to the same-named public asset path. ZIP export reads each referenced
asset from its current imported object URL or from the public asset path;
failure to fetch any asset makes export fail visibly.

ZIP support is client-side. It is not a cloud backup or remote upload.

## 10. State boundaries and implementation architecture

An equivalent implementation may use another framework, but should preserve
these boundaries:

- **Program model**: serializable TypeScript-like records for performers,
  key points, groups, music segments, and tempo intervals. Keep UI-only state
  (selection, zoom, current time, modal state, errors, drag refs, URLs) out of
  the program JSON.
- **Program calculations**: pure functions for timeline length, tempo interval
  expansion, performer/group interpolation, display group/color lookup,
  time formatting, and facing-sector geometry.
- **Program JSON**: one trusted boundary that parses, validates, normalizes
  legacy values, and serializes. Imported JSON is untrusted.
- **Program archive**: ZIP read/write and MIME mapping. Serialize JSON through
  the same validator used by normal export.
- **Karaoke parser**: parse LRC text into sorted lines and word timestamps.
- **UI**: one editor shell with state/history, a rink stage, timeline, roster,
  properties panel, and dialogs. The stage uses model calculations rather than
  reimplementing interpolation.
- **Media**: use browser audio playback and object URLs; release object URLs
  when replaced or unmounted.

Transient structures are not serialized into the program file:

```text
ProgramHistory
  past: Program[]
  present: Program | null
  future: Program[]

KaraokeLine
  startMs: number
  words: KaraokeWord[]

KaraokeWord
  startMs: number
  text: string

GroupVisualization
  id: string
  position: GroupPosition
  color: string
  scaleX, scaleY: number

ImportedProgramArchive
  program: Program
  assets: Map<safe basename, Blob>

ImportedAssetUrls
  map<safe basename, object URL>
```

`ProgramHistory` commits program edits, previews drag updates without adding
history entries, then commits or restores a preview on pointer release. Undo
moves the current program to `future`; redo restores it. Keep at most 100
committed past entries. The clean snapshot and pending New/Import replacement
are separate UI state: a pending import retains the selected browser `File`
until the user confirms or cancels. Current time, selected key point/group/
performers, edit mode, view zoom/pan, playback, errors, dialogs, and drag
tracking also remain UI-only.

The current in-memory `Program` has exactly these conceptual fields:

```text
Program
  name: string
  rinkPreset: "nhl" | "iihf"
  performers: Performer[]
  keyPoints: KeyPoint[]
  musicSegments: MusicSegment[]

Performer
  id, name, abbreviation, color: string

KeyPoint
  id: string
  timeMs: integer
  positions: map<performerId, PerformerPosition>
  performerTransitions: map<performerId, TransitionType>  // outgoing
  groups: PerformerGroup[]  // outgoing transition

PerformerPosition / GroupPosition
  x, y, directionDegrees: finite number

PerformerGroup
  id: string
  performerIds: string[]
  transitionType: "linear-cw" | "linear-ccw" | "arc-cw" | "arc-ccw"
  startPosition, endPosition: GroupPosition
  endScaleX, endScaleY: positive number

MusicSegment
  startMs, lengthMs: integer
  tempoSegments: MusicTempoSegment[]
  audioFile?: safe basename
  karaokeFile?: safe LRC basename

MusicTempoSegment
  startMs: integer absolute program time
  bpm: positive finite number
  barSize: integer from 1 through 16
```

## 11. Explicitly unimplemented capabilities

The following are not part of the current application and should not be
assumed when reimplementing the existing behavior:

- Google sign-in, user accounts, cloud storage, synchronization, or
  collaboration;
- autosave or IndexedDB/local-storage persistence;
- media upload or a UI for attaching/editing audio, lyrics, or tempo intervals;
- automatic BPM detection, waveform display, or audio/video rendering;
- time-varying skater pictograms/foot icons;
- versioned migration framework beyond the explicit legacy defaults above;
- keyboard shortcuts beyond Ctrl modifiers described for snapping.
