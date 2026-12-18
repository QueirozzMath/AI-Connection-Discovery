#!/usr/bin/env bash
# Run on macOS/Linux, from any directory. Never merges or modifies the Site.
set -euo pipefail
if [[ $# -lt 1 || $# -gt 3 ]]; then
  echo "Usage: bash tools/knowledge-engine/grow-milestone.sh DATA_DIR [5000000|10000000|full] [edition]" >&2
  exit 2
fi
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET="${2:-5000000}"
EDITION="${3:-2026}"
if [[ "$TARGET" == full ]]; then
  : "${SKE_DISK_BUDGET_GIB:?Set an explicitly measured disk budget for the complete baseline}"
  GOAL=(--complete-baseline)
else
  if ! [[ "$TARGET" =~ ^[1-9][0-9]*$ ]]; then echo "Invalid record target" >&2; exit 2; fi
  GOAL=(--target-records "$TARGET")
fi
mkdir -p "$1"
export SKE_DATA_DIR="$(cd "$1" && pwd)"
export SKE_SCALE_MEMORY="${SKE_SCALE_MEMORY:-1GB}"
export SKE_SCALE_TEMP_LIMIT="${SKE_SCALE_TEMP_LIMIT:-2GB}"
export SKE_INDEX_MEMORY="${SKE_INDEX_MEMORY:-1GB}"
export SKE_INDEX_TEMP_LIMIT="${SKE_INDEX_TEMP_LIMIT:-4GB}"
export SKE_THREADS="${SKE_THREADS:-1}"
export SKE_CPU_LIMIT="${SKE_CPU_LIMIT:-1}"
BUDGET="${SKE_DISK_BUDGET_GIB:-40}"
RESERVE="${SKE_FREE_RESERVE_GIB:-15}"
HEADROOM="${SKE_BATCH_HEADROOM_GIB:-3}"
export SKE_INDEX_FREE_RESERVE_GIB="$RESERVE"
export SKE_INDEX_HEADROOM_GIB="${SKE_INDEX_HEADROOM_GIB:-1}"
FILES="${SKE_SESSION_FILES:-200}"
MINUTES="${SKE_SESSION_MINUTES:-120}"
PREFETCH=()
if [[ "${SKE_PREFETCH:-0}" == 1 ]]; then PREFETCH=(--prefetch); fi
if [[ "${SKE_STAGE_WORKERS:-0}" != 0 ]]; then
  if [[ "${SKE_PREFETCH:-0}" == 1 ]]; then echo "Choose prefetch OR staged workers." >&2; exit 2; fi
  PREFETCH=(--stage-workers "$SKE_STAGE_WORKERS")
fi
COMPOSE=(docker compose -f "$REPO_ROOT/compose.knowledge-engine.yml")
echo "Data directory: $SKE_DATA_DIR; target: $TARGET; edition: $EDITION; budget: $BUDGET GiB"
# Do not stop an existing service silently: a lock failure means close the API
# connected to this data directory first. Keep the previous corpus in its own root.
"${COMPOSE[@]}" --profile scale --profile index build scale index
"${COMPOSE[@]}" --profile scale run --rm scale --edition "$EDITION" "${GOAL[@]}" \
  --max-files "$FILES" --max-minutes "$MINUTES" --disk-budget-gib "$BUDGET" \
  --free-reserve-gib "$RESERVE" --batch-headroom-gib "$HEADROOM" ${PREFETCH[@]+"${PREFETCH[@]}"}
# Do not rebuild an obsolete index after each partial import. Exit cleanly at a
# checkpoint when the session/disk limit was reached; the same command resumes.
if ! "${COMPOSE[@]}" --profile scale run --rm --entrypoint python scale -c \
  'import json,sys; s=json.load(open("/data/scale-status.json")); print("Committed:",s["records"],"Goal:",s["goalReached"],"Stop:",s["reason"]); sys.exit(0 if s["goalReached"] else 3)'; then
  echo "Milestone not reached. Inspect scale-status.json; resume after checking disk/time limits. Index not rebuilt." >&2
  exit 3
fi
"${COMPOSE[@]}" --profile index run --rm index --disk-budget-gb "$BUDGET"
"${COMPOSE[@]}" --profile scale run --rm --entrypoint python scale -m pipeline.knowledge_engine.scale_gate \
  --root /data "${GOAL[@]}" --strict --out /data/scale-gate.json
echo "Milestone and sealed-index audit passed. See $SKE_DATA_DIR/scale-gate.json"
