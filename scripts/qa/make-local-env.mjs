// Appends locally generated secrets to .env.local (gitignored, chmod 600) for a
// localnet/devnet QA run. Never prints secret values. Existing keys are kept.
//   node scripts/qa/make-local-env.mjs <localnet|devnet> <mint-authority-keypair.json>
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs"
import { randomBytes } from "node:crypto"
const [cluster, authorityPath] = process.argv.slice(2)
if (!["localnet", "devnet"].includes(cluster)) throw new Error("cluster must be localnet or devnet")
const file = ".env.local"
const cur = existsSync(file) ? readFileSync(file, "utf8") : ""
const has = (k) => new RegExp(`^${k}=.+`, "m").test(cur)
const set = (k, v) => {
  const re = new RegExp(`^${k}=.*$`, "m")
  out = re.test(out) ? out.replace(re, `${k}=${v}`) : out + `\n${k}=${v}`
}
let out = cur
const rnd = () => randomBytes(32).toString("hex")
for (const k of ["NATURRE_SERVER_SECRET", "ASSET_SEED_SECRET", "NEXTAUTH_SECRET"]) if (!has(k)) set(k, rnd())
set("NEXT_PUBLIC_SOLANA_CLUSTER", cluster)
set("NEXT_PUBLIC_SOLANA_RPC_URL", cluster === "localnet" ? "http://127.0.0.1:8899" : "https://api.devnet.solana.com")
set("NATURRE_APP_DOMAIN", "localhost:3000")
set("NEXTAUTH_URL", "http://localhost:3000")
set("MINT_AUTHORITY_SECRET_KEY", JSON.stringify(JSON.parse(readFileSync(authorityPath, "utf8"))))
set("IPFS_PROVIDER", "kubo")
set("KUBO_API_URL", "http://127.0.0.1:5001")
set("CLAN_ART_REVIEW_REQUIRED", "true")
writeFileSync(file, out.trim() + "\n")
chmodSync(file, 0o600)
console.log("updated .env.local keys:", out.split("\n").filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => l.split("=")[0]).join(", "))
