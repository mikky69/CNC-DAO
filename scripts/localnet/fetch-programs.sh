#!/usr/bin/env bash
# Dumps third-party programs required by the local validator (Metaplex Core) from devnet once,
# so `anchor test` runs offline afterwards. Binaries are gitignored.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p tests/fixtures/programs
MPL_CORE=CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d
if [ ! -s tests/fixtures/programs/mpl_core.so ]; then
  echo "Dumping Metaplex Core ($MPL_CORE) from devnet..."
  solana program dump --url devnet "$MPL_CORE" tests/fixtures/programs/mpl_core.so
fi
ls -la tests/fixtures/programs
