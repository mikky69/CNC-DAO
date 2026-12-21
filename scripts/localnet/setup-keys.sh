#!/usr/bin/env bash
# Local program keypairs live in target/deploy (gitignored). A fresh checkout gets NEW program ids:
# this script creates missing keypairs and syncs declare_id!/Anchor.toml to them (`anchor keys sync`).
# Never commit keypairs. Devnet/mainnet program keys must be generated and custodied separately.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p target/deploy
for p in naturre naturre_clan; do
  if [ ! -f "target/deploy/${p}-keypair.json" ]; then
    solana-keygen new --no-bip39-passphrase --silent -o "target/deploy/${p}-keypair.json" >/dev/null
    echo "created target/deploy/${p}-keypair.json"
  fi
  echo "$p: $(solana-keygen pubkey target/deploy/${p}-keypair.json)"
done
anchor keys sync
echo "If program ids changed, update NEXT_PUBLIC_NATURRE_PROGRAM_ID / NEXT_PUBLIC_CLAN_PROGRAM_ID in .env.local"
