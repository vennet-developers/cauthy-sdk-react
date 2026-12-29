#!/bin/sh
# Every check of this repository, on this machine: what is pushed was checked
# here. The same ones are in .github/workflows/ci.yml, which is off unless the
# repository's variable CI_CHECKS is `on`. The browser suite runs here only
# (README, "The browser suite").
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"

# Each Node this package supports, with fnm. The installed packages are Node 22's.
on() { v=$1; shift; fnm exec --using="$v" "$@"; }
for v in 20 22 24; do
  on "$v" node -v >/dev/null || { echo "Node $v is missing: fnm install $v" >&2; exit 2; }
done

on 22 npm ci --no-audit --no-fund
echo "known vulnerabilities, from high up"
on 22 npm audit --audit-level=high
for v in 20 22 24; do
  echo "Node $v"
  on "$v" npm run typecheck
  on "$v" npm test
done
on 22 npm run check:fixtures
on 22 npm run check:package

# Not in Firefox: Playwright 1.56's does not open on macOS 27. It comes back
# with a newer Playwright; `npm run e2e:node` still runs the three.
echo "the screens, in Chromium and WebKit"
on 22 npx playwright install chromium webkit
on 22 npm run e2e:node -- --project chromium --project webkit --max-failures=1
on 22 npm run ssr:smoke
# It has no lockfile in git: what ssr:smoke just installed is what is looked at.
(cd examples/next-acme && on 22 npm audit --package-lock-only --audit-level=high)

# The same tests on React 18; the lockfile's packages come back after.
trap 'on 22 npm ci --no-audit --no-fund >/dev/null' EXIT
echo "React 18"
on 22 npm install --no-save --no-audit --no-fund react@18.3.1 react-dom@18.3.1
on 22 npm test
