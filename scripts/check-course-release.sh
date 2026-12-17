#!/usr/bin/env bash
# Checks that learners can actually use a course release, before they see it.
# Run by .github/workflows/course-check.yml in a course repository (docs/guides/
# publishing-course-updates.md).
#
#   check-course-release.sh COURSE_DIR GIT_REF PUBLISHED_APP_TAG
#
# GIT_REF is what was pushed (refs/tags/v1.1.0 or refs/heads/main). PUBLISHED_APP_TAG is the
# newest published KGPractica release (v0.4.0). For a tag, every problem fails the run, so
# GitHub emails whoever pushed it. For a branch, only notes are written: a course is often
# prepared before the app it needs is published.
set -euo pipefail

dir=$1
ref=$2
published=${3#v}
manifest="$(cd "$dir" && pwd)/manifest.json"

field() {
  node -e 'const m = require(process.argv[1]); process.stdout.write(String(m[process.argv[2]] ?? ""))' \
    "$manifest" "$1"
}
# True when version $1 >= version $2.
at_least() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]; }

version=$(field content_version)
needs=$(field minimum_app_version)
problems=()
notes=()

if [[ $ref == refs/tags/* ]]; then
  tag=${ref#refs/tags/}
  kind="Release tag **$tag**"
  if [ "$tag" != "v$version" ]; then
    problems+=("The tag **$tag** doesn't match \`content_version\` **$version** in manifest.json. Learners see $tag in the version list but $version inside the course. Tag this commit **v$version** instead, or raise \`content_version\` to ${tag#v} first.")
  fi
  if ! at_least "$published" "$needs"; then
    problems+=("Learners can't use this release yet. It needs KGPractica **$needs**, and the newest published app is **$published**. New learners get the newest tag by default and would see an error; learners who already have the course are refused the update. Delete this tag, publish KGPractica $needs first, then push the tag again.")
  fi
  for other in $(git -C "$dir" tag -l 'v*'); do
    if [ "$other" != "$tag" ] && [ "${other#v}" != "${tag#v}" ] && at_least "${other#v}" "${tag#v}"; then
      problems+=("The tag **$other** has a higher number than $tag, so learners are still offered $other as the newest version. If $other was a mistake, delete it.")
    fi
  done
else
  kind="Branch **${ref#refs/heads/}**"
  if ! at_least "$published" "$needs"; then
    notes+=("Learners can't install this yet: it needs KGPractica **$needs**, and the newest published app is **$published**. That's fine while you prepare. Publish the app before you tag a release.")
  fi
fi

{
  echo "## Course release check"
  echo
  echo "| | |"
  echo "|---|---|"
  echo "| Pushed | $kind |"
  echo "| Course version | $version |"
  echo "| Needs KGPractica | $needs |"
  echo "| Newest published KGPractica | $published |"
  echo
  if [ ${#problems[@]} -eq 0 ]; then
    echo "**Ready for learners.**"
  else
    echo "**Not ready: ${#problems[@]} problem(s).**"
  fi
  for p in "${problems[@]+"${problems[@]}"}"; do echo "- ❌ $p"; done
  for n in "${notes[@]+"${notes[@]}"}"; do echo "- ⚠️ $n"; done
} >>"${GITHUB_STEP_SUMMARY:-/dev/stdout}"

# Annotations show on the run and in the email GitHub sends for a failed run.
plain() { printf '%s' "$1" | sed 's/\*\*//g; s/`//g'; }
for p in "${problems[@]+"${problems[@]}"}"; do echo "::error title=Course release not ready::$(plain "$p")"; done
for n in "${notes[@]+"${notes[@]}"}"; do echo "::warning title=Course not installable yet::$(plain "$n")"; done
[ ${#problems[@]} -eq 0 ]
