// @vitest-environment node
import { describe, expect, it } from "vitest"
import { Keypair, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js"
import { assertMintMatchesQuote, assertRefundMatches } from "@/lib/solana/client"
import { MEMO_PROGRAM_ID, MPL_CORE_PROGRAM_ID } from "@/lib/solana/config"

const user = Keypair.generate().publicKey
const treasury = Keypair.generate().publicKey
const pay = (lamports: number, from = user) => SystemProgram.transfer({ fromPubkey: from, toPubkey: treasury, lamports })
const core = new TransactionInstruction({ programId: MPL_CORE_PROGRAM_ID, keys: [], data: Buffer.alloc(1) })
const check = (fee: number, ...ixs: TransactionInstruction[]) => () => assertMintMatchesQuote(new Transaction().add(...ixs), user, fee)

describe("browser check before signing a mint", () => {
  it("accepts exactly the quoted fee plus one Core mint", () => {
    expect(check(5, pay(5), core)).not.toThrow()
    expect(check(0, pay(0), core)).not.toThrow()
  })
  it("refuses a different fee, extra transfers or another program", () => {
    expect(check(5, pay(6), core)).toThrow("does not match")
    expect(check(5, pay(5), pay(5), core)).toThrow("does not match")
    expect(check(5, pay(5), new TransactionInstruction({ programId: treasury, keys: [], data: Buffer.alloc(1) }))).toThrow("does not match")
    expect(check(5, core)).toThrow("does not match")
  })
})

describe("browser check before the treasury signs a refund", () => {
  const memo = new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from("naturre-refund:A") })
  const refund = (lamports: number, to = treasury) => SystemProgram.transfer({ fromPubkey: user, toPubkey: to, lamports })
  const verify = (...ixs: TransactionInstruction[]) => () => assertRefundMatches(new Transaction().add(...ixs), user, treasury.toBase58(), 5)
  it("accepts only the shown amount to the shown wallet", () => {
    expect(verify(refund(5), memo)).not.toThrow()
    expect(verify(refund(6), memo)).toThrow("does not match")
    expect(verify(refund(5, Keypair.generate().publicKey), memo)).toThrow("does not match")
    expect(verify(refund(5), memo, refund(5))).toThrow("does not match")
  })
})
