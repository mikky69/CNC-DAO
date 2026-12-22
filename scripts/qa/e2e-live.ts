/**
 * Live end-to-end QA of the real Naturre app against a real cluster
 * (localnet or devnet). Drives the production build in Chromium with the QA
 * Wallet Standard wallet (keys stay in this Node process), records every
 * transaction the wallets sign, and saves screenshots.
 *
 *   tsx scripts/qa/e2e-live.ts <localnet|devnet> [phase...]
 *
 * Phases (default: all, in order):
 *   accounts wallets heroes clan certificate transfer lifecycle membership gallery mobile
 *
 * Test accounts are created as "<persona>+<runId>@naturre-qa.test" and are
 * clearly test data. Passwords are generated and stored only in
 * ~/.config/solana/naturre-<cluster>/qa-accounts.json (chmod 600).
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core"
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { randomBytes } from "node:crypto"
import { installQaWallet, type QaWalletControl } from "./qa-wallet"

const cluster = process.argv[2] as "localnet" | "devnet"
if (cluster !== "localnet" && cluster !== "devnet") throw new Error("cluster must be localnet or devnet")
const phasesArg = process.argv.slice(3)
const ALL = ["accounts", "wallets", "heroes", "clan", "certificate", "transfer", "lifecycle", "membership", "gallery", "mobile"]
const phases = phasesArg.length ? phasesArg : ALL

const APP = process.env.QA_APP_URL ?? "http://localhost:3000"
const RPC = cluster === "localnet" ? "http://127.0.0.1:8899" : process.env.DEVNET_RPC_URL ?? "https://api.devnet.solana.com"
const keyDir = path.join(homedir(), ".config/solana", `naturre-${cluster}`)
const outDir = path.join("artifacts", `naturre-${cluster}`)
const shotDir = path.join(outDir, "screenshots")
mkdirSync(shotDir, { recursive: true })
const connection = new Connection(RPC, "confirmed")
const load = (n: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.join(keyDir, `${n}.json`), "utf8"))))

type Persona = "admin" | "planter" | "heroA" | "heroB" | "user2"
const WALLET: Record<Persona, string> = { admin: "deployer", planter: "planter", heroA: "hero-a", heroB: "hero-b", user2: "user2" }
const NAME: Record<Persona, string> = { admin: "QA Admin", planter: "QA Planter", heroA: "QA Nature Hero A", heroB: "QA Nature Hero B", user2: "QA Member Two" }

// ── persistent QA state (test accounts + evidence) ──
const accountsFile = path.join(keyDir, "qa-accounts.json")
const stateFile = path.join(outDir, "qa-evidence.json")
type Accounts = { runId: string; users: Record<Persona, { email: string; password: string }> }
function accounts(): Accounts {
  if (existsSync(accountsFile)) return JSON.parse(readFileSync(accountsFile, "utf8"))
  const runId = new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-" + randomBytes(2).toString("hex")
  const users = Object.fromEntries(
    (Object.keys(WALLET) as Persona[]).map((p) => [p, { email: `${p.toLowerCase()}+${runId}@naturre-qa.test`, password: randomBytes(12).toString("base64url") }]),
  ) as Accounts["users"]
  const a = { runId, users }
  writeFileSync(accountsFile, JSON.stringify(a, null, 2), { mode: 0o600 })
  return a
}
const acct = accounts()
const evidence: { steps: any[]; signatures: Record<string, string[]>; screenshots: string[]; checks: any[] } = existsSync(stateFile)
  ? JSON.parse(readFileSync(stateFile, "utf8"))
  : { steps: [], signatures: {}, screenshots: [], checks: [] }
const save = () => writeFileSync(stateFile, JSON.stringify(evidence, null, 2))
const log = (msg: string, extra: Record<string, unknown> = {}) => {
  console.log(`[qa] ${msg}`, Object.keys(extra).length ? JSON.stringify(extra) : "")
  evidence.steps.push({ at: new Date().toISOString(), msg, ...extra })
  save()
}
const check = (name: string, pass: boolean, detail: unknown = "") => {
  console.log(`[check] ${pass ? "PASS" : "FAIL"} ${name} ${typeof detail === "string" ? detail : JSON.stringify(detail)}`)
  evidence.checks.push({ name, pass, detail, at: new Date().toISOString() })
  save()
  return pass
}

// ── browser personas ──
let browser: Browser
const ctxs = new Map<Persona, { ctx: BrowserContext; page: Page; wallet: QaWalletControl }>()
const consoleErrors: string[] = []

async function persona(p: Persona, mobile = false) {
  const key = (mobile ? `${p}-mobile` : p) as Persona
  if (ctxs.has(key)) return ctxs.get(key)!
  const ctx = await browser.newContext(
    mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 1000 } },
  )
  const wallet = await installQaWallet(ctx, load(WALLET[p]), cluster === "localnet" ? "solana:localnet" : "solana:devnet")
  const page = await ctx.newPage()
  page.setDefaultTimeout(60_000)
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(`[${p}] ${m.text().slice(0, 300)}`)
  })
  page.on("dialog", (d) => void d.accept(dialogAnswers.shift() ?? ""))
  const entry = { ctx, page, wallet }
  ctxs.set(key, entry)
  return entry
}
const dialogAnswers: string[] = []

async function shot(page: Page, name: string, fullPage = true) {
  const f = path.join(shotDir, `${name}.png`)
  await page.waitForTimeout(800)
  await page.screenshot({ path: f, fullPage })
  if (!evidence.screenshots.includes(f)) evidence.screenshots.push(f)
  save()
  console.log(`[shot] ${f}`)
}

function recordSigs(p: Persona, label: string, before: number) {
  const w = ctxs.get(p)!.wallet
  const sigs = w.signed.slice(before)
  evidence.signatures[label] = [...(evidence.signatures[label] ?? []), ...sigs]
  save()
  return sigs
}

async function waitFinal(sig: string, commitment: "confirmed" | "finalized" = cluster === "devnet" ? "finalized" : "confirmed") {
  for (let i = 0; i < 90; i++) {
    const st = (await connection.getSignatureStatuses([sig])).value[0]
    if (st?.err) throw new Error(`tx ${sig} failed: ${JSON.stringify(st.err)}`)
    if (st && (st.confirmationStatus === commitment || st.confirmationStatus === "finalized")) return st
    await new Promise((r) => setTimeout(r, 2000))
  }
  throw new Error(`tx ${sig} not ${commitment} in time`)
}

function indexOnce() {
  const env = { ...process.env, INDEXER_COMMITMENT: cluster === "devnet" ? "finalized" : "confirmed" }
  const out = execFileSync("npx", ["tsx", "server/indexer/run.ts", "once"], { env, encoding: "utf8" })
  const line = out.trim().split("\n").pop()
  execFileSync("npx", ["tsx", "server/indexer/run.ts", "reconcile"], { env, encoding: "utf8" })
  return line
}

async function convexRun(fn: string, args: object) {
  return execFileSync("npx", ["convex", "run", fn, JSON.stringify(args)], { env: { ...process.env, CONVEX_AGENT_MODE: "anonymous" }, encoding: "utf8" })
}

// ── UI helpers ──
async function signIn(p: Persona) {
  const { page } = await persona(p)
  const u = acct.users[p]
  await page.goto(`${APP}/auth`)
  await page.getByPlaceholder("you@example.com").fill(u.email)
  await page.getByPlaceholder(/password|8 characters/i).fill(u.password)
  await page.getByRole("button", { name: "Sign In" }).click()
  await page.waitForURL(/\/dashboard/, { timeout: 60_000 })
}

async function connectWallet(page: Page) {
  const btn = page.locator(".wallet-adapter-button-trigger").first()
  await btn.waitFor()
  // the adapter may be auto-reconnecting the previously selected wallet: let the label settle first
  const connected = await page
    .waitForFunction(() => /^[1-9A-HJ-NP-Za-km-z]{2,6}\.\.[1-9A-HJ-NP-Za-km-z]{2,6}$/.test((document.querySelector(".wallet-adapter-button-trigger")?.textContent ?? "").trim()), undefined, { timeout: 5_000 })
    .then(() => true)
    .catch(() => false)
  if (connected) return
  await btn.click()
  await page.locator(".wallet-adapter-modal-list button", { hasText: "Naturre QA Wallet" }).click()
  await page.waitForFunction(() => /\.\./.test(document.querySelector(".wallet-adapter-button-trigger")?.textContent ?? ""))
}

async function disconnectWallet(page: Page) {
  const btn = page.locator(".wallet-adapter-button-trigger").first()
  if (!/\.\./.test((await btn.textContent()) ?? "")) return
  await btn.click()
  await page.locator(".wallet-adapter-dropdown-list-item", { hasText: "Disconnect" }).click()
  await page.waitForFunction(() => !/\.\./.test(document.querySelector(".wallet-adapter-button-trigger")?.textContent ?? ""))
}

// ── phases ──
async function phaseAccounts() {
  for (const p of Object.keys(WALLET) as Persona[]) {
    const { page } = await persona(p)
    const u = acct.users[p]
    await page.goto(`${APP}/auth`)
    await page.getByRole("button", { name: "Register" }).click()
    await page.getByPlaceholder("Your name").fill(NAME[p])
    await page.getByPlaceholder("you@example.com").fill(u.email)
    await page.getByPlaceholder("At least 8 characters").fill(u.password)
    if (p === "planter") await shot(page, "01-auth-register", false)
    await page.getByRole("button", { name: "Create Account" }).click()
    const res = await Promise.race([
      page.waitForURL(/\/dashboard/, { timeout: 60_000 }).then(() => "ok"),
      page.locator("text=already exists").waitFor({ timeout: 60_000 }).then(() => "exists"),
    ])
    if (res === "exists") await signIn(p)
    log(`account ready: ${p}`, { email: u.email })
  }
  // cookie check: no session token in localStorage, httpOnly cookie present
  const { page, ctx } = await persona("planter")
  const ls = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))))
  const cookies = await ctx.cookies()
  const sc = cookies.find((c) => c.name.endsWith("naturre_session"))
  check("session cookie is httpOnly + SameSite=Strict", Boolean(sc?.httpOnly && sc.sameSite === "Strict"), { httpOnly: sc?.httpOnly, sameSite: sc?.sameSite })
  check("no session token in localStorage", !/[0-9a-f]{64}/.test(ls) && !ls.includes("at1."))
  await shot(page, "02-dashboard-signed-in")
  try {
    await convexRun("bootstrap:bootstrapSuperAdmin", { email: acct.users.admin.email })
    log("admin bootstrapped as super_admin")
  } catch (e: any) {
    log("bootstrap skipped", { reason: String(e.stderr ?? e.message).split("\n").find((l: string) => l.includes("Error") || l.includes("already")) })
  }
}

async function phaseWallets() {
  for (const p of Object.keys(WALLET) as Persona[]) {
    const { page } = await persona(p)
    await page.goto(`${APP}/dashboard/clan`)
    if (page.url().includes("/auth") || !(await page.locator("[data-testid=wallet-link-card]").count())) await signIn(p).then(() => page.goto(`${APP}/dashboard/clan`))
    const card = page.locator("[data-testid=wallet-link-card]")
    await card.waitFor()
    await connectWallet(page)
    if (await card.getByRole("button", { name: /Link connected wallet|Replace with connected wallet/ }).count()) {
      if (p === "planter") await shot(page, "03-wallet-connected-before-link", false)
      await card.getByRole("button", { name: /Link connected wallet|Replace with connected wallet/ }).click()
    }
    await card.locator(`text=${ctxs.get(p)!.wallet.current().publicKey.toBase58()}`).waitFor()
    log(`wallet linked: ${p}`, { wallet: ctxs.get(p)!.wallet.current().publicKey.toBase58() })
    if (p === "planter") await shot(page, "04-wallet-linked-verified", false)
  }
  // negative: a wallet already linked to another account cannot be linked again
  const { page } = await persona("user2")
  const own = ctxs.get("user2")!.wallet.current()
  await page.goto(`${APP}/dashboard/clan`)
  const card = page.locator("[data-testid=wallet-link-card]")
  await card.waitFor()
  await disconnectWallet(page)
  await ctxs.get("user2")!.wallet.setSigner(load("planter"))
  await connectWallet(page)
  await card.getByRole("button", { name: /Replace with connected wallet|Link connected wallet/ }).click()
  const refused = await card.locator("text=/already linked|another account|another Naturre/i").waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)
  check("wallet linked to another account is refused", refused, (await card.textContent())?.slice(0, 300))
  await shot(page, "05-wallet-link-refused-other-account", false)
  await disconnectWallet(page)
  await ctxs.get("user2")!.wallet.setSigner(own)
  await connectWallet(page)
}

async function phaseHeroes() {
  for (const p of ["heroA", "heroB"] as Persona[]) {
    const { page } = await persona(p)
    await page.goto(`${APP}/nature-heroes/apply`)
    const form = page.locator("form")
    const ready = await Promise.race([
      form.getByRole("button", { name: /Submit application/ }).waitFor().then(() => "form"),
      page.locator("text=/Application submitted|already applied|pending review/i").first().waitFor().then(() => "done"),
    ])
    if (ready === "form") {
      const inputs = form.locator("input:not([disabled]):not([type=checkbox])")
      await inputs.nth(0).fill(NAME[p])
      await inputs.nth(1).fill(acct.users[p].email)
      await inputs.nth(2).fill("Lagos (QA test)")
      await inputs.nth(3).fill("Nigeria")
      await form.locator("textarea").nth(0).fill("QA TEST APPLICATION — automated Devnet/localnet verification run. Not a real applicant.")
      await form.locator("input[type=checkbox]").check()
      await form.getByRole("button", { name: /Submit application/ }).click()
      const outcome = await Promise.race([
        page.locator("text=Application submitted").waitFor().then(() => "submitted"),
        page.locator("text=/already a Nature Hero/i").first().waitFor().then(() => "already-hero"),
      ])
      log(`hero application ${outcome}: ${p}`)
    }
  }
  const { page } = await persona("admin")
  await page.goto(`${APP}/dashboard/hero-verification`)
  await page.waitForTimeout(1500)
  await shot(page, "06-admin-hero-applications")
  for (const p of ["heroA", "heroB"] as Persona[]) {
    const row = page.locator("div", { hasText: acct.users[p].email }).filter({ has: page.getByRole("button", { name: /Approve/ }) }).last()
    if (await row.count()) {
      await row.getByRole("button", { name: /Approve/ }).click()
      await page.waitForTimeout(1500)
      log(`hero application approved: ${p}`)
    }
  }
  // on-chain validator approval by the verifier-manager wallet
  await page.goto(`${APP}/dashboard/admin`)
  await connectWallet(page)
  for (const p of ["heroA", "heroB"] as Persona[]) {
    const addr = ctxs.get(p)!.wallet.current().publicKey.toBase58()
    const row = page.locator(`[data-testid="validator-row-${addr}"]`)
    await row.waitFor()
    if (await row.locator("text=active validator").count()) continue
    const before = ctxs.get("admin")!.wallet.signed.length
    await row.getByRole("button", { name: "Approve on-chain" }).click()
    await page.locator("[role=status]", { hasText: "Submitted" }).waitFor({ timeout: 90_000 })
    const sigs = recordSigs("admin", `approveValidator:${p}`, before)
    await waitFinal(sigs[sigs.length - 1])
    log(`validator approved on-chain: ${p}`, { sig: sigs[sigs.length - 1] })
  }
  log("indexer", { result: indexOnce() })
  await page.reload()
  await page.waitForTimeout(2000)
  await shot(page, "07-admin-validators-approved")
}

async function generateApproveMint(p: Persona, clan: "Terra" | "Sylvia", n: string) {
  const { page } = await persona(p)
  await page.goto(`${APP}/dashboard/clan`)
  const card = page.locator(`[data-testid=clan-card-${clan.toLowerCase()}]`)
  await card.waitFor()
  await page.waitForTimeout(2000)
  if (await card.locator("text=You hold this Clan Identity").count()) {
    log(`${clan} already held by ${p}; skipping mint`)
    return null
  }
  await shot(page, `${n}a-clan-dashboard-${clan.toLowerCase()}-before`)
  const gen = card.getByRole("button", { name: "Generate my artwork" })
  if (await gen.count()) {
    await gen.click()
    await page.locator("text=Awaiting Naturre review").first().waitFor({ timeout: 180_000 })
  }
  await shot(page, `${n}b-${clan.toLowerCase()}-artwork-generated-awaiting-review`)
  // admin review (different user: no self-review)
  const admin = (await persona("admin")).page
  await admin.goto(`${APP}/dashboard/admin`)
  await admin.getByText(/Clan artwork review \(\d+\)/).waitFor()
  const job = admin.locator(`[data-testid=art-review-${clan.toLowerCase()}]`).first()
  if (await job.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)) {
    await shot(admin, `${n}c-admin-artwork-review-${clan.toLowerCase()}`)
    await job.getByRole("button", { name: "Approve" }).click()
    await admin.locator("[role=status]", { hasText: "Artwork approved" }).waitFor()
    log(`artwork approved by admin: ${clan}`)
  }
  await page.reload()
  const mintBtn = page.getByRole("button", { name: "Mint Clan Identity" }).first()
  await mintBtn.waitFor({ timeout: 60_000 })
  await connectWallet(page)
  await shot(page, `${n}d-${clan.toLowerCase()}-ready-to-mint`)
  const before = ctxs.get(p)!.wallet.signed.length
  await mintBtn.click()
  await page.locator("text=Submitted:").waitFor({ timeout: 120_000 })
  const sigs = recordSigs(p, `clanMint:${clan}`, before)
  const sig = sigs[sigs.length - 1]
  await waitFinal(sig)
  log(`${clan} badge minted`, { persona: p, sig })
  log("indexer", { result: indexOnce() })
  await page.reload()
  await page.locator("[data-testid=clan-badge-card]").first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(3000)
  await shot(page, `${n}e-${clan.toLowerCase()}-minted`)
  return sig
}

async function phaseClan() {
  await generateApproveMint("planter", "Terra", "08")
  await generateApproveMint("user2", "Sylvia", "09")
  // duplicate prevention: the holder no longer gets a generate/mint button for that clan
  const { page } = await persona("planter")
  await page.goto(`${APP}/dashboard/clan`)
  const terra = page.locator("[data-testid=clan-card-terra]")
  await terra.locator("text=You hold this Clan Identity").waitFor({ timeout: 30_000 }).catch(() => {})
  check("duplicate Terra: UI shows held, no generate button", (await terra.locator("text=You hold this Clan Identity").count()) === 1 && (await terra.getByRole("button", { name: "Generate my artwork" }).count()) === 0)
  // server-side: a direct API call is refused too
  const token = await page.evaluate(async () => {
    const r = await fetch("/api/auth/token", { method: "POST", headers: { "x-naturre-csrf": "1" } })
    return (await r.json()).accessToken as string
  })
  const res = await page.evaluate(async (t) => {
    const r = await fetch("/api/clan/generate", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${t}` }, body: JSON.stringify({ categoryId: 1 }) })
    return { status: r.status, body: await r.json() }
  }, token)
  check("duplicate Terra: server refuses generation", res.status === 409, res)
}

async function phaseCertificate() {
  const { page } = await persona("planter")
  await page.goto(`${APP}/tree-reg`)
  await page.getByPlaceholder("Give this tree a name, e.g. Grandma's Neem").fill(`QA TEST TREE ${acct.runId}`)
  await page.getByPlaceholder(/Type a species/).fill("Neem (QA test record)")
  await page.locator("input[type=date]").fill("2026-11-30")
  await shot(page, "10a-tree-registration-details", false)
  await page.getByRole("button", { name: "Continue" }).click()
  await page.getByPlaceholder("6.5244").fill("6.5244")
  await page.getByPlaceholder("3.3792").fill("3.3792")
  await page.getByPlaceholder("Lagos").fill("Lagos")
  await page.getByPlaceholder("Nigeria").fill("Nigeria")
  await page.locator("select").first().selectOption({ index: 1 })
  await page.getByRole("button", { name: "Continue" }).click()
  const photo = path.resolve("public/icon.png")
  if (existsSync(photo)) await page.locator("input[type=file]").first().setInputFiles(photo).catch(() => {})
  await page.getByRole("button", { name: "Continue" }).click()
  const step4 = page.locator("form")
  await step4.locator("input:not([disabled]):not([type=checkbox]):not([type=file])").nth(0).fill(NAME.planter)
  await step4.locator("input[type=email]").fill(acct.users.planter.email)
  await step4.locator("input[type=checkbox]").check()
  await page.getByRole("button", { name: "Submit for verification" }).click()
  await page.locator("text=/dashboard\\/certificates|Tree Certificates|submitted/i").first().waitFor({ timeout: 60_000 })
  log("tree draft registered (Convex)")
  await page.goto(`${APP}/dashboard/certificates`)
  const tree = page.locator("div.rounded-3xl", { hasText: `QA TEST TREE ${acct.runId}` }).first()
  await tree.waitFor()
  await connectWallet(page)
  await tree.locator("input[type=file]").setInputFiles({ name: "qa-evidence.png", mimeType: "image/png", buffer: readFileSync("solara-standing-with-one-hand-extended-f_2026-12-15_bulkimg/Pasted image.png").subarray(0, 200_000) })
  await tree.locator("text=/Private evidence photos: [1-9]/").waitFor({ timeout: 60_000 })
  await shot(page, "10b-tree-evidence-attached")
  const before = ctxs.get("planter")!.wallet.signed.length
  await tree.getByRole("button", { name: "Register on-chain" }).click()
  await page.locator("text=Submitted").first().waitFor({ timeout: 120_000 })
  const sig = recordSigs("planter", "submitTree", before).pop()!
  await waitFinal(sig)
  log("tree submitted on-chain", { sig })
  log("indexer", { result: indexOnce() })
  await page.reload()
  await tree.locator("text=/Nature Hero approvals: 0\\/2/").waitFor({ timeout: 60_000 })
  await shot(page, "10c-tree-on-chain-awaiting-approvals")

  // minting before approvals is impossible: no button, and the server refuses
  check("no certificate mint button before 2 approvals", (await tree.getByRole("button", { name: "Mint Tree Certificate" }).count()) === 0)

  for (const [i, h] of (["heroA", "heroB"] as Persona[]).entries()) {
    const hp = (await persona(h)).page
    await hp.goto(`${APP}/dashboard/verification`)
    await connectWallet(hp).catch(() => {})
    await hp.goto(`${APP}/dashboard/clan`)
    await connectWallet(hp)
    await hp.goto(`${APP}/dashboard/verification`)
    const row = hp.locator("div", { hasText: `QA TEST TREE ${acct.runId}` }).filter({ has: hp.getByRole("button", { name: /Approve \(on-chain\)/ }) }).last()
    await row.waitFor({ timeout: 60_000 })
    if (i === 0) await shot(hp, "11a-nature-hero-verification-queue")
    dialogAnswers.push(`QA test field notes from ${NAME[h]} (automated run ${acct.runId})`)
    const b = ctxs.get(h)!.wallet.signed.length
    await row.getByRole("button", { name: /Approve \(on-chain\)/ }).click()
    await hp.waitForTimeout(4000)
    const s = recordSigs(h, `reviewTree:${h}`, b).pop()
    if (!s) throw new Error(`${h} did not sign`)
    await waitFinal(s)
    log(`approval signed on-chain: ${h}`, { sig: s })
    if (i === 0) {
      // duplicate approval by the same hero must fail on-chain
      dialogAnswers.push("duplicate attempt")
      await row.getByRole("button", { name: /Approve \(on-chain\)/ }).click().catch(() => {})
      const dup = await hp.locator("text=/already reviewed|already in use|no longer pending/i").first().waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)
      check("duplicate Nature Hero approval rejected", dup)
      await shot(hp, "11b-duplicate-approval-rejected")
    }
  }
  // self-approval: the planter is not a validator; the programme also forbids planter == approver identity
  log("indexer", { result: indexOnce() })
  await page.reload()
  const mint = tree.getByRole("button", { name: "Mint Tree Certificate" })
  await mint.waitFor({ timeout: 60_000 })
  await shot(page, "12a-tree-verified-two-approvals")
  const b = ctxs.get("planter")!.wallet.signed.length
  await mint.click()
  await page.locator("text=Submitted").first().waitFor({ timeout: 120_000 })
  const ms = recordSigs("planter", "certificateMint", b).pop()!
  await waitFinal(ms)
  log("certificate minted", { sig: ms })
  log("indexer", { result: indexOnce() })
  await page.reload()
  await page.locator("[data-testid=certificate-card]").first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  await shot(page, "12b-tree-certificate-minted")
}

async function phaseTransfer() {
  // Certificates are transferable Metaplex Core assets. The app has no transfer UI, so the
  // owner wallet signs a standard mpl-core TransferV1 here (same as any wallet would).
  const { page } = await persona("planter")
  await page.goto(`${APP}/dashboard/certificates`)
  const card = page.locator("[data-testid=certificate-card]").first()
  await card.waitFor()
  const assetHref = await card.locator("a", { hasText: /…/ }).nth(1).getAttribute("href")
  const asset = new PublicKey(assetHref!.split("/address/")[1].split("?")[0])
  const info = await connection.getAccountInfo(asset)
  const collection = info && info.data[0] === 1 && info.data[33] === 2 ? new PublicKey(info.data.subarray(34, 66)) : null
  const planter = load("planter")
  const to = load("user2").publicKey
  const MPL = new PublicKey("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
  // TransferV1 discriminator 14; accounts: asset, collection, payer, authority, newOwner, systemProgram, logWrapper
  const data = Buffer.from([14, 0])
  const keys = [
    { pubkey: asset, isSigner: false, isWritable: true },
    { pubkey: collection ?? MPL, isSigner: false, isWritable: false },
    { pubkey: planter.publicKey, isSigner: true, isWritable: true },
    { pubkey: planter.publicKey, isSigner: true, isWritable: false },
    { pubkey: to, isSigner: false, isWritable: false },
    { pubkey: MPL, isSigner: false, isWritable: false },
    { pubkey: MPL, isSigner: false, isWritable: false },
  ]
  const tx = new Transaction().add({ programId: MPL, keys, data })
  tx.feePayer = planter.publicKey
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash
  tx.sign(planter)
  const sig = await connection.sendRawTransaction(tx.serialize())
  await waitFinal(sig)
  evidence.signatures.certificateTransfer = [sig]
  log("certificate transferred planter → user2", { sig, asset: asset.toBase58() })
  log("indexer", { result: indexOnce() })
  await phaseTransferCheck()
}

async function phaseTransferCheck() {
  const u2 = (await persona("user2")).page
  let ok = false
  for (let i = 0; i < 4 && !ok; i++) {
    if (i) log("reconcile", { result: execFileSync("npx", ["tsx", "server/indexer/run.ts", "reconcile"], { encoding: "utf8" }).match(/"ownershipChanges": \d+/)?.[0] })
    await u2.goto(`${APP}/dashboard/certificates`)
    const c2 = u2.locator("[data-testid=certificate-card]").first()
    ok = await c2.locator("text=/transferred/").waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  }
  check("new owner sees transferred certificate", ok)
  await shot(u2, "13-certificate-transferred-new-owner")
  // previous owner no longer lists it as theirs
  const pl = (await persona("planter")).page
  await pl.goto(`${APP}/dashboard/certificates`)
  await pl.locator("text=Your trees").waitFor()
  await pl.waitForTimeout(2000)
  check("previous owner no longer holds certificate", (await pl.locator("[data-testid=certificate-card]", { hasText: "(you)" }).count()) === 0)
  await shot(pl, "13b-certificate-previous-owner-view")
}

async function adminLifecycle(action: string, label: string, reason = "1", expectFail = false) {
  const { page } = await persona("admin")
  await page.goto(`${APP}/dashboard/admin`)
  await connectWallet(page)
  const row = page.locator('[data-testid^="certificate-row-"]').first()
  await row.waitFor()
  dialogAnswers.push(reason, `QA-CASE-${acct.runId}`)
  const b = ctxs.get("admin")!.wallet.signed.length
  await row.locator("select").selectOption(action)
  const status = await page.locator("[role=status]").first().waitFor({ timeout: 90_000 }).then(() => page.locator("[role=status]").first().textContent())
  const s = recordSigs("admin", `lifecycle:${label}`, b).pop()
  if (expectFail) {
    // the wallet signed, but the programme must reject it; confirm nothing landed on-chain
    const st = s ? (await connection.getSignatureStatuses([s], { searchTransactionHistory: true })).value[0] : null
    log(`lifecycle ${label}`, { signedButRejected: s, landed: !!st && !st.err, ui: status })
    return { s: st && !st.err ? s : undefined, status }
  }
  if (s) await waitFinal(s)
  log(`lifecycle ${label}`, { sig: s, ui: status })
  return { s, status }
}

async function phaseLifecycle() {
  await adminLifecycle("at_risk", "active→at_risk")
  await adminLifecycle("active", "at_risk→active")
  // invalid transition: active → replaced without replacement tree must be refused
  const bad = await adminLifecycle("restore", "restore-while-active (expected failure)", "1", true)
  check("invalid transition (restore while active) refused", !bad.s && /not|invalid|Transition|failed|Error/i.test(bad.status ?? ""), bad.status)
  await adminLifecycle("revoke", "active→revoked")
  await adminLifecycle("restore", "revoked→restored")
  log("indexer", { result: indexOnce() })
  const { page } = await persona("admin")
  await page.goto(`${APP}/dashboard/admin`)
  await page.waitForTimeout(2000)
  await shot(page, "14-admin-dashboard-lifecycle")
  const u2 = (await persona("user2")).page
  await u2.goto(`${APP}/dashboard/certificates`)
  await u2.locator("text=Status history").first().waitFor({ timeout: 60_000 }).catch(() => {})
  await shot(u2, "15-certificate-lifecycle-history")
  // unauthorized lifecycle: a non-authority wallet is refused on-chain
  const o = await persona("user2")
  await o.page.goto(`${APP}/dashboard/admin`)
  const refusedUi = await o.page.locator("text=Admin access required").waitFor({ timeout: 30_000 }).then(() => true).catch(() => false)
  check("non-admin cannot open admin dashboard", refusedUi)
  // on-chain: an outsider wallet signing revoke_certificate directly is rejected by the programme
  const { makePrograms, certificateLifecycleIx } = await import("../../lib/solana/client")
  const outsider = load("outsider")
  const { naturre } = makePrograms(connection, { publicKey: outsider.publicKey, signTransaction: async (t: any) => t, signAllTransactions: async (t: any) => t, payer: outsider } as any)
  const certs = await naturre.account.certificateRecord.all()
  const ix = await certificateLifecycleIx(naturre, outsider.publicKey, certs[0].publicKey, "revoke", 1, `QA-UNAUTH-${acct.runId}`)
  const tx = new Transaction().add(ix)
  tx.feePayer = outsider.publicKey
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash
  tx.sign(outsider)
  const sim = await connection.simulateTransaction(tx)
  const unauth = (sim.value.logs ?? []).some((l) => /Unauthorized|ConstraintHasOne|has_one/i.test(l))
  check("unauthorized lifecycle (outsider revoke) rejected on-chain", !!sim.value.err && unauth, { err: sim.value.err, log: (sim.value.logs ?? []).find((l) => /Error/.test(l)) })
  await shot(o.page, "16-admin-access-refused-non-admin", false)
}

async function phaseMembership() {
  const { page } = await persona("admin")
  await page.goto(`${APP}/dashboard/admin`)
  await connectWallet(page)
  const row = page.locator('[data-testid^="membership-row-1-"]').first()
  if (await row.getByRole("button", { name: "Revoke recognition" }).count()) {
    dialogAnswers.push("2", `QA-CASE-${acct.runId}`)
    const b = ctxs.get("admin")!.wallet.signed.length
    await row.getByRole("button", { name: "Revoke recognition" }).click()
    await page.locator("[role=status]", { hasText: "Submitted" }).waitFor({ timeout: 90_000 })
    const s = recordSigs("admin", "membership:revoke", b).pop()!
    await waitFinal(s)
    log("Terra membership revoked", { sig: s })
    log("indexer", { result: indexOnce() })
    const pl = (await persona("planter")).page
    await pl.goto(`${APP}/dashboard/clan`)
    await pl.locator("[data-testid=clan-badge-card]", { hasText: "revoked" }).first().waitFor({ timeout: 60_000 }).catch(() => {})
    await shot(pl, "17a-terra-membership-revoked")
    await page.reload()
    const r2 = page.locator('[data-testid^="membership-row-1-"]').first()
    dialogAnswers.push("3", `QA-CASE-${acct.runId}`)
    const b2 = ctxs.get("admin")!.wallet.signed.length
    await r2.getByRole("button", { name: "Restore" }).click()
    await page.locator("[role=status]", { hasText: "Submitted" }).waitFor({ timeout: 90_000 })
    const s2 = recordSigs("admin", "membership:restore", b2).pop()!
    await waitFinal(s2)
    log("Terra membership restored", { sig: s2 })
    log("indexer", { result: indexOnce() })
    await pl.reload()
    await pl.waitForTimeout(3000)
    await shot(pl, "17b-terra-membership-restored")
  }
}

async function phaseGallery() {
  const { page } = await persona("planter")
  await page.goto(`${APP}/dashboard/nft`)
  await page.locator("[data-testid=clan-badge-card]").first().waitFor({ timeout: 60_000 })
  await page.waitForTimeout(4000)
  await shot(page, "18-nft-gallery-network")
  await page.getByRole("button", { name: /My NFTs/ }).click()
  await page.waitForTimeout(3000)
  await shot(page, "19-nft-gallery-mine")
  const home = (await persona("planter")).page
  await home.goto(`${APP}/dashboard`)
  await home.waitForTimeout(2000)
  await shot(home, "20-dashboard-home")
}

async function phaseMobile() {
  const { page } = await persona("planter", true)
  await page.goto(`${APP}/auth`)
  await page.getByPlaceholder("you@example.com").fill(acct.users.planter.email)
  await page.getByPlaceholder(/password|8 characters/i).fill(acct.users.planter.password)
  await page.getByRole("button", { name: "Sign In" }).click()
  await page.waitForURL(/\/dashboard/)
  for (const [route, name] of [["/dashboard/clan", "21-mobile-clan"], ["/dashboard/nft", "22-mobile-nft-gallery"], ["/dashboard/certificates", "23-mobile-certificates"]]) {
    await page.goto(`${APP}${route}`)
    await page.waitForTimeout(4000)
    await shot(page, name)
  }
}

async function main() {
  browser = await chromium.launch({ headless: true })
  const homepage = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  await homepage.goto(APP)
  await shot(homepage, "00-homepage")
  const map: Record<string, () => Promise<unknown>> = {
    accounts: phaseAccounts, wallets: phaseWallets, heroes: phaseHeroes, clan: phaseClan, certificate: phaseCertificate,
    transfer: phaseTransfer, transfercheck: phaseTransferCheck, lifecycle: phaseLifecycle, membership: phaseMembership, gallery: phaseGallery, mobile: phaseMobile,
  }
  for (const ph of phases) {
    log(`── phase ${ph}`)
    if (!["accounts"].includes(ph)) {
      for (const p of Object.keys(WALLET) as Persona[]) if (!ctxs.has(p)) {
        await persona(p)
        await signIn(p)
      }
    }
    await map[ph]()
  }
  evidence.steps.push({ at: new Date().toISOString(), msg: "console errors", errors: consoleErrors.slice(0, 50) })
  save()
  await browser.close()
}

main().catch(async (e) => {
  console.error("[qa] FAILED:", e?.message ?? e)
  evidence.steps.push({ at: new Date().toISOString(), msg: "FAILED", error: String(e?.message ?? e), consoleErrors: consoleErrors.slice(-20) })
  save()
  for (const [p, { page }] of ctxs) await page.screenshot({ path: path.join(outDir, "logs", `failure-${p}.png`), fullPage: true }).catch(() => {})
  await browser?.close().catch(() => {})
  process.exit(1)
})
