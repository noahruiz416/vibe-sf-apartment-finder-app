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

Include a regression test for a fix. In the pull request, explain how to reproduce the result and list checks you could not run.

Keep the collection and search logic in `src/engine/`, which may not import from the interface, and Node code in `server/`. For a matching change, add fictional examples of both a duplicate and two distinct apartments in the same building.

Before proposing a collector, check the [source terms](../docs/user-guide.md#terms-of-use) and the [pipeline guide](../docs/pipeline.md#adding-a-source). Document the permitted access method, request limits and review date. Leave sources that prohibit automation on manual import. Preserve the shared request delay and stop on refusal. Only run live tests when a source changed and the requests are permitted.

## Code and data rights

The code is under the [MIT License](../LICENSE), and contributions are accepted under the same license. Include the source and license of any third-party material.

Review website terms and API conditions separately from the code. Keep real listings, photos, descriptions and historical exports out of fixtures and screenshots. Document the source of any new example material.

## Branches and pull requests

1. Check open issues and pull requests for overlapping work. Without write access, fork the repository first.
2. Start one short-lived branch per change from the latest `main`, and choose a name that describes the change.
3. Keep the diff small, and open a draft pull request against `main` for early feedback. If the change depends on another pull request, name it.
4. Explain the change, the tests you ran and the limitations. Wait for the checks to pass before merging.

Do not push directly to `main` or rewrite shared history. Delete the branch once GitHub shows it as merged.

## What belongs in Git

Commit source, tests, documentation, reusable development instructions, lockfiles and examples another contributor can run. Keep credentials, personal state, restricted data and live deployment settings outside the repository. Use placeholders in `.env.example` and store real values in a local environment or a secret manager.

For each generated file, document the path, source, how to reproduce it and why distribution, reproducibility or a historical record requires it. Review permission to distribute it. For a new exception, add only the specific path to `.gitignore` and explain it here.

- Commit the npm lockfile for repeatable installs and the shared Xcode project, Swift sources and licensed assets for building the iPhone app.
- Keep generated Capacitor copies, signed builds, provisioning profiles, listing exports, mail settings, agent sessions and saved searches local. This includes files stored outside `data/` through `VIBE_DATA_DIR`.
- `src/engine/bundled/transit.json` and `src/engine/bundled/places.json` are generated. Run `pip install osmium` and `python scripts/city-data.py` to make them again, for example when Muni changes its timetable. They come from the public schedules of Muni, BART and Caltrain and from OpenStreetMap. Vibe ships them so that travel times and nearby places work at once, and so that nobody learns where you work. [NOTICE.md](../src/engine/bundled/NOTICE.md) has the permissions, reviewed on December 30, 2026.
- `src/engine/bundled/safety.json` is generated. Run `python scripts/safety.py` about twice a year to make it again. It holds the [safety score](../docs/pipeline.md#safety-score) of each neighborhood and smaller area, from public domain records of the city. Vibe ships it so that the filter works at once.
- Use fictional listings in tests. Describe a source with a link and the permissions you checked. Do not copy a live response, photo or personal search into an issue or fixture.

### Before committing

Review `git diff --cached` and run `sh .github/scripts/check-files.sh` from the repository root. This checks the entire index against repository ignore rules, including files added with `git add -f`. To unstage a new private file without deleting your copy, run `git restore --staged -- path/to/file`.

Run `sh .github/scripts/test-files.sh` to exercise the rules without changing your index. To run the check on each commit, use `git config --local core.hooksPath .github/hooks` after reviewing the hook and checking for an existing hooks path. With [Gitleaks](https://github.com/gitleaks/gitleaks) installed, the hook also scans staged changes. Run `gitleaks git --redact --log-opts="--all"` before pushing to check local history.

CI tests the rules with a temporary index and scans fetched history with Gitleaks. CI runs after upload. Neither check can establish rights or recognize every private record. If a credential reached Git, revoke or rotate it and follow [the security policy](SECURITY.md).
