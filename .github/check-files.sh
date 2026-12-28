#!/bin/sh
# Read the index, including forced additions. Do not apply personal Git excludes.
set -eu
cd "$(git rev-parse --show-toplevel)"
# Apply only the staged rules, even when .gitignore is partially staged.
rules=$(mktemp -d)
trap 'rm -rf "$rules"' EXIT
git ls-files -z -- '.gitignore' '**/.gitignore' > "$rules/paths"
git checkout-index --prefix="$rules/" -z --stdin < "$rules/paths"
blocked=$(git --work-tree="$rules" ls-files --cached --ignored --exclude-per-directory=.gitignore)
if [ -n "$blocked" ]; then
    echo "These tracked paths match repository ignore rules:" >&2
    printf '%s\n' "$blocked" >&2
    echo "Review the index and .github/CONTRIBUTING.md before committing." >&2
    exit 1
fi
