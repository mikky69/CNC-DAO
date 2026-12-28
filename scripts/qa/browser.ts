/**
 * The whole journey through the real interface in Chrome, on Devnet: sign-up,
 * wallet linking, both clans, tree, two Hero votes, certificate, refund and admin.
 * Signing uses a test wallet (qa-wallet.ts), not the Phantom or Solflare extension.
 *
 *   npm run build && npm start        in one terminal, with .env.local on devnet
 *   npm run test:browser              in another, against a fresh throwaway database
 *
 * Needs Chrome (CHROME_PATH) and QA_TREASURY_KEYPAIR, the test treasury's key file.
 */
import { chromium, type Page, type BrowserContext } from "playwright-core"
import { Connection, Keypair, SystemProgram, Transaction, sendAndConfirmTransaction, PublicKey } from "@solana/web3.js"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { installQaWallet } from "./qa-wallet"

const APP = "http://localhost:3000"
const P = path.resolve(__dirname, "../..")
const OUT = process.env.QA_SCREENSHOTS ?? mkdtempSync(path.join(tmpdir(), "naturre-browser-"))
if (process.env.NEXT_PUBLIC_SOLANA_CLUSTER !== "devnet") throw new Error("Runs on devnet only")
const connection = new Connection(process.env.NEXT_PUBLIC_SOLANA_RPC_URL!, "confirmed")
const kp = (s: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(s)))
const authority = kp(process.env.MINT_AUTHORITY_SECRET_KEY!)
const treasury = kp(readFileSync(process.env.QA_TREASURY_KEYPAIR!, "utf8"))
const run = Date.now().toString(36)
let n = 0, bad = 0
const check = (name: string, ok: unknown, d: unknown = "") => { ok ? n++ : bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${d}`) }
const answers: string[] = []
const pageErrors: string[] = []
;(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome-stable", headless: true, args: ["--disable-gpu", "--no-first-run"] })
  type Who = { name: string; email: string; key: Keypair; ctx: BrowserContext; page: Page; wallet: Awaited<ReturnType<typeof installQaWallet>> }
  const pass = "Qa-" + run + "-pass"
  async function join(name: string): Promise<Who> {
    const key = Keypair.generate()
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 950 } })
    const wallet = await installQaWallet(ctx, key, "solana:devnet")
    const page = await ctx.newPage()
    page.setDefaultTimeout(60_000)
    page.on("dialog", (d) => void d.accept(answers.shift() ?? "1"))
    page.on("pageerror", (e) => pageErrors.push(`${name}: ${e.message}`))
    const email = `${name.toLowerCase()}+${run}@naturre-qa.test`
    await page.goto(`${APP}/auth`)
    await page.getByRole("button", { name: "Register" }).click()
    await page.getByPlaceholder("Your name").fill(`QA ${name}`)
    await page.getByPlaceholder("you@example.com").fill(email)
    await page.getByPlaceholder("At least 8 characters").fill(pass)
    await page.getByRole("button", { name: "Create Account" }).click()
    await page.waitForURL(/\/dashboard/)
    return { name, email, key, ctx, page, wallet }
  }
  async function connect(page: Page) {
    const b = page.locator(".wallet-adapter-button-trigger").first()
    await b.waitFor()
    const done = () => page.waitForFunction(() => /\.\./.test(document.querySelector(".wallet-adapter-button-trigger")?.textContent ?? ""), undefined, { timeout: 4000 }).then(() => true, () => false)
    if (await done()) return
    await b.click()
    await page.locator(".wallet-adapter-modal-list button", { hasText: "Naturre QA Wallet" }).click()
    if (!(await done())) throw new Error("wallet did not connect")
  }
  async function link(w: Who) {
    await w.page.goto(`${APP}/dashboard/clan`)
    await connect(w.page)
    const card = w.page.locator("[data-testid=wallet-link-card]")
    await card.getByRole("button", { name: /Link connected wallet/ }).click()
    await card.locator(`text=${w.key.publicKey.toBase58()}`).waitFor()
  }
  let planter!: Who
  try {
    const admin = await join("Admin")
    execFileSync("npx", ["convex", "run", "bootstrap:bootstrapSuperAdmin", JSON.stringify({ email: admin.email })], { cwd: P, env: { ...process.env, CONVEX_AGENT_MODE: "anonymous" }, stdio: "ignore" })
    planter = await join("Planter")
    const heroes = [await join("HeroA"), await join("HeroB")]
    for (const w of [planter, ...heroes]) await link(w)
    check("three accounts registered and linked wallets by signature in the browser", true)
    const stored = await planter.page.evaluate(() => JSON.stringify({ ...localStorage }))
    check("no session token in browser storage", !/[0-9a-f]{64}/.test(stored) && !stored.includes("at1."))
    await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: authority.publicKey, toPubkey: planter.key.publicKey, lamports: 60_000_000 })), [authority])

    // admin promotes heroes on the Users page through the app's own API surface
    for (const h of heroes) {
      await h.page.goto(`${APP}/nature-heroes/apply`)
      const form = h.page.locator("form")
      await form.getByRole("button", { name: /Submit application/ }).waitFor()
      const inputs = form.locator("input:not([disabled]):not([type=checkbox])")
      for (const [i, v] of [`QA ${h.name}`, h.email, "Lagos", "Nigeria"].entries()) await inputs.nth(i).fill(v)
      await form.locator("textarea").first().fill("QA test application, not a real applicant.")
      await form.locator("input[type=checkbox]").check()
      await form.getByRole("button", { name: /Submit application/ }).click()
      await h.page.locator("text=Application submitted").waitFor()
    }
    await admin.page.goto(`${APP}/dashboard/hero-verification`)
    for (const h of heroes) {
      await admin.page.locator("div", { hasText: h.email }).filter({ has: admin.page.getByRole("button", { name: /Approve/ }) }).last().getByRole("button", { name: /Approve/ }).click()
      await admin.page.waitForTimeout(2000)
    }

    const p = planter.page
    for (const clan of ["Terra", "Sylva"]) {
      await p.goto(`${APP}/dashboard/clan`)
      const card = p.locator(`[data-testid=clan-card-${clan.toLowerCase()}]`)
      await card.getByRole("button", { name: "Generate my artwork" }).click()
      await admin.page.goto(`${APP}/dashboard/admin`)
      await admin.page.locator(`[data-testid=art-review-${clan.toLowerCase()}]`).getByRole("button", { name: "Approve" }).click()
      await admin.page.locator("[role=status]", { hasText: "Artwork approved" }).waitFor()
      await connect(p)
      await p.getByRole("button", { name: "Mint Clan Identity" }).click()
      const quote = p.locator("[data-testid=mint-quote]")
      await quote.waitFor()
      if (clan === "Terra") {
        await p.screenshot({ path: `${OUT}/quote.png`, fullPage: true })
        await quote.getByRole("button", { name: "Cancel" }).click()
        check("cancelling a quote returns to the mint button", await p.getByRole("button", { name: "Mint Clan Identity" }).isEnabled())
        await p.getByRole("button", { name: "Mint Clan Identity" }).click()
        await quote.waitFor()
      }
      const text = (await quote.innerText()).replace(/\s+/g, " ")
      await quote.getByRole("button", { name: "Approve in wallet" }).click()
      await card.locator("text=You hold this Clan Identity").waitFor({ timeout: 120_000 })
      check(`${clan} minted from the browser on Devnet`, true, planter.wallet.signed.at(-1))
      check(`${clan} quote shown first`, /Naturre mint fee \(\$1\)/.test(text) && /1 SOL = \$/.test(text), text.slice(0, 190))
    }
    await p.waitForTimeout(3000)
    await p.screenshot({ path: `${OUT}/clan.png`, fullPage: true })

    await p.goto(`${APP}/tree-reg`)
    const tree = `QA TREE ${run}`
    await p.getByPlaceholder("Give this tree a name, e.g. Grandma's Neem").fill(tree)
    await p.getByPlaceholder(/Type a species/).fill("Neem")
    await p.locator("input[type=date]").fill("2026-11-30")
    await p.getByRole("button", { name: "Continue" }).click()
    for (const [ph, v] of [["6.5244", "6.5244"], ["3.3792", "3.3792"], ["Lagos", "Lagos"], ["Nigeria", "Nigeria"]]) await p.getByPlaceholder(ph, { exact: true }).fill(v)
    await p.locator("select").first().selectOption({ index: 1 })
    await p.getByRole("button", { name: "Continue" }).click()
    const photo = readFileSync(`${P}/public/favicon.png`)
    await p.locator("input[type=file]").first().setInputFiles({ name: "t.png", mimeType: "image/png", buffer: photo }).catch(() => {})
    await p.waitForTimeout(1500)
    await p.getByRole("button", { name: "Continue" }).click()
    const form = p.locator("form")
    await form.locator("input:not([disabled]):not([type=checkbox]):not([type=file])").nth(0).fill("QA Planter")
    await form.locator("input[type=email]").fill(planter.email)
    await form.locator("input[type=checkbox]").check()
    await p.getByRole("button", { name: "Submit for verification" }).click()
    await p.locator("text=Tree saved as a draft").waitFor()
    await p.goto(`${APP}/dashboard/certificates`)
    const row = p.locator("div.rounded-3xl", { hasText: tree }).first()
    await row.locator("input[type=file]").setInputFiles({ name: "evidence.png", mimeType: "image/png", buffer: Buffer.concat([photo, Buffer.from(run)]) })
    await row.locator("text=/evidence photos: 1/").waitFor()
    await row.getByRole("button", { name: "Submit for verification" }).click()
    await row.locator("text=/approvals: 0\\/2/").waitFor()
    check("tree registered with evidence and submitted in the browser", true)
    for (const [i, h] of heroes.entries()) {
      await h.page.goto(`${APP}/dashboard/clan`)
      await connect(h.page)
      await h.page.goto(`${APP}/dashboard/verification`)
      await h.page.waitForTimeout(3000)
      if (!i) {
        await h.page.locator("div.cursor-pointer", { hasText: tree }).last().getByTitle(/Inspect tree/).click()
        await h.page.locator("text=/6\\.5244/").first().waitFor()
        check("the Hero sees the exact location and the evidence photo", await h.page.getByAltText("Tree evidence").count() === 1)
        await h.page.goto(`${APP}/dashboard/verification`)
        await h.page.waitForTimeout(3000)
      }
      answers.push("QA visit")
      await h.page.locator("div.cursor-pointer", { hasText: tree }).last().getByRole("button", { name: /Approve/ }).click()
      await row.locator(i ? "text=/Verified/" : "text=/approvals: 1\\/2/").waitFor()
      check(`${h.name} approved with a wallet signature`, true)
    }
    await connect(p)
    await row.getByRole("button", { name: "Mint Tree Certificate" }).click()
    await p.locator("[data-testid=mint-quote]").getByRole("button", { name: "Approve in wallet" }).click()
    await row.locator("text=/NTR-CERT-\\d+ · active/").waitFor({ timeout: 120_000 })
    check("Tree Certificate minted from the browser on Devnet", true, planter.wallet.signed.at(-1))
    await p.waitForTimeout(2000)
    await p.screenshot({ path: `${OUT}/cert.png`, fullPage: true })

    const a = admin.page
    await a.goto(`${APP}/dashboard/admin`)
    const fee = a.locator("[data-testid^=fee-row-]").last()
    await fee.waitFor()
    await fee.getByRole("button", { name: "Refund fee" }).click()
    await a.locator("text=/Connect the treasury wallet/").waitFor()
    check("refund is refused without the treasury wallet", true)
    await admin.wallet.setSigner(treasury)
    await a.goto(`${APP}/dashboard/clan`); await connect(a); await a.goto(`${APP}/dashboard/admin`)
    await a.waitForTimeout(4000)
    answers.push("1", "QA-UI-1")
    await a.locator("[data-testid^=fee-row-]").last().getByRole("button", { name: "Refund fee" }).click()
    await a.locator("text=Refund complete.").waitFor({ timeout: 120_000 })
    check("refund signed by the treasury wallet in the browser", true, admin.wallet.signed.at(-1))
    await a.getByLabel("Find an NFT").fill(planter.email)
    await a.getByRole("button", { name: "Find NFT" }).click()
    await a.locator(`text=Results for “${planter.email}”`).waitFor()
    const badge = a.locator("[data-testid^=membership-row-1-]")
    for (const [button, status] of [["Revoke recognition", "revoked"], ["Restore", "restored"]]) {
      answers.push("1", "QA-UI-2")
      await badge.getByRole("button", { name: button }).click()
      await a.locator("[role=status]", { hasText: `Status is now ${status}.` }).waitFor()
    }
    await badge.locator("summary", { hasText: "status on chain · 2 changes" }).click()
    check("admin found the member by email, revoked and restored the badge, and sees both changes", await badge.locator("text=/case QA-UI-2/").count() > 0)
    const certRow = a.locator("[data-testid^=certificate-row-]").first()
    const certId = (await certRow.innerText()).match(/NTR-CERT-\d+/)![0]
    answers.push("2", "QA-UI-3")
    await certRow.locator("select").selectOption("at_risk")
    await a.locator("[role=status]", { hasText: "Status is now at risk." }).waitFor()
    check("admin changed the certificate to At Risk, on chain", true)
    const visitor = await (await browser.newContext()).newPage()
    await visitor.goto(`${APP}/verify?ref=${certId}`)
    const result = visitor.locator("[data-testid=verify-result]")
    await result.waitFor({ timeout: 60_000 })
    const shown = await result.innerText()
    check("a signed-out visitor can verify it: live owner, status, tree and approvals", shown.includes(planter.key.publicKey.toBase58()) && /at risk/i.test(shown) && /2 Nature Heroes/.test(shown) && !shown.includes("6.5244"))
    await visitor.screenshot({ path: `${OUT}/verify.png`, fullPage: true })
    await planter.page.goto(`${APP}/dashboard/admin`)
    check("an ordinary user is refused the admin page", await planter.page.locator("text=Admin access required.").waitFor().then(() => true))
    await a.screenshot({ path: `${OUT}/admin.png`, fullPage: true })
    check("no page crashed with a script error", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "))
  } catch (e) {
    bad++
    console.log("STOPPED", (e as Error).message.slice(0, 700))
    for (const [i, c] of browser.contexts().entries()) await c.pages()[0]?.screenshot({ path: `${OUT}/fail-${i}.png`, fullPage: true }).catch(() => {})
  }
  if (planter) {
    const left = await connection.getBalance(planter.key.publicKey)
    if (left > 5000) await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: planter.key.publicKey, toPubkey: authority.publicKey, lamports: left - 5000 })), [planter.key]).catch(() => {})
  }
  await browser.close()
  console.log(`screenshots in ${OUT}`)
  console.log(`${n} passed, ${bad} failed · authority ${(await connection.getBalance(authority.publicKey)) / 1e9} SOL · treasury ${(await connection.getBalance(treasury.publicKey)) / 1e9} SOL`)
  process.exit(bad ? 1 : 0)
})()
