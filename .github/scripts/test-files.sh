#!/bin/sh
# Run against a disposable index so a failed test cannot stage a file for the user.
set -eu
tmp=$(mktemp -d)
trap 'rm -f "$tmp/index" "$tmp/index.lock"; rmdir "$tmp"' EXIT
cp "$(git rev-parse --git-path index)" "$tmp/index"
export GIT_INDEX_FILE="$tmp/index"
empty=$(git hash-object -w --stdin </dev/null)
add() {
    git update-index --add --cacheinfo 100644 "$empty" "$1"
}
add .env.example
add tests/synthetic-example.txt
sh .github/scripts/check-files.sh
for path in .env.local local.sqlite credentials.json infra/terraform.tfstate private/log.txt sample.csv data/saved.json ios/build.ipa ios/dev.mobileprovision exports/listings.json; do
    add "$path"
    if sh .github/scripts/check-files.sh >/dev/null 2>&1; then
        echo "Expected $path to be blocked" >&2
        exit 1
    fi
    git update-index --force-remove -- "$path"
done
