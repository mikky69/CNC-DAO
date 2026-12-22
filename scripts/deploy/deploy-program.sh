#!/usr/bin/env bash
# Guarded Naturre program deployment. Localnet or Devnet ONLY.
#
#   scripts/deploy/deploy-program.sh <localnet|devnet> <naturre|naturre_clan> [--yes]
#
# Env:
#   NATURRE_DEPLOYER_KEYPAIR  path to the deployer/upgrade-authority keypair (required for devnet)
#   DEVNET_RPC_URL            optional devnet RPC (genesis hash is verified)
#
# Safety:
#  - Never reads the Solana CLI's selected cluster; every command passes --url.
#  - Refuses mainnet unconditionally (this phase), and any RPC whose genesis hash
#    is not the expected cluster's.
#  - Refuses if the program keypair, declare_id! and IDL address disagree.
#  - Prints cluster, RPC, program, program ID, deployer, binary size, rent and
#    balance before deploying. Never prints secret keys.
#  - Keeps the upgrade authority (= deployer). Never passes --final.
set -euo pipefail
cd "$(dirname "$0")/../.."

CLUSTER="${1:-}"; PROGRAM="${2:-}"; CONFIRM="${3:-}"
DEVNET_GENESIS="EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
MAINNET_GENESIS="5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"

die() { echo "REFUSED: $*" >&2; exit 1; }

case "$PROGRAM" in naturre|naturre_clan) ;; *) die "program must be naturre or naturre_clan" ;; esac
case "$CLUSTER" in
  localnet) RPC="http://127.0.0.1:8899"; KEYPAIR="${NATURRE_DEPLOYER_KEYPAIR:-$HOME/.config/solana/id.json}" ;;
  devnet)   RPC="${DEVNET_RPC_URL:-https://api.devnet.solana.com}"
            KEYPAIR="${NATURRE_DEPLOYER_KEYPAIR:-}"; [ -n "$KEYPAIR" ] || die "set NATURRE_DEPLOYER_KEYPAIR to a dedicated devnet keypair" ;;
  mainnet|mainnet-beta) die "mainnet deployment is blocked in this phase (docs/mainnet-prerequisites.md)" ;;
  *) die "cluster must be explicitly 'localnet' or 'devnet' (got '${CLUSTER}')" ;;
esac
case "$RPC" in *mainnet*) die "RPC URL looks like mainnet: $RPC" ;; esac
[ -f "$KEYPAIR" ] || die "deployer keypair not found: $KEYPAIR"

GENESIS=$(curl -s -m 20 "$RPC" -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}' | sed -n 's/.*"result":"\([^"]*\)".*/\1/p')
[ -n "$GENESIS" ] || die "could not read genesis hash from $RPC"
[ "$GENESIS" != "$MAINNET_GENESIS" ] || die "RPC $RPC is MAINNET"
if [ "$CLUSTER" = devnet ] && [ "$GENESIS" != "$DEVNET_GENESIS" ]; then die "RPC $RPC is not devnet (genesis $GENESIS)"; fi

SO="target/deploy/${PROGRAM}.so"; PKP="target/deploy/${PROGRAM}-keypair.json"; IDL="lib/solana/idl/${PROGRAM}.json"
[ -f "$SO" ] && [ -f "$PKP" ] || die "build artifacts missing ($SO / $PKP): run anchor build"
PID=$(solana-keygen pubkey "$PKP")
DECLARED=$(sed -n 's/^declare_id!("\([^"]*\)").*/\1/p' "programs/${PROGRAM}/src/lib.rs")
IDLADDR=$(node -p "require('./$IDL').address")
[ "$PID" = "$DECLARED" ] || die "program keypair $PID != declare_id! $DECLARED"
[ "$PID" = "$IDLADDR" ] || die "program keypair $PID != IDL address $IDLADDR (run npm run sync-idl)"

DEPLOYER=$(solana-keygen pubkey "$KEYPAIR")
SIZE=$(stat -c %s "$SO")
RENT_PROGRAMDATA=$(solana rent $((SIZE + 45)) --url "$RPC" --lamports | awk '/Rent-exempt/{print $3}')
RENT_PROGRAM=$(solana rent 36 --url "$RPC" --lamports | awk '/Rent-exempt/{print $3}')
RENT_BUFFER=$(solana rent $((SIZE + 37)) --url "$RPC" --lamports | awk '/Rent-exempt/{print $3}')
BAL=$(solana balance "$DEPLOYER" --url "$RPC" --lamports | awk '{print $1}')
EXISTING=$(solana program show "$PID" --url "$RPC" 2>/dev/null | awk -F': *' '/Authority/{print $2}' || true)
# First deploy: buffer (temporary, refunded when it becomes programdata) + programdata + program account.
NEED=$(( RENT_BUFFER + RENT_PROGRAMDATA + RENT_PROGRAM + 5000000 ))
sol() { awk -v l="$1" 'BEGIN{printf "%.9f SOL", l/1e9}'; }

echo "──────── Naturre deployment preflight ────────"
echo " cluster            : $CLUSTER (genesis $GENESIS)"
echo " rpc                : $RPC"
echo " program            : $PROGRAM"
echo " program id         : $PID"
echo " deployer/authority : $DEPLOYER"
echo " binary             : $SO ($SIZE bytes, sha256 $(sha256sum "$SO" | cut -c1-16)…)"
echo " programdata rent   : $(sol "$RENT_PROGRAMDATA") (locked while deployed)"
echo " program acct rent  : $(sol "$RENT_PROGRAM")"
echo " buffer rent        : $(sol "$RENT_BUFFER") (temporary during deploy)"
echo " peak funding need  : $(sol "$NEED") (incl. ~0.005 SOL fees)"
echo " deployer balance   : $(sol "$BAL")"
echo " existing authority : ${EXISTING:-<not deployed>}"
echo "──────────────────────────────────────────────"

if [ -n "$EXISTING" ] && [ "$EXISTING" != "$DEPLOYER" ]; then die "program exists with a different upgrade authority ($EXISTING)"; fi
[ "$BAL" -ge "$NEED" ] || die "insufficient balance: need $(sol "$NEED"), have $(sol "$BAL")"
[ "$CONFIRM" = "--yes" ] || die "dry run only; re-run with --yes to deploy"

solana program deploy "$SO" --url "$RPC" --keypair "$KEYPAIR" --program-id "$PKP" --upgrade-authority "$KEYPAIR" \
  --commitment finalized --max-sign-attempts 50 --with-compute-unit-price 1000
solana program show "$PID" --url "$RPC"
