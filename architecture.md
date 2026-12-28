# CNC DAO — Architecture

This document describes how the CNC DAO app is built today and how the pieces
fit together. NFTs are covered in the
[blockchain integration guide](docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md).

---

## 1. High-level overview

CNC DAO is a regenerative-finance web app: people register real trees, Nature
Heroes verify them, and the planter of a verified tree can mint a Tree
Certificate NFT on Solana.

The app is a **Next.js 14 (App Router) frontend** with a **Convex backend**
(database + server functions). NFTs are Metaplex Core assets built by the
Next.js API routes; there is no custom Solana program.

**Current data flow:**

```
Browser (Next.js client components)
   │  useMutation / useQuery (convex/react)
   ▼
Convex server functions (convex/*.ts)
   │  read/write
   ▼
Convex database (tables defined in convex/schema.ts)

NFT actions: Browser → Next.js API routes (app/api) → Convex rules, IPFS, Solana
```

The browser caches basic profile details so the UI can render quickly. Convex
checks every request, so the cache is not a security boundary.

---

## 2. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 (App Router), React 18 |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Backend / DB | Convex (`convex` npm package) |
| Social auth | NextAuth (Google) |
| Maps | `leaflet` / `react-leaflet` (OSM + Esri satellite) |
| Globe | `d3-geo`, `topojson-client`, `world-atlas` |
| Chain | Solana, Metaplex Core (Devnet or localnet) |
| Deploy | Vercel (auto-deploy on push to `main`) |

---

## 3. Directory structure

```
app/
  layout.tsx                 Root layout: fonts + Convex + NextAuth providers
  page.tsx                   Homepage (hero, how-it-works, NFT, registry)
  map/page.tsx               Global map (2D registry + OSM + globe)
  tree-reg/page.tsx          Tree registration form (multi-step)
  nature-heroes/page.tsx     Nature Heroes info
  nature-heroes/apply/page.tsx  Nature Hero application form  → Convex
  campaigns/page.tsx         Browse campaigns  → Convex query
  campaigns/new/page.tsx     Create campaign (role-gated)  → Convex mutation
  connect-wallet/page.tsx    Wallet sign-in with a signed message
  auth/page.tsx              Email/password login + register  → Convex
  contact/page.tsx           Contact form (not yet wired)
  verify/page.tsx            Public Tree Certificate check
  privacy-policy/page.tsx
  dashboard/
    page.tsx                 Overview (stats, quick links, recent trees)
    profile/page.tsx         Profile edit (avatar/name/bio)  → Convex
    badges/page.tsx          Badges view
    verification/page.tsx    Nature Hero review queue (signed votes)
    clan/page.tsx            Clan artwork and Clan Identity mint
    certificates/page.tsx    Evidence, submission and Tree Certificate mint
    nft/page.tsx             Minted certificates
    admin/page.tsx           Artwork review and NFT status changes
    users/page.tsx           Admin user management  → Convex
providers/
  ConvexProvider.tsx         Lazy-loads the Convex client provider
  ConvexClientInner.tsx      Creates ConvexReactClient from NEXT_PUBLIC_CONVEX_URL
components/
  Header.tsx / MobileNav.tsx / Footer.tsx
  WalletButton.tsx           Connect/connected-state button (reads session cache)
  DashboardShell.tsx         Authenticated layout (sidebar + top bar)
  TreeMap.tsx / OSMTreeMap.tsx / DotGlobe.tsx   Tree visualizations
  Icons.tsx / Reveal.tsx / FlipCard.tsx / Visuals.tsx / ParticleSphere.jsx
convex/
  schema.ts                  Convex tables + indexes
  users.ts                   Auth + user/profile/admin functions
  trees.ts                   Tree registration + verification queue
  natureHeroes.ts            Nature Hero applications + review
  campaigns.ts               Campaign CRUD
  wallets.ts                 Wallet linking and sign-in challenges
  clan.ts / certificates.ts  Clan Identity and Tree Certificate queries, moderation
  admin.ts / refunds.ts      NFT search and history, mint fee refunds
  server.ts                  Functions only the Next.js server may call
  _generated/                Generated API types (run `npx convex codegen`)
lib/
  server/                    Server-only: Core minting, metadata, IPFS, artwork
  mockAuth.ts                Browser profile cache and in-memory access token
  useAuth.ts                 Hooks: signed-in user, session status and token
  registeredTrees.ts         Tree type and map projection helper
  badges.ts                  Badge computation (from session + local trees)
```

---

## 4. Convex backend

### 4.1 Client wiring

`app/layout.tsx` wraps the whole app:

```
<ConvexClientProvider>        ← lazy-loads Convex so it can't crash prerender
  <SessionProvider>           ← next-auth Google session
    {children}
```

`providers/ConvexProvider.tsx` loads `ConvexClientInner.tsx` client-side only.
This matters because pages using `useMutation`/`useQuery` throw if mounted
before the Convex client exists, and server prerendering must not touch
browser-only code.

`NEXT_PUBLIC_CONVEX_URL` must be set in `.env.local`. If it's missing the app
shows a configuration screen instead of crashing.

### 4.2 Schema (`convex/schema.ts`)

- **People:** `users`, `sessions`, `walletLinks`, `walletChallenges`, `natureHeroApplications`
- **Trees:** `trees`, `treeEvidence` (private photos), `validations` (signed Hero votes)
- **NFTs:** `clanCategories`, `clanMemberships`, `certificates`, `nftStatusHistory`, `mintRecords`, `refunds`, `generationJobs`, `ipfsUploads`
- **Other:** `campaigns`, `campaignMembers`, `contactMessages`, `stats`, `auditLogs`, `adminActions`, `rateLimits`

### 4.3 Server functions

Functions that act for a user take a `sessionToken` and check the user's role in
Convex (`convex/lib/auth.ts`). None accepts a user ID as proof of identity.
Functions in `convex/server.ts` also need `NATURRE_SERVER_SECRET`, so only the
Next.js server can call them.

---

## 5. Identity and sessions

Users sign in with email and password, Google, or a signed wallet message. The
session lives in an httpOnly cookie; the page holds a 15-minute access token in
memory. New accounts always start as `user`. Details:
[security section of the guide](docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md#18-security).

---

## 6. Frontend flows

### 6.1 Header

`components/Header.tsx` renders the sticky site header on public pages and
links (How It Works, Global Map, Verification, Campaigns, NFT, Nature
Heroes). `components/WalletButton.tsx` shows either "Connect Wallet" (→
`/connect-wallet`) or the signed-in avatar/menu (dashboard, profile, sign
out/disconnect). `components/MobileNav.tsx` is the mobile hamburger menu.
Authenticated pages that need a persistent sidebar use
`components/DashboardShell.tsx` instead of the site `Header`.

### 6.2 Trees

`app/tree-reg/page.tsx` saves a private draft. The planter adds evidence and
submits it from `/dashboard/certificates`. Two Nature Heroes review it in
`/dashboard/verification`, then the planter can mint the certificate.

### 6.3 Role-gated views

- `/dashboard/verification`: Nature Heroes vote; admins can view.
- `/dashboard/hero-verification`, `/dashboard/users`, `/dashboard/admin`: admins.
- `/campaigns/new`: Nature Heroes and admins.

Pages hide what a role cannot use, and Convex enforces the same rules.

---

## 7. Known gaps

- Devnet only. Steps for Mainnet: [guide, section 21](docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md#21-preparing-mainnet).
- Live video evidence and certificate benefits are not built.

---

## 8. Development commands

```bash
npm install
npm run dev                # http://localhost:3000
npx convex dev             # run Convex locally (needs Convex account/project)
npx convex codegen         # regenerate convex/_generated after changing schema/functions
npm run lint               # next lint
npx tsc --noEmit           # strict type check (matches what `next build` runs)
npm run build              # production build (what Vercel runs)
```

Convex note: after editing `convex/schema.ts` or adding a function file, run
`npx convex codegen` (or `npx convex dev`) so the generated `api`/types used
by the frontend include the new tables/functions.
