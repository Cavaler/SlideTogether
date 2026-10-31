# SlideTogether

The initial client-side React + TypeScript workspace for the SlideTogether
choreography editor. The current UI is a starter shell; editing, persistence,
and file import/export are not implemented yet.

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
