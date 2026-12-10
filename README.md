# SlideTogether

SlideTogether is a client-side React + TypeScript choreography editor with
program editing, local import/export, and undo/redo.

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

The Editing panel can ask OpenAI for a proposed program edit. The app sends the
prompt and program directly from the browser using a key entered in the dialog;
the key is not saved. OpenAI advises against exposing API keys in browser apps,
so use this BYOK feature at your own risk. Review proposals before applying;
each applied proposal is one undo step. Model instructions are in
`src/assistant/editing-skill.md`.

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
Actions**. Add an Actions secret named `ASSETS_REPO_TOKEN` with read access to
the private `Cavaler/SlideTogetherAssets` repository. After the first
successful run, use the URL shown in the `github-pages` deployment environment.

The workflow copies that repository's contents into the site and creates a
matching `.html` entry page for every `.json` or `.zip` file. For example,
`Synchrogaala.html` loads `Synchrogaala.zip` when present, otherwise
`Synchrogaala.json`. The homepage loads `index.zip`, falling back to
`index.json`. A ZIP must contain a root `program.json` plus referenced media in
`assets/`; JSON programs resolve referenced media from the same directory.
Create a fine-grained personal access token with read-only Contents access to
`Cavaler/SlideTogetherAssets` and save it as the `ASSETS_REPO_TOKEN` Actions
secret. Files in the private assets repository are published as public site
content. End-to-end tests use local synthetic audio and lyrics fixtures and do
not need the private assets repository or its token.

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
