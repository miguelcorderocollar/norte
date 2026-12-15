#!/usr/bin/env bash
# Norte health check: last 24 hours of Worker and D1 use, read only.
#
# Uses the `cf` CLI with its existing login. No tokens, no new secrets.
# Run it after each deploy and at session start.
#
# Thresholds (any one prints "Needs attention" and exits 2):
#   - error rate above 1% (invocations that failed, or HTTP 5xx)
#   - any invocation that exceeded CPU or resources
#   CPU p99 above 10 ms (free plan limit per request) is only a note: sign-ins and AI calls run longer, and the
#   free plan hasn't cut any off. A cut-off request shows as "exceeded", which is a problem (#83, 2026-12-15).
#   - D1 rows read above 4,500,000 (free limit 5M a day)
#   - D1 rows written above 90,000 (free limit 100k a day)
# Exit codes: 0 fine, 2 needs attention, 1 the check itself failed.
#
# Overrides: WORKER (default norte), D1_NAME (default norte),
#            CF_ACCOUNT_ID (default: first account of the cf login).
set -uo pipefail

WORKER="${WORKER:-norte}"
D1_NAME="${D1_NAME:-norte}"
CPU_LIMIT_US=10000
ERR_RATE_MAX=1        # percent
READS_MAX=4500000
WRITES_MAX=90000

command -v cf >/dev/null || { echo "health: cf CLI not found" >&2; exit 1; }
command -v jq >/dev/null || { echo "health: jq not found" >&2; exit 1; }

ACCOUNT="${CF_ACCOUNT_ID:-$(cf auth whoami 2>/dev/null | jq -r '.accounts[0].id // empty')}"
[ -n "$ACCOUNT" ] || { echo "health: no Cloudflare login (run: cf auth login)" >&2; exit 1; }

SINCE=$(date -u -d '24 hours ago' +%FT%TZ)
UNTIL=$(date -u +%FT%TZ)

sql() {
  cf sql query "$1 FORMAT JSON" --scope-account "$ACCOUNT" \
    --time-since "$SINCE" --time-until "$UNTIL" 2>/dev/null | jq -c '.data'
}

W='FROM events.workersInvocations WHERE scriptName='"'$WORKER'"
STATUS=$(sql "SELECT status, sum(sampleInterval) AS n $W GROUP BY status") || true
HTTP=$(sql "SELECT sumIf(sampleInterval, httpResponseStatus >= 500) AS e5xx $W") || true
CPU=$(sql "SELECT sum(sampleInterval) AS n,
  quantileWeighted(0.5, cpuTimeUs, sampleInterval) AS p50,
  quantileWeighted(0.99, cpuTimeUs, sampleInterval) AS p99,
  sumIf(sampleInterval, cpuTimeUs > $CPU_LIMIT_US) AS over $W") || true
D1=$(cf d1 insights databases --database-name "$D1_NAME" --exact 2>/dev/null | sed -n '/^\[/,$p' | jq -c '.[0] // {}') || true

if [ -z "$CPU" ] || [ "$CPU" = "null" ] || [ -z "$STATUS" ] || [ -z "$D1" ]; then
  echo "health: could not read analytics (is cf logged in with analytics access?)" >&2
  exit 1
fi

num() { jq -r "$1 // 0" <<<"$2" | awk '{printf "%d", $1}'; }
REQ=$(num '.[0].n | tonumber' "$CPU")
OVER=$(num '.[0].over | tonumber' "$CPU")
P50=$(num '.[0].p50' "$CPU")
P99=$(num '.[0].p99' "$CPU")
E5XX=$(num '.[0].e5xx | tonumber' "$HTTP")
# Failed = status is neither success nor a client hang-up, e.g. exception, exceededCpu.
BAD=$(jq -r '[.[] | select(.status != "success" and .status != "clientDisconnected") | .n|tonumber] | add // 0' <<<"$STATUS" | awk '{printf "%d",$1}')
EXC=$(jq -r '[.[] | select(.status | test("exceeded"; "i")) | .n|tonumber] | add // 0' <<<"$STATUS" | awk '{printf "%d",$1}')
ERRS=$(( BAD > E5XX ? BAD : E5XX ))
READ=$(num '.rows_read' "$D1")
WROTE=$(num '.rows_written' "$D1")
QRY=$(num '.queries' "$D1")

RATE=$(awk -v e="$ERRS" -v r="$REQ" 'BEGIN{ if (r>0) printf "%.2f", 100*e/r; else print "0.00" }')
ms() { awk -v u="$1" 'BEGIN{printf "%.1f", u/1000}'; }

echo "Norte health, last 24 hours (to $UNTIL)"
echo "Worker '$WORKER'"
echo "  requests:      $REQ"
echo "  errors:        $ERRS ($RATE%)"
echo "  CPU p50 / p99: $(ms "$P50") ms / $(ms "$P99") ms (limit $(ms $CPU_LIMIT_US) ms)"
echo "  over $(ms $CPU_LIMIT_US) ms:    $OVER requests"
echo "  exceeded CPU/resources: $EXC"
echo "D1 '$D1_NAME'"
echo "  rows read:     $READ (free limit 5,000,000/day)"
echo "  rows written:  $WROTE (free limit 100,000/day)"
echo "  queries:       $QRY"

PROBLEMS=()
awk -v r="$RATE" -v m="$ERR_RATE_MAX" 'BEGIN{exit !(r>m)}' && PROBLEMS+=("error rate $RATE% is above $ERR_RATE_MAX%")
[ "$EXC" -gt 0 ] && PROBLEMS+=("$EXC requests exceeded CPU or resources")
NOTES=()
[ "$P99" -gt "$CPU_LIMIT_US" ] && NOTES+=("CPU p99 $(ms "$P99") ms is above the $(ms $CPU_LIMIT_US) ms limit, but nothing was cut off")
[ "$READ" -gt "$READS_MAX" ] && PROBLEMS+=("D1 rows read $READ is near the 5M free limit")
[ "$WROTE" -gt "$WRITES_MAX" ] && PROBLEMS+=("D1 rows written $WROTE is near the 100k free limit")

if [ "${#NOTES[@]}" -gt 0 ]; then
  echo
  echo "Note:"
  printf '  - %s\n' "${NOTES[@]}"
fi

if [ "${#PROBLEMS[@]}" -gt 0 ]; then
  echo
  echo "Needs attention:"
  printf '  - %s\n' "${PROBLEMS[@]}"
  echo "Next step: create a Norte card for Miguel (only_you) with these numbers. Fix options: slim the hot path, or Workers Paid (\$5/month)."
  exit 2
fi
echo
echo "All fine."
