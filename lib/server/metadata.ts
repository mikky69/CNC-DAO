import "./guard"

/**
 * Official metadata builders. Every field is produced server-side from
 * validated data: clients cannot supply arbitrary official metadata.
 * Schema documented in docs/metadata.md.
 */

export const LEGAL_NOTICE =
  "This certificate records a tree planting verified by two independent Naturre Nature Heroes. " +
  "It does not by itself confer carbon credits, financial returns, DAO voting rights, or ownership of land or of the tree."

export type ClanMetadataInput = {
  categoryId: number
  categoryName: string
  symbol: string
  guardianTitle: string
  imageCid: string
  imageSha256: string
  traits: Record<string, string>
  provenance: { jobId: string; provider: string; model: string; templateSha256: string[]; generatedAt: string }
}

export function buildClanMetadata(i: ClanMetadataInput) {
  return {
    name: `${i.categoryName} Clan Identity`,
    symbol: i.symbol,
    description: `Permanent, non-transferable Naturre ${i.categoryName} Clan Identity. Recognises the holder as a ${i.guardianTitle}.`,
    image: `ipfs://${i.imageCid}`,
    attributes: [
      { trait_type: "Badge Type", value: "Clan Identity" },
      { trait_type: "Clan", value: i.categoryName },
      { trait_type: "Guardian Title", value: i.guardianTitle },
      { trait_type: "Transferability", value: "Non-transferable" },
      ...Object.entries(i.traits).map(([k, v]) => ({ trait_type: k[0].toUpperCase() + k.slice(1), value: v })),
    ],
    properties: {
      category: "image",
      files: [{ uri: `ipfs://${i.imageCid}`, type: "image/png", sha256: i.imageSha256 }],
      naturre: { schema: "naturre.clan.v1", categoryId: i.categoryId, provenance: i.provenance },
    },
  }
}

export type TreePublicMetadataInput = {
  treeIdHex: string
  name: string
  species: string
  region: string
  coarseLat: number
  coarseLng: number
  plantingDate: string | null
  community: string | null
  projectType: number
  evidenceHashHex: string
  locationCommitmentHex: string
}

/** Public tree record. Precise GPS, photos and personal data are NOT included. */
export function buildTreePublicMetadata(i: TreePublicMetadataInput) {
  return {
    schema: "naturre.tree.v1",
    treeId: i.treeIdHex,
    name: i.name,
    species: i.species,
    region: i.region,
    location: { lat: i.coarseLat, lng: i.coarseLng, precision: "0.1deg" },
    plantingDate: i.plantingDate,
    community: i.community,
    projectType: i.projectType,
    evidenceHash: i.evidenceHashHex,
    locationCommitment: i.locationCommitmentHex,
  }
}

export type CertificateMetadataInput = {
  certificateId: string
  certificateNumber: number
  treeIdHex: string
  treePda: string
  species: string
  region: string
  plantingDate: string | null
  verifiedAt: string
  approvals: number
  treeMetadataCid: string
  imageUri: string | null
}

export function buildCertificateMetadata(i: CertificateMetadataInput) {
  return {
    name: `Naturre Tree Certificate #${String(i.certificateNumber).padStart(6, "0")}`,
    symbol: "NTRCERT",
    description: `Naturre Tree Certificate ${i.certificateId} for a verified ${i.species} planting in ${i.region}.`,
    ...(i.imageUri ? { image: i.imageUri } : {}),
    attributes: [
      { trait_type: "Certificate ID", value: i.certificateId },
      { trait_type: "Tree ID", value: i.treeIdHex },
      { trait_type: "Species", value: i.species },
      { trait_type: "Region", value: i.region },
      ...(i.plantingDate ? [{ trait_type: "Planting Date", value: i.plantingDate }] : []),
      { trait_type: "Verified At", value: i.verifiedAt },
      { trait_type: "Nature Hero Approvals", value: i.approvals },
    ],
    properties: {
      naturre: {
        schema: "naturre.certificate.v1",
        treeRecord: i.treePda,
        treeMetadata: `ipfs://${i.treeMetadataCid}`,
        legalNotice: LEGAL_NOTICE,
        lifecycle: "Status is recorded on-chain (Active / At Risk / Deceased / Replaced / Revoked); check the certificate record.",
      },
    },
  }
}
