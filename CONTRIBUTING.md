# Contributing to Vibe

For a bug, include the commit, operating system, steps to reproduce, expected result and actual result. Follow [the security policy](SECURITY.md) for sensitive reports.

## Check a clean checkout

Use Node.js 24 or later. From the repository root, install the locked dependencies and run the offline tests and build.

```sh
npm ci
npm test
npm run build
```

The tests use fictional listings and need no API key. The web app can contact listing sites when it runs. Neither `npm start` nor `npm run test:live` is required for the offline checks. For iPhone changes, run `npm run ios` on a Mac and compile in Xcode.

## Prepare a change

Start a branch from `main` and keep the change focused on one problem. Include a regression test for a fix. In the pull request, explain how to reproduce the result and list checks you could not run.

Keep shared logic in `src/engine/` and Node code in `server/`. For a matching change, add fictional examples of both a duplicate and two distinct apartments in the same building.

Before proposing a collector, check the [source terms](README.md#terms-of-use) and the [pipeline guide](docs/pipeline.md#adding-a-source). Document the permitted access method, request limits and review date. Leave sources that prohibit automation on manual import. Preserve the shared request delay and stop on refusal. Only run live tests when a source changed and the requests are permitted.

## Code and data rights

The repository has no project license yet. The owner is reviewing rights before granting reuse. Check with the owner before submitting code for distribution. Include the source and license of any third-party material.

Review website terms and API conditions separately from the code. Keep real listings, photos, descriptions and historical exports out of fixtures and screenshots. Document the source of any new example material.
