#!/usr/bin/env bash
# Builds the release files in dist/: the manifest, with the version and the download URL of its release, the
# module's zip, and the release notes (the version's section of CHANGELOG.md).
# Usage: tools/package.sh VERSION [OWNER/REPO]
set -euo pipefail

version="${1:?usage: tools/package.sh VERSION [OWNER/REPO]}"
repo="${2:-jabelardo/open-maps-canvas}"
root="$(cd "$(dirname "$0")/.." && pwd)"
dist="$root/dist"
releases="https://github.com/$repo/releases"
tag="v$version"

fail() {
  echo "error: $*" >&2
  exit 1
}

# The manifest in the repository carries the version already: bump it before tagging
found="$(jq -r .version "$root/module.json")"
[[ "$found" == "$version" ]] || fail "module.json has version $found, not $version"

notes="$(awk -v v="$version" '
  index($0, "## " v " ") == 1 || $0 == "## " v { on = 1; next }
  on && /^## / { exit }
  on { print }' "$root/CHANGELOG.md")"
[[ -n "${notes//[[:space:]]/}" ]] || fail "CHANGELOG.md has no section for $version"

rm -rf "$dist"
mkdir -p "$dist"
printf '%s\n' "$notes" >"$dist/notes.md"

# package ID MANIFEST_ASSET SOURCE_DIR FILES...: the manifest for this release, and a zip of it with the files
package() {
  local id="$1" asset="$2" src="$3"
  shift 3
  local stage="$dist/stage/$id"
  mkdir -p "$stage"
  jq --arg version "$version" \
    --arg manifest "$releases/latest/download/$asset" \
    --arg download "$releases/download/$tag/$id.zip" \
    '.version = $version | .manifest = $manifest | .download = $download' \
    "$src/module.json" >"$stage/module.json"
  (cd "$src" && cp -R "$@" "$stage/")
  cp "$root/LICENSE" "$stage/"
  (cd "$stage" && zip -qrX "$dist/$id.zip" .)
  cp "$stage/module.json" "$dist/$asset"
}

package open-maps-canvas module.json "$root" \
  scripts styles templates lang assets vendor examples README.md CHANGELOG.md

rm -rf "$dist/stage"
echo "dist/: $(cd "$dist" && ls | tr '\n' ' ')"
