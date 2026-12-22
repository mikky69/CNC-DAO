#!/usr/bin/env bash
# Starts/stops the local QA stack, detached (survives the launching shell):
#   solana-test-validator (+ Metaplex Core), IPFS (kubo), Convex local backend.
#   scripts/qa/local-stack.sh start [--reset] | stop | status
set -uo pipefail
cd "$(dirname "$0")/../.."
T="${NATURRE_TOOLS:-$HOME/.local/share/naturre-tools}"
RUN="$T/run"; mkdir -p "$RUN"
export IPFS_PATH="$T/ipfs-repo"
start() {
  local reset=""; [ "${1:-}" = "--reset" ] && reset="--reset"
  if ! curl -s -m 2 http://127.0.0.1:8899 -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q ok; then
    setsid nohup solana-test-validator $reset --quiet --ledger "$T/ledger-localnet" --limit-ledger-size 50000000 \
      --bpf-program CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d tests/fixtures/programs/mpl_core.so \
      > "$RUN/validator.log" 2>&1 < /dev/null & echo $! > "$RUN/validator.pid"
  fi
  if ! curl -s -m 2 -X POST http://127.0.0.1:5001/api/v0/version | grep -q Version; then
    setsid nohup "$T/kubo/ipfs" daemon --enable-gc=false > "$RUN/ipfs.log" 2>&1 < /dev/null & echo $! > "$RUN/ipfs.pid"
  fi
  if ! curl -s -m 2 http://127.0.0.1:3210/version >/dev/null; then
    CONVEX_AGENT_MODE=anonymous NODE_OPTIONS="--dns-result-order=ipv4first" setsid nohup npx convex dev --typecheck disable --tail-logs always > "$RUN/convex.log" 2>&1 < /dev/null & echo $! > "$RUN/convex.pid"
  fi
  for i in $(seq 1 60); do
    v=$(curl -s -m 2 http://127.0.0.1:8899 -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -c ok)
    p=$(curl -s -m 2 -X POST http://127.0.0.1:5001/api/v0/version | grep -c Version)
    c=$(curl -s -m 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:3210/version)
    [ "$v" = 1 ] && [ "$p" = 1 ] && [ "$c" = 200 ] && { echo "stack up (validator, ipfs, convex)"; return 0; }
    sleep 2
  done
  echo "stack not fully up: validator=$v ipfs=$p convex=$c (logs in $RUN)"; return 1
}
stop() { for s in convex ipfs validator; do [ -f "$RUN/$s.pid" ] && kill -- -"$(cat "$RUN/$s.pid")" 2>/dev/null; rm -f "$RUN/$s.pid"; done; echo stopped; }
app() {
  # Rebuild and (re)start the production Next.js server on :3000.
  npx next build > "$RUN/build.log" 2>&1 || { echo "build failed (see $RUN/build.log)"; return 1; }
  local pid; pid=$(ss -ltnp 2>/dev/null | grep ':3000 ' | grep -oE 'pid=[0-9]+' | cut -d= -f2 | head -1)
  [ -n "$pid" ] && kill "$pid" && sleep 2
  setsid nohup npx next start -p 3000 > "$RUN/next.log" 2>&1 < /dev/null & echo $! > "$RUN/next.pid"
  for i in $(seq 1 30); do curl -s -o /dev/null http://localhost:3000/ && { echo "app up on :3000"; return 0; }; sleep 1; done
  echo "app failed to start (see $RUN/next.log)"; return 1
}
case "${1:-}" in app) app ;; start) start "${2:-}" ;; stop) stop ;; status) ls "$RUN"/*.pid 2>/dev/null ;; *) echo "usage: $0 start [--reset]|app|stop|status"; exit 1 ;; esac
