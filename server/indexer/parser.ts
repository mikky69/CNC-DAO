import { BorshCoder, EventParser } from "@coral-xyz/anchor"
import { PublicKey } from "@solana/web3.js"
import { normalize } from "./normalize"

export type ProgramName = "naturre" | "naturre_clan"
export type ParsedEvent = { program: ProgramName; name: string; eventIndex: number; data: Record<string, any> }

/**
 * Parses Anchor events for both Naturre programmes from one transaction's
 * logs. EventParser tracks the invocation stack, so an event is attributed
 * only to the programme that actually emitted it (CPI-safe).
 */
export class NaturreLogParser {
  private parsers: { program: ProgramName; parser: EventParser }[]

  constructor(programs: { program: ProgramName; programId: PublicKey; idl: any }[]) {
    this.parsers = programs.map((p) => ({
      program: p.program,
      parser: new EventParser(p.programId, new BorshCoder({ ...p.idl, address: p.programId.toBase58() })),
    }))
  }

  parse(logs: string[]): ParsedEvent[] {
    const out: ParsedEvent[] = []
    let index = 0
    for (const { program, parser } of this.parsers) {
      for (const ev of parser.parseLogs(logs)) {
        out.push({ program, name: ev.name, eventIndex: index++, data: normalize(ev.data) })
      }
    }
    return out
  }
}
