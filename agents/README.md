# Coding map

Read the [repository rules](../AGENTS.md), then choose the row for your change. Consult the [handoff](HANDOFF.md) for current work and the [writing guide](WRITING_STYLE.md) for prose.

| Task | Start here |
| --- | --- |
| Listing sources and processing | [`docs/pipeline.md`](../docs/pipeline.md), [`src/engine`](../src/engine) |
| Search interface | [`src/App.tsx`](../src/App.tsx), [`src/Filters.tsx`](../src/Filters.tsx) |
| Search state and loading | [`src/searchState.ts`](../src/searchState.ts), [`src/useListings.ts`](../src/useListings.ts) |
| Local storage and alerts | [`server/storage.ts`](../server/storage.ts), [`server/alerts.ts`](../server/alerts.ts) |
| Agent integrations | [`docs/agents.md`](../docs/agents.md), [`src/agents.ts`](../src/agents.ts), [`server/mcp.ts`](../server/mcp.ts) |
| Native shell | [`ios`](../ios), [`capacitor.config.json`](../capacitor.config.json) |

## Commands

Vibe requires Node 24 or later.

```sh
npm ci
npm test            # offline, with fictional listings
npm run build       # type check and build
npm run test:live   # sends requests to the real sites; run it only after changing a source
```

`npm run ios` prepares the Xcode project. Compiling the iPhone app requires a Mac, or a pull request, which runs the [CI workflow](../.github/workflows/ci.yml).
