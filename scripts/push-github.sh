#!/usr/bin/env bash
# Universal, project-agnostic GitHub push helper for AI Studio & local workspaces.
#
# Copy this script (scripts/push-github.sh) + github_token.local.txt into ANY git repo
# (with or without git submodules, any branch name: main/dev/feature).
#
# Usage:
#   bash scripts/push-github.sh             # Verify token & secrets, push ahead submodules + main, print summary
#   bash scripts/push-github.sh --status    # Fast pre-commit inspection (token, safe.directory, author, statuses)
#   bash scripts/push-github.sh --dry-run   # Run all checks without pushing
#   bash scripts/push-github.sh --skip-submodule <path>  # Skip pushing a specific submodule (repeatable)
#
# Optional env vars:
#   TOKEN_FILE=github_token.local.txt       # Override token filename (relative to repo root)
#   PUSH_REMOTE=origin                      # Override git remote name (default: origin)
#   PUSH_SKIP_SUBMODULES="sub1 sub2"        # Space-separated submodule paths to skip

set -euo pipefail
set +x

TOKEN_FILE="${TOKEN_FILE:-github_token.local.txt}"
PUSH_REMOTE="${PUSH_REMOTE:-origin}"
MODE="push"
SKIP_SUBMODULES=()

if [[ -n "${PUSH_SKIP_SUBMODULES:-}" ]]; then
  # shellcheck disable=SC2206
  SKIP_SUBMODULES+=(${PUSH_SKIP_SUBMODULES})
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --status)
      MODE="status"
      shift
      ;;
    --dry-run)
      MODE="dry-run"
      shift
      ;;
    --skip-submodule)
      if [[ $# -lt 2 ]]; then
        echo "ERROR: --skip-submodule requires a path argument" >&2
        exit 1
      fi
      SKIP_SUBMODULES+=("$2")
      shift 2
      ;;
    -h|--help)
      sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

# 1. Resolve repo root safely (handles container UID ownership mismatch)
WORK_DIR="$(pwd)"
git config --global --add safe.directory "$WORK_DIR" >/dev/null 2>&1 || true
REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [[ -z "$REPO_ROOT" ]]; then
  echo "ERROR: Not inside a git repository ($WORK_DIR)" >&2
  exit 1
fi
cd "$REPO_ROOT"
git config --global --add safe.directory "$REPO_ROOT" >/dev/null 2>&1 || true

# 2. Ensure token file is locally excluded in .git/info/exclude (never edits .gitignore)
EXCLUDE_FILE="$(git rev-parse --git-path info/exclude)"
mkdir -p "$(dirname "$EXCLUDE_FILE")"
touch "$EXCLUDE_FILE"
if ! grep -qxF "$TOKEN_FILE" "$EXCLUDE_FILE" 2>/dev/null; then
  printf '%s\n' "$TOKEN_FILE" >> "$EXCLUDE_FILE"
fi

# 3. Safely read GITHUB_SECRET without executing arbitrary code or echoing the value
read_token() {
  local file="$1"
  local raw=""
  [[ -f "$file" ]] || return 1
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    # Skip blank lines and comments
    [[ -z "${line//[[:space:]]/}" || "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?GITHUB_SECRET[[:space:]]*=[[:space:]]*(.*)$ ]]; then
      raw="${BASH_REMATCH[2]}"
      break
    elif [[ -z "$raw" && "$line" != *=* ]]; then
      # Also accept a bare single-line token file
      raw="$line"
      break
    fi
  done < "$file"
  # Trim surrounding whitespace and optional single/double quotes
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"
  raw="${raw#\"}"
  raw="${raw%\"}"
  raw="${raw#\'}"
  raw="${raw%\'}"
  [[ -n "$raw" ]] || return 1
  GITHUB_SECRET="$raw"
  return 0
}

GITHUB_SECRET=""
TOKEN_STATUS="NEED_TOKEN"
if read_token "$REPO_ROOT/$TOKEN_FILE"; then
  TOKEN_STATUS="READY"
elif command -v gh >/dev/null 2>&1 && gh_tok="$(gh auth token 2>/dev/null || true)" && [[ -n "$gh_tok" ]]; then
  GITHUB_SECRET="$gh_tok"
  TOKEN_STATUS="READY"
fi

# Register safe.directory for all submodules (if any)
SUBMODULE_PATHS=()
if [[ -f "$REPO_ROOT/.gitmodules" ]]; then
  while IFS= read -r sm_path; do
    [[ -n "$sm_path" ]] || continue
    if [[ -e "$REPO_ROOT/$sm_path/.git" ]]; then
      git config --global --add safe.directory "$REPO_ROOT/$sm_path" >/dev/null 2>&1 || true
      SUBMODULE_PATHS+=("$sm_path")
    fi
  done < <(git config --file "$REPO_ROOT/.gitmodules" --get-regexp '^submodule\..*\.path$' 2>/dev/null | sed -E 's/^submodule\..*\.path[[:space:]]+//')
fi

is_skipped_submodule() {
  local candidate="$1"
  local s
  for s in "${SKIP_SUBMODULES[@]:-}"; do
    [[ "$s" == "$candidate" ]] && return 0
  done
  return 1
}

get_repo_branch() {
  local dir="$1"
  local sm_path="${2:-}"
  local br
  br="$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null || true)"
  if [[ -n "$br" ]]; then
    printf '%s' "$br"
    return 0
  fi
  # Detached HEAD fallback: check .gitmodules branch setting if submodule
  if [[ -n "$sm_path" && -f "$REPO_ROOT/.gitmodules" ]]; then
    local sm_name
    sm_name="$(git config --file "$REPO_ROOT/.gitmodules" --get-regexp '^submodule\..*\.path$' 2>/dev/null | awk -v p="$sm_path" '{key=$1; $1=""; sub(/^[[:space:]]+/,""); if ($0==p) {sub(/^submodule\./,"",key); sub(/\.path$/,"",key); print key; exit}}')"
    if [[ -n "$sm_name" ]]; then
      br="$(git config --file "$REPO_ROOT/.gitmodules" --get "submodule.${sm_name}.branch" 2>/dev/null || true)"
      if [[ -n "$br" && "$br" != "." ]]; then
        printf '%s' "$br"
        return 0
      fi
    fi
  fi
  # Fallback to origin/HEAD symbolic ref
  br="$(git -C "$dir" symbolic-ref --short -q "refs/remotes/${PUSH_REMOTE}/HEAD" 2>/dev/null | sed "s#^${PUSH_REMOTE}/##" || true)"
  printf '%s' "$br"
}

get_base_ref() {
  local dir="$1"
  local branch="$2"
  local sm_path="${3:-}"

  if git -C "$dir" rev-parse --verify "${PUSH_REMOTE}/${branch}" >/dev/null 2>&1; then
    printf '%s' "${PUSH_REMOTE}/${branch}"
    return 0
  fi

  # For submodules lacking a local refs/remotes/<remote>/<branch> ref (e.g. shallow/detached clones),
  # compare against the gitlink commit already pinned on the parent's remote branch.
  if [[ -n "$sm_path" && -n "${MAIN_BRANCH:-}" ]]; then
    local remote_gitlink
    remote_gitlink="$(git -C "$REPO_ROOT" rev-parse "${PUSH_REMOTE}/${MAIN_BRANCH}:${sm_path}" 2>/dev/null || true)"
    if [[ -n "$remote_gitlink" ]]; then
      printf '%s' "$remote_gitlink"
      return 0
    fi
  fi

  return 1
}

get_ahead_count() {
  local dir="$1"
  local branch="$2"
  local sm_path="${3:-}"
  local base_ref=""

  if base_ref="$(get_base_ref "$dir" "$branch" "$sm_path")"; then
    local head_sha
    head_sha="$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)"
    if [[ -n "$head_sha" && "$head_sha" == "$base_ref" ]]; then
      echo "0"
      return 0
    fi
    if git -C "$dir" cat-file -e "${base_ref}^{commit}" 2>/dev/null; then
      git -C "$dir" rev-list --count "${base_ref}..HEAD" 2>/dev/null || echo "0"
      return 0
    fi
  fi

  # Remote branch/gitlink does not exist yet -> push all reachable commits
  git -C "$dir" rev-list --count HEAD 2>/dev/null || echo "0"
}

check_config_clean() {
  local dir="$1"
  local label="$2"
  local git_dir
  git_dir="$(git -C "$dir" rev-parse --git-dir)"
  [[ "$git_dir" = /* ]] || git_dir="$dir/$git_dir"

  if [[ -f "$git_dir/config" ]] && grep -qE 'ghp_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+' "$git_dir/config" 2>/dev/null; then
    echo "ERROR: Secret token detected in $label git config ($git_dir/config). Aborting." >&2
    exit 1
  fi
}

check_unpushed_commits_clean() {
  local dir="$1"
  local branch="$2"
  local label="$3"
  local sm_path="${4:-}"

  local range="HEAD"
  local base_ref=""
  if base_ref="$(get_base_ref "$dir" "$branch" "$sm_path")" && git -C "$dir" cat-file -e "${base_ref}^{commit}" 2>/dev/null; then
    range="${base_ref}..HEAD"
  fi

  local commit_count
  commit_count="$(git -C "$dir" rev-list --count "$range" 2>/dev/null || echo "0")"
  if [[ "$commit_count" -gt 0 ]]; then
    # Avoid grep -qE under pipefail: closing the pipe early on diffs >64KB causes git log SIGPIPE (141) -> false negative
    if git -C "$dir" log -p "$range" | grep -E 'ghp_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}' >/dev/null; then
      echo "ERROR: Secret token pattern detected in unpushed commits of $label ($range). Aborting." >&2
      exit 1
    fi
  fi
}

push_repo() {
  local dir="$1"
  local branch="$2"
  local label="$3"
  local sm_path="${4:-}"
  local ahead
  ahead="$(get_ahead_count "$dir" "$branch" "$sm_path")"

  if [[ "$ahead" -eq 0 ]]; then
    echo "SKIP: $label ($branch) is already up to date with ${PUSH_REMOTE}/${branch}"
    return 0
  fi

  check_unpushed_commits_clean "$dir" "$branch" "$label" "$sm_path"

  if [[ "$MODE" == "dry-run" ]]; then
    echo "DRY-RUN: Would push $label ($ahead commit(s) -> ${PUSH_REMOTE}/${branch})"
    return 0
  fi

  echo "PUSH: $label ($ahead commit(s) -> ${PUSH_REMOTE}/${branch})"
  GIT_TERMINAL_PROMPT=0 git -C "$dir" \
    -c credential.helper= \
    -c "url.https://x-access-token:${GITHUB_SECRET}@github.com/.insteadOf=https://github.com/" \
    -c "url.https://x-access-token:${GITHUB_SECRET}@github.com/.insteadOf=git@github.com:" \
    push -u --follow-tags "$PUSH_REMOTE" "HEAD:${branch}"
}

# --status mode: fast pre-commit overview in 1 tool call
if [[ "$MODE" == "status" ]]; then
  echo "TOKEN_STATUS=$TOKEN_STATUS"
  if [[ "$TOKEN_STATUS" == "NEED_TOKEN" ]]; then
    if [[ ! -f "$REPO_ROOT/$TOKEN_FILE" ]]; then
      printf 'GITHUB_SECRET=\n' > "$REPO_ROOT/$TOKEN_FILE"
    fi
    echo "NEED_TOKEN: Paste your token into $TOKEN_FILE and re-run."
  fi
  echo "REPO_ROOT=$REPO_ROOT"
  echo "AUTHOR_NAME=$(git log -1 --format='%an' 2>/dev/null || echo '')"
  echo "AUTHOR_EMAIL=$(git log -1 --format='%ae' 2>/dev/null || echo '')"
  echo "MAIN_BRANCH=$(get_repo_branch "$REPO_ROOT")"
  echo "=== MAIN STATUS ==="
  git status -sb
  if [[ ${#SUBMODULE_PATHS[@]} -gt 0 ]]; then
    echo "=== SUBMODULES ==="
    for sm in "${SUBMODULE_PATHS[@]}"; do
      sm_br="$(get_repo_branch "$REPO_ROOT/$sm" "$sm")"
      echo "--- $sm (branch: ${sm_br:-detached}) ---"
      git -C "$REPO_ROOT/$sm" status -sb
    done
  fi
  exit 0
fi

# Require token for push / dry-run
if [[ "$TOKEN_STATUS" != "READY" ]]; then
  if [[ ! -f "$REPO_ROOT/$TOKEN_FILE" ]]; then
    printf 'GITHUB_SECRET=\n' > "$REPO_ROOT/$TOKEN_FILE"
  fi
  echo "NEED_TOKEN: Paste your GitHub token into $TOKEN_FILE (format: GITHUB_SECRET=...) and re-run."
  exit 2
fi

# Fail if token file is ever tracked in git index
if git ls-files --error-unmatch "$TOKEN_FILE" >/dev/null 2>&1; then
  echo "ERROR: $TOKEN_FILE is tracked by git! Run 'git rm --cached $TOKEN_FILE' first. Aborting." >&2
  exit 1
fi

# Unconditional secret hygiene checks on git config & .gitmodules
check_config_clean "$REPO_ROOT" "main"
if [[ -f "$REPO_ROOT/.gitmodules" ]] && grep -qE 'ghp_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+' "$REPO_ROOT/.gitmodules" 2>/dev/null; then
  echo "ERROR: Secret token detected in .gitmodules. Aborting." >&2
  exit 1
fi

# Resolve main branch upfront so submodule fallback can inspect origin/<MAIN_BRANCH>:<sm>
MAIN_BRANCH="$(get_repo_branch "$REPO_ROOT")"
if [[ -z "$MAIN_BRANCH" ]]; then
  echo "ERROR: Main repository is in detached HEAD with no target branch. Checkout a branch first." >&2
  exit 1
fi

# 4. Push ahead submodules FIRST
for sm in "${SUBMODULE_PATHS[@]:-}"; do
  [[ -n "$sm" ]] || continue
  check_config_clean "$REPO_ROOT/$sm" "submodule:$sm"
  if is_skipped_submodule "$sm"; then
    echo "SKIP: Submodule $sm excluded via --skip-submodule"
    continue
  fi
  sm_branch="$(get_repo_branch "$REPO_ROOT/$sm" "$sm")"
  if [[ -z "$sm_branch" ]]; then
    echo "ERROR: Submodule $sm is in detached HEAD with no configured branch. Checkout a branch first." >&2
    exit 1
  fi
  push_repo "$REPO_ROOT/$sm" "$sm_branch" "submodule:$sm" "$sm"
done

# 5. Push main repository
push_repo "$REPO_ROOT" "$MAIN_BRANCH" "main"

# 6. Concise final verification
echo "=== VERIFY ==="
for sm in "${SUBMODULE_PATHS[@]:-}"; do
  [[ -n "$sm" ]] || continue
  echo "--- submodule:$sm ---"
  git -C "$REPO_ROOT/$sm" log -n 2 --oneline
  git -C "$REPO_ROOT/$sm" status -sb
done
echo "--- main ---"
git log -n 2 --oneline
git status -sb
if [[ ${#SUBMODULE_PATHS[@]} -gt 0 ]]; then
  git submodule status --recursive
fi
git check-ignore -v "$TOKEN_FILE"
echo "CONFIG_SECRET_CHECK=CLEAN"
