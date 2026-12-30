#!/usr/bin/env bash
# Bumps the version across every file that needs it.
#
# Usage:
#   ./scripts/bump-version.sh 0.1.2
#
# Files updated:
#   - package.json
#   - package-lock.json
#
# After running, commit and push, then run ./scripts/tag-release.sh.

set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: $0 <version>"
  echo "example: $0 0.1.2"
  exit 1
fi

NEW="$1"

# Validate semver-ish (X.Y.Z, optionally with a -prerelease suffix)
if ! [[ "$NEW" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "error: version must look like X.Y.Z (got: $NEW)"
  exit 1
fi

# Make sure we're at the repo root
if [ ! -f package.json ] || [ ! -d electron ]; then
  echo "error: run this from the repo root"
  exit 1
fi

OLD=$(grep -m1 '"version"' package.json | sed -E 's/.*"version": *"([^"]+)".*/\1/')

echo "Bumping $OLD -> $NEW"
npm version "$NEW" --no-git-tag-version --allow-same-version > /dev/null
echo "  ✓ package.json"
echo "  ✓ package-lock.json"
echo
echo "Then: commit + push, and run ./scripts/tag-release.sh $NEW"
