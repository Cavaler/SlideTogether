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

The editor warns before replacing a changed program or closing/reloading the
page. Exporting JSON or ZIP marks the current program as saved.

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

## GitHub Pages

The `Deploy to GitHub Pages` workflow builds and publishes the `main` branch on
each push, and can also be started manually from the Actions tab. In the
repository settings, set **Pages → Build and deployment → Source** to **GitHub
Actions**. After the first successful run, use the URL shown in the
`github-pages` deployment environment.

The workflow builds with the repository's Pages base path, so the app and its
sample program/media work from a project-site URL. Only files committed to
`main` are included in the deployment.

## Editing LRC timestamps

`lrc_tool.py` edits enhanced LRC timestamps in either `<mm:ss.xx>` or
`[mm:ss.xx]` form, preserving the rest of the file. Offsets are in seconds;
duration factors greater than `1` expand intervals and factors between `0` and
`1` compress them. Optional `--start` and `--end` bounds are inclusive. For a
duration operation, timestamps are scaled relative to the start bound (or the
earliest timestamp when no start bound is given. Timestamps after an explicit
end bound are shifted by the range's net duration change, preserving intervals
after the edited section.

```sh
python lrc_tool.py input.lrc output.lrc shift --by 1.25 --start 00:20.00 --end 01:00.00
python lrc_tool.py input.lrc output.lrc duration --factor 1.1 --start 00:20.00
```

Run the standalone tests with `python -m unittest discover -s tests`.
