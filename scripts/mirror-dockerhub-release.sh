#!/usr/bin/env bash
# Copy the already published GHCR release index and all its children by digest.
set -euo pipefail

: "${RELEASE_VERSION:?}" "${RELEASE_COMMIT:?}" "${GITHUB_REPOSITORY:?}" "${DOCKERHUB_IMAGE:?}"
[[ "$RELEASE_VERSION" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
[[ "$RELEASE_COMMIT" =~ ^[0-9a-f]{40}$ ]]
[[ "$DOCKERHUB_IMAGE" == konard/link-assistant-router ]]
src="docker://ghcr.io/${GITHUB_REPOSITORY,,}"
dest="docker://docker.io/$DOCKERHUB_IMAGE"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
authfile="${DOCKER_CONFIG:-$HOME/.docker}/config.json"

sha256() {
  local sum
  sum="$(sha256sum "$1")"
  printf 'sha256:%s\n' "${sum%% *}"
}

runtime_descriptors() {
  jq -cer '
    [.manifests[] | select(.platform.os == "linux") |
        {arch: .platform.architecture, digest}] | sort_by(.arch) |
    select(map(.arch) == ["amd64","arm64"] and all(.[]; .digest | test("^sha256:[0-9a-f]{64}$")))
  ' "$1"
}

skopeo inspect --raw "$src:$RELEASE_VERSION" > "$work/source"
source_digest="$(sha256 "$work/source")"
platforms="$(runtime_descriptors "$work/source")"
while IFS= read -r digest; do
  skopeo inspect --config "$src@$digest" | jq -e --arg sha "$RELEASE_COMMIT" --arg version "$RELEASE_VERSION" '
    .config.Labels | .["org.opencontainers.image.revision"] == $sha and .["org.opencontainers.image.version"] == $version
  ' >/dev/null
done < <(jq -r '.[].digest' <<<"$platforms")

copy_index() {
  skopeo copy --all --preserve-digests --retry-times 2 --dest-authfile "$authfile" "$1" "$2"
}

if skopeo inspect --raw "$dest:$RELEASE_VERSION" > "$work/target" 2>"$work/inspect-error"; then
  # The old dual-push workflow could give equal platform contents different parent indexes.
  if [[ "$(runtime_descriptors "$work/target")" != "$platforms" ]]; then
    echo "Docker Hub $DOCKERHUB_IMAGE:$RELEASE_VERSION conflicts with the published GHCR platform digests" >&2
    exit 1
  fi
else
  if ! grep -qi 'manifest unknown' "$work/inspect-error"; then
    cat "$work/inspect-error" >&2
    exit 1
  fi
  copy_index "$src@$source_digest" "$dest:$RELEASE_VERSION"
  skopeo inspect --raw "$dest:$RELEASE_VERSION" > "$work/target"
  test "$(sha256 "$work/target")" = "$source_digest"
fi

if [[ "$PROMOTE_LATEST" == true ]]; then
  target_digest="$(sha256 "$work/target")"
  if ! skopeo inspect --raw "$dest:latest" > "$work/latest" || [[ "$(sha256 "$work/latest")" != "$target_digest" ]]; then
    copy_index "$dest@$target_digest" "$dest:latest"
    skopeo inspect --raw "$dest:latest" > "$work/latest"
    test "$(sha256 "$work/latest")" = "$target_digest"
  fi
fi
printf 'Docker Hub verified %s:%s from GHCR %s\n' "$DOCKERHUB_IMAGE" "$RELEASE_VERSION" "$source_digest"
