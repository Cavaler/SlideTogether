# SlideTogether

The initial client-side React + TypeScript workspace for the SlideTogether
choreography editor. The current UI is a starter shell; editing, persistence,
and file import/export are not implemented yet.

Music segments may reference a local `.lrc` karaoke file with the optional
`karaokeFile` filename property. Enhanced LRC word timestamps are highlighted
during playback and when seeking the timeline.

Import accepts program JSON files and ZIP bundles. A bundle contains
`program.json` and any referenced media in `assets/`; the app reads these files
locally without uploading them. JSON import continues to resolve media filenames
from `public/`. Export JSON downloads only the program data, while Export ZIP
includes the referenced audio and karaoke files from either the imported bundle
or `public/`.

## Development

```sh
npm install
npm run dev
```

## Validation

```sh
npm run typecheck
npm run build
npm run test:e2e
```

The end-to-end project uses Playwright's Chromium browser with a desktop Chrome
viewport. Install its browser once with `npx playwright install chromium`.
