/** Throws if a server-only module is ever bundled into browser code. */
if (typeof window !== "undefined") {
  throw new Error("lib/server/* must never be imported from client code")
}
export {}
