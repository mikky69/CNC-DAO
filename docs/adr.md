# Architecture Decision Records

## ADR-1 Token standards
Clan badge: Token-2022 NonTransferable + MetadataPointer + TokenMetadata. Soulbound is enforced by the token program, not by convention. Certificate: Metaplex Core asset in a verified collection (transferable; already used by the existing tree NFT code). Two separate programs.

## ADR-2 Account hash instead of PII
HMAC of the Convex user id with a server pepper. Lets programs enforce per-account rules (one badge, no self-approval, distinct approvers) without storing personal data. Cost: the pepper is critical; rotation requires migration.

## ADR-3 Attestor co-signature
The programs cannot see Convex. The attestor key binds an account hash and server-checked preconditions to a transaction. The user wallet remains fee payer and owner. The attestor cannot move user assets; it can only authorise mints/registrations. Rotation is an on-chain authority update.

## ADR-4 Convex is a cache
All state that matters (supply, ownership, votes, status) is on-chain. Convex writes come from verified confirmations or the indexer and can be rebuilt by `indexer:reconcile`.

## ADR-5 Certificate-number reservation
The certificate number comes from on-chain `certificate_count`. To keep the number shown in metadata equal to the number minted, the server allows one outstanding certificate build at a time; the reservation lapses at blockhash expiry. `/api/tx/confirm` checks the landed number matches. Trade-off: throughput of one certificate mint per ~60–90 s.

## ADR-6 Unresolved policy stays disabled
Fees (clan $1-in-SOL, certificate), treasury, refunds, recipient policy, carbon/DAO benefits and lifecycle evidence policy are implemented as interfaces and disabled. Enabling any of them requires an owner decision.
