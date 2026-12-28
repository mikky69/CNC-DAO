/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as bootstrap from "../bootstrap.js";
import type * as campaigns from "../campaigns.js";
import type * as certificates from "../certificates.js";
import type * as clan from "../clan.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_nftSearch from "../lib/nftSearch.js";
import type * as lib_nftStatus from "../lib/nftStatus.js";
import type * as lib_stats from "../lib/stats.js";
import type * as messages from "../messages.js";
import type * as natureHeroes from "../natureHeroes.js";
import type * as refunds from "../refunds.js";
import type * as seed from "../seed.js";
import type * as server from "../server.js";
import type * as stats from "../stats.js";
import type * as trees from "../trees.js";
import type * as users from "../users.js";
import type * as wallets from "../wallets.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  bootstrap: typeof bootstrap;
  campaigns: typeof campaigns;
  certificates: typeof certificates;
  clan: typeof clan;
  "lib/auth": typeof lib_auth;
  "lib/nftSearch": typeof lib_nftSearch;
  "lib/nftStatus": typeof lib_nftStatus;
  "lib/stats": typeof lib_stats;
  messages: typeof messages;
  natureHeroes: typeof natureHeroes;
  refunds: typeof refunds;
  seed: typeof seed;
  server: typeof server;
  stats: typeof stats;
  trees: typeof trees;
  users: typeof users;
  wallets: typeof wallets;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
