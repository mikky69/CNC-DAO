#!/usr/bin/env node
// Copies Anchor-generated IDLs + TS types from target/ (gitignored) into lib/solana/idl (committed),
// so the frontend, server and indexer build from a fresh checkout. Run after `anchor build`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "lib/solana/idl");
mkdirSync(out, { recursive: true });
for (const p of ["naturre", "naturre_clan"]) {
  for (const [src, dst] of [[`target/idl/${p}.json`, `${p}.json`], [`target/types/${p}.ts`, `${p}.ts`]]) {
    const s = path.join(root, src);
    if (!existsSync(s)) { console.error(`missing ${src} — run anchor build first`); process.exit(1); }
    copyFileSync(s, path.join(out, dst));
  }
}
console.log("IDLs synced to lib/solana/idl");
