/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/naturre.json`.
 */
export type Naturre = {
  "address": "E6wG3g53YnSuzgzrpJF9zFXFGh7dhraSGejKpRQETjUp",
  "metadata": {
    "name": "naturre",
    "version": "0.2.0",
    "spec": "0.1.0",
    "description": "Naturre Tree Certificate NFT program (tree registry, Nature Hero verification, certificate lifecycle)"
  },
  "instructions": [
    {
      "name": "acceptSuperAdmin",
      "discriminator": [
        114,
        111,
        1,
        254,
        112,
        220,
        59,
        209
      ],
      "accounts": [
        {
          "name": "newSuperAdmin",
          "signer": true
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "approveValidator",
      "discriminator": [
        185,
        132,
        52,
        190,
        111,
        119,
        13,
        252
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "validator"
        },
        {
          "name": "validatorProfile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  108,
                  105,
                  100,
                  97,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "validator"
              }
            ]
          }
        },
        {
          "name": "badgeAsset",
          "writable": true,
          "signer": true,
          "optional": true
        },
        {
          "name": "mplCoreProgram",
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "badgeName",
          "type": {
            "option": "string"
          }
        },
        {
          "name": "badgeUri",
          "type": {
            "option": "string"
          }
        }
      ]
    },
    {
      "name": "claimMilestoneBadge",
      "discriminator": [
        33,
        75,
        117,
        75,
        118,
        217,
        138,
        40
      ],
      "accounts": [
        {
          "name": "user",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "userStats",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  116,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "user"
              }
            ]
          }
        },
        {
          "name": "badgeAsset",
          "writable": true,
          "signer": true
        },
        {
          "name": "milestoneCollection",
          "writable": true
        },
        {
          "name": "mplCoreProgram",
          "address": "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "tier",
          "type": "u8"
        }
      ]
    },
    {
      "name": "initializeMilestoneCollection",
      "discriminator": [
        27,
        70,
        193,
        187,
        166,
        185,
        27,
        188
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "collection",
          "writable": true,
          "signer": true
        },
        {
          "name": "mplCoreProgram",
          "address": "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "uri",
          "type": "string"
        }
      ]
    },
    {
      "name": "initializeProtocol",
      "discriminator": [
        188,
        233,
        252,
        106,
        134,
        146,
        202,
        91
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "programData",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  194,
                  173,
                  47,
                  118,
                  173,
                  51,
                  190,
                  69,
                  92,
                  154,
                  217,
                  246,
                  208,
                  207,
                  2,
                  86,
                  192,
                  198,
                  36,
                  2,
                  106,
                  129,
                  79,
                  232,
                  96,
                  137,
                  186,
                  47,
                  41,
                  70,
                  230,
                  245
                ]
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                2,
                168,
                246,
                145,
                78,
                136,
                161,
                176,
                226,
                16,
                21,
                62,
                247,
                99,
                174,
                43,
                0,
                194,
                185,
                61,
                22,
                193,
                36,
                210,
                192,
                83,
                122,
                16,
                4,
                128,
                0,
                0
              ]
            }
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "initializeProtocolParams"
            }
          }
        }
      ]
    },
    {
      "name": "initializeTreeCollection",
      "discriminator": [
        27,
        174,
        161,
        104,
        65,
        74,
        108,
        28
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "writable": true,
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "collection",
          "writable": true,
          "signer": true
        },
        {
          "name": "mplCoreProgram",
          "address": "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "name",
          "type": "string"
        },
        {
          "name": "uri",
          "type": "string"
        }
      ]
    },
    {
      "name": "mintCertificate",
      "discriminator": [
        53,
        2,
        104,
        84,
        51,
        197,
        179,
        10
      ],
      "accounts": [
        {
          "name": "holder",
          "docs": [
            "Receives the certificate (attested linked wallet of the registering account)."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "attestor",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "tree_record.tree_id",
                "account": "treeRecord"
              }
            ]
          }
        },
        {
          "name": "certificate",
          "docs": [
            "One certificate per tree, ever."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  101,
                  114,
                  116,
                  105,
                  102,
                  105,
                  99,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "treeRecord"
              }
            ]
          }
        },
        {
          "name": "clanMembership",
          "docs": [
            "Clan Identity membership (owner = naturre_clan program, checked by Anchor)."
          ],
          "optional": true
        },
        {
          "name": "voteA",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  111,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "treeRecord"
              },
              {
                "kind": "account",
                "path": "vote_a.validator",
                "account": "voteRecord"
              }
            ]
          }
        },
        {
          "name": "voteB",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  111,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "treeRecord"
              },
              {
                "kind": "account",
                "path": "vote_b.validator",
                "account": "voteRecord"
              }
            ]
          }
        },
        {
          "name": "validatorA",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  108,
                  105,
                  100,
                  97,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "vote_a.validator",
                "account": "voteRecord"
              }
            ]
          }
        },
        {
          "name": "validatorB",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  108,
                  105,
                  100,
                  97,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "vote_b.validator",
                "account": "voteRecord"
              }
            ]
          }
        },
        {
          "name": "userStats",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  116,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "tree_record.planter",
                "account": "treeRecord"
              }
            ]
          }
        },
        {
          "name": "collection",
          "writable": true
        },
        {
          "name": "nftAsset",
          "writable": true,
          "signer": true
        },
        {
          "name": "mplCoreProgram",
          "address": "CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "mintCertificateArgs"
            }
          }
        }
      ]
    },
    {
      "name": "proposeSuperAdmin",
      "discriminator": [
        80,
        171,
        2,
        16,
        2,
        94,
        240,
        159
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "proposed",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "restoreCertificate",
      "discriminator": [
        135,
        26,
        101,
        38,
        229,
        22,
        39,
        249
      ],
      "accounts": [
        {
          "name": "lifecycleAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "certificate",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  101,
                  114,
                  116,
                  105,
                  102,
                  105,
                  99,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "certificate.tree",
                "account": "certificateRecord"
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "writable": true
        },
        {
          "name": "statusRecord",
          "writable": true
        },
        {
          "name": "replacementTree",
          "docs": [
            "Required for -> Replaced: a registered tree whose `replaces` points at `tree_record`."
          ],
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "reasonCode",
          "type": "u16"
        },
        {
          "name": "caseRef",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "reviewTree",
      "discriminator": [
        96,
        126,
        200,
        49,
        214,
        213,
        94,
        64
      ],
      "accounts": [
        {
          "name": "validator",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "validatorProfile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  108,
                  105,
                  100,
                  97,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "validator"
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  101,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "tree_record.tree_id",
                "account": "treeRecord"
              }
            ]
          }
        },
        {
          "name": "voteRecord",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  111,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "treeRecord"
              },
              {
                "kind": "account",
                "path": "validator"
              }
            ]
          }
        },
        {
          "name": "userStats",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  116,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "tree_record.planter",
                "account": "treeRecord"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "approve",
          "type": "bool"
        },
        {
          "name": "fieldEvidenceHash",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "revokeCertificate",
      "discriminator": [
        236,
        5,
        130,
        119,
        9,
        164,
        130,
        122
      ],
      "accounts": [
        {
          "name": "lifecycleAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "certificate",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  101,
                  114,
                  116,
                  105,
                  102,
                  105,
                  99,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "certificate.tree",
                "account": "certificateRecord"
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "writable": true
        },
        {
          "name": "statusRecord",
          "writable": true
        },
        {
          "name": "replacementTree",
          "docs": [
            "Required for -> Replaced: a registered tree whose `replaces` points at `tree_record`."
          ],
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "reasonCode",
          "type": "u16"
        },
        {
          "name": "caseRef",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "revokeValidator",
      "discriminator": [
        240,
        45,
        235,
        3,
        39,
        165,
        40,
        101
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "validator"
        },
        {
          "name": "validatorProfile",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  108,
                  105,
                  100,
                  97,
                  116,
                  111,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "validator"
              }
            ]
          }
        },
        {
          "name": "badgeAsset",
          "writable": true,
          "optional": true
        },
        {
          "name": "mplCoreProgram",
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "setCertificateFeeMode",
      "discriminator": [
        218,
        134,
        72,
        240,
        105,
        46,
        237,
        207
      ],
      "accounts": [
        {
          "name": "feeAuthority",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "mode",
          "type": "u8"
        }
      ]
    },
    {
      "name": "setRole",
      "discriminator": [
        77,
        78,
        62,
        233,
        192,
        61,
        199,
        190
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "role",
          "type": {
            "defined": {
              "name": "role"
            }
          }
        },
        {
          "name": "newAuthority",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "setVerificationPolicy",
      "discriminator": [
        194,
        195,
        219,
        76,
        145,
        16,
        114,
        152
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "requiredApprovals",
          "type": "u8"
        },
        {
          "name": "requireClanMembership",
          "type": "bool"
        }
      ]
    },
    {
      "name": "submitTree",
      "discriminator": [
        71,
        24,
        211,
        243,
        34,
        233,
        34,
        168
      ],
      "accounts": [
        {
          "name": "planter",
          "writable": true,
          "signer": true
        },
        {
          "name": "attestor",
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "docs": [
            "Global uniqueness: one record per Tree ID, independent of wallet."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  116,
                  114,
                  101,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "args.tree_id"
              }
            ]
          }
        },
        {
          "name": "evidenceRecord",
          "docs": [
            "Evidence bundles cannot be reused across trees."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  118,
                  105,
                  100,
                  101,
                  110,
                  99,
                  101
                ]
              },
              {
                "kind": "arg",
                "path": "args.evidence_hash"
              }
            ]
          }
        },
        {
          "name": "userStats",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114,
                  95,
                  115,
                  116,
                  97,
                  116,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "planter"
              }
            ]
          }
        },
        {
          "name": "originalTree",
          "docs": [
            "Required iff `args.replaces` is set."
          ],
          "writable": true,
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "args",
          "type": {
            "defined": {
              "name": "submitTreeArgs"
            }
          }
        }
      ]
    },
    {
      "name": "updateCertificateStatus",
      "discriminator": [
        50,
        112,
        13,
        252,
        223,
        198,
        184,
        177
      ],
      "accounts": [
        {
          "name": "lifecycleAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "protocolConfig"
          ]
        },
        {
          "name": "protocolConfig",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "certificate",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  101,
                  114,
                  116,
                  105,
                  102,
                  105,
                  99,
                  97,
                  116,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "certificate.tree",
                "account": "certificateRecord"
              }
            ]
          }
        },
        {
          "name": "treeRecord",
          "writable": true
        },
        {
          "name": "statusRecord",
          "writable": true
        },
        {
          "name": "replacementTree",
          "docs": [
            "Required for -> Replaced: a registered tree whose `replaces` points at `tree_record`."
          ],
          "optional": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "to",
          "type": {
            "defined": {
              "name": "certificateStatus"
            }
          }
        },
        {
          "name": "reasonCode",
          "type": "u16"
        },
        {
          "name": "caseRef",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "updatePause",
      "discriminator": [
        6,
        56,
        103,
        134,
        181,
        122,
        69,
        108
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true
        },
        {
          "name": "protocolConfig",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "isPaused",
          "type": "bool"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "certificateRecord",
      "discriminator": [
        250,
        87,
        4,
        127,
        86,
        3,
        52,
        240
      ]
    },
    {
      "name": "certificateStatusRecord",
      "discriminator": [
        49,
        189,
        168,
        33,
        89,
        124,
        92,
        177
      ]
    },
    {
      "name": "evidenceRecord",
      "discriminator": [
        221,
        242,
        76,
        137,
        184,
        94,
        80,
        225
      ]
    },
    {
      "name": "membership",
      "discriminator": [
        231,
        141,
        180,
        98,
        109,
        168,
        175,
        166
      ]
    },
    {
      "name": "protocolConfig",
      "discriminator": [
        207,
        91,
        250,
        28,
        152,
        179,
        215,
        209
      ]
    },
    {
      "name": "treeRecord",
      "discriminator": [
        43,
        207,
        203,
        192,
        5,
        108,
        182,
        100
      ]
    },
    {
      "name": "userStats",
      "discriminator": [
        176,
        223,
        136,
        27,
        122,
        79,
        32,
        227
      ]
    },
    {
      "name": "validatorProfile",
      "discriminator": [
        50,
        223,
        146,
        114,
        220,
        208,
        127,
        86
      ]
    },
    {
      "name": "voteRecord",
      "discriminator": [
        112,
        9,
        123,
        165,
        234,
        9,
        157,
        167
      ]
    }
  ],
  "events": [
    {
      "name": "certificateMinted",
      "discriminator": [
        206,
        5,
        28,
        151,
        162,
        190,
        89,
        143
      ]
    },
    {
      "name": "certificateStatusChanged",
      "discriminator": [
        202,
        24,
        9,
        144,
        11,
        247,
        144,
        170
      ]
    },
    {
      "name": "configUpdated",
      "discriminator": [
        40,
        241,
        230,
        122,
        11,
        19,
        198,
        194
      ]
    },
    {
      "name": "milestoneBadgeClaimed",
      "discriminator": [
        175,
        74,
        25,
        104,
        17,
        193,
        117,
        72
      ]
    },
    {
      "name": "milestoneCollectionInitialized",
      "discriminator": [
        60,
        14,
        96,
        194,
        178,
        45,
        141,
        175
      ]
    },
    {
      "name": "milestoneReached",
      "discriminator": [
        184,
        36,
        151,
        97,
        165,
        74,
        252,
        130
      ]
    },
    {
      "name": "protocolInitialized",
      "discriminator": [
        173,
        122,
        168,
        254,
        9,
        118,
        76,
        132
      ]
    },
    {
      "name": "protocolPauseToggled",
      "discriminator": [
        3,
        52,
        40,
        57,
        84,
        61,
        7,
        199
      ]
    },
    {
      "name": "roleUpdated",
      "discriminator": [
        155,
        222,
        44,
        187,
        5,
        65,
        10,
        212
      ]
    },
    {
      "name": "superAdminAccepted",
      "discriminator": [
        168,
        116,
        250,
        7,
        111,
        56,
        184,
        103
      ]
    },
    {
      "name": "superAdminProposed",
      "discriminator": [
        36,
        133,
        89,
        167,
        98,
        3,
        222,
        124
      ]
    },
    {
      "name": "treeCollectionInitialized",
      "discriminator": [
        193,
        118,
        100,
        165,
        144,
        100,
        168,
        12
      ]
    },
    {
      "name": "treeReviewed",
      "discriminator": [
        248,
        155,
        97,
        203,
        40,
        143,
        0,
        130
      ]
    },
    {
      "name": "treeSubmitted",
      "discriminator": [
        49,
        149,
        216,
        73,
        178,
        80,
        236,
        155
      ]
    },
    {
      "name": "validatorApproved",
      "discriminator": [
        113,
        174,
        253,
        190,
        176,
        230,
        77,
        194
      ]
    },
    {
      "name": "validatorRevoked",
      "discriminator": [
        81,
        26,
        143,
        84,
        223,
        183,
        151,
        59
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "unauthorized",
      "msg": "Unauthorized: signer does not hold the required authority."
    },
    {
      "code": 6001,
      "name": "notUpgradeAuthority",
      "msg": "Signer is not the program upgrade authority."
    },
    {
      "code": 6002,
      "name": "noPendingSuperAdmin",
      "msg": "No pending super admin transfer for this signer."
    },
    {
      "code": 6003,
      "name": "protocolPaused",
      "msg": "Protocol is currently paused by emergency circuit breaker."
    },
    {
      "code": 6004,
      "name": "invalidAttestor",
      "msg": "Attestation signer is not the configured Naturre attestor."
    },
    {
      "code": 6005,
      "name": "validatorNotActive",
      "msg": "Validator is not active or has been revoked."
    },
    {
      "code": 6006,
      "name": "validatorAlreadyActive",
      "msg": "Validator is already active."
    },
    {
      "code": 6007,
      "name": "selfValidationNotAllowed",
      "msg": "Conflict of interest: a planter cannot review their own tree."
    },
    {
      "code": 6008,
      "name": "treeNotPending",
      "msg": "Tree record is not in Pending status and cannot be reviewed."
    },
    {
      "code": 6009,
      "name": "invalidMetadataUri",
      "msg": "Invalid metadata CID or URI."
    },
    {
      "code": 6010,
      "name": "invalidRequiredApprovals",
      "msg": "Required approvals must be between 2 and 5."
    },
    {
      "code": 6011,
      "name": "certificateAlreadyIssued",
      "msg": "A certificate already exists for this tree."
    },
    {
      "code": 6012,
      "name": "treeNotVerified",
      "msg": "Tree record has not reached Verified status."
    },
    {
      "code": 6013,
      "name": "accountMismatch",
      "msg": "Account identity does not match the tree's registering account."
    },
    {
      "code": 6014,
      "name": "invalidAccountHash",
      "msg": "Identity hash must not be zero."
    },
    {
      "code": 6015,
      "name": "clanMembershipRequired",
      "msg": "An active Clan Identity membership is required."
    },
    {
      "code": 6016,
      "name": "clanMembershipRevoked",
      "msg": "Clan Identity membership recognition is revoked."
    },
    {
      "code": 6017,
      "name": "invalidApprovals",
      "msg": "Approval records are invalid, duplicated, or not approvals of this tree."
    },
    {
      "code": 6018,
      "name": "approverRevoked",
      "msg": "An approving Nature Hero is no longer active."
    },
    {
      "code": 6019,
      "name": "milestoneNotReached",
      "msg": "Milestone threshold has not been reached for this tier."
    },
    {
      "code": 6020,
      "name": "milestoneAlreadyClaimed",
      "msg": "Milestone badge has already been claimed for this tier."
    },
    {
      "code": 6021,
      "name": "collectionAlreadyInitialized",
      "msg": "Collection has already been initialized."
    },
    {
      "code": 6022,
      "name": "collectionNotInitialized",
      "msg": "Collection has not been initialized yet."
    },
    {
      "code": 6023,
      "name": "invalidCollection",
      "msg": "Invalid collection account."
    },
    {
      "code": 6024,
      "name": "invalidMilestoneTier",
      "msg": "Invalid milestone tier."
    },
    {
      "code": 6025,
      "name": "invalidMplCoreProgram",
      "msg": "Invalid Metaplex Core program account."
    },
    {
      "code": 6026,
      "name": "invalidStatusTransition",
      "msg": "Invalid certificate status transition."
    },
    {
      "code": 6027,
      "name": "invalidReplacement",
      "msg": "A valid replacement tree that references this tree is required."
    },
    {
      "code": 6028,
      "name": "alreadyReplaced",
      "msg": "The original tree has already been replaced."
    },
    {
      "code": 6029,
      "name": "badgeAccountRequired",
      "msg": "Validator credential badge account must be supplied for revocation."
    },
    {
      "code": 6030,
      "name": "feePolicyNotApproved",
      "msg": "This fee policy has not been approved and cannot be enabled."
    },
    {
      "code": 6031,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow."
    }
  ],
  "types": [
    {
      "name": "certificateMinted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "certificate",
            "type": "pubkey"
          },
          {
            "name": "certificateNumber",
            "type": "u64"
          },
          {
            "name": "treePda",
            "type": "pubkey"
          },
          {
            "name": "treeId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "asset",
            "type": "pubkey"
          },
          {
            "name": "holder",
            "type": "pubkey"
          },
          {
            "name": "accountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "metadataUri",
            "type": "string"
          },
          {
            "name": "approvers",
            "type": {
              "array": [
                "pubkey",
                2
              ]
            }
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "certificateRecord",
      "docs": [
        "One per tree (PDA [\"certificate\", tree_record]). Issuance facts are immutable;",
        "the current holder is the owner of the Core asset, never stored here."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "certificateNumber",
            "type": "u64"
          },
          {
            "name": "tree",
            "type": "pubkey"
          },
          {
            "name": "treeId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "asset",
            "type": "pubkey"
          },
          {
            "name": "initialHolder",
            "type": "pubkey"
          },
          {
            "name": "issuedToAccountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "metadataUri",
            "type": "string"
          },
          {
            "name": "issuedAt",
            "type": "i64"
          },
          {
            "name": "issuedSlot",
            "type": "u64"
          },
          {
            "name": "verifiedAt",
            "type": "i64"
          },
          {
            "name": "approvers",
            "type": {
              "array": [
                "pubkey",
                2
              ]
            }
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "certificateStatus"
              }
            }
          },
          {
            "name": "statusBeforeRevocation",
            "type": {
              "option": {
                "defined": {
                  "name": "certificateStatus"
                }
              }
            }
          },
          {
            "name": "statusSeq",
            "type": "u32"
          },
          {
            "name": "lastStatusChangeAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "certificateStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "atRisk"
          },
          {
            "name": "deceased"
          },
          {
            "name": "replaced"
          },
          {
            "name": "revoked"
          }
        ]
      }
    },
    {
      "name": "certificateStatusChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "certificate",
            "type": "pubkey"
          },
          {
            "name": "treePda",
            "type": "pubkey"
          },
          {
            "name": "from",
            "type": {
              "defined": {
                "name": "certificateStatus"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "certificateStatus"
              }
            }
          },
          {
            "name": "reasonCode",
            "type": "u16"
          },
          {
            "name": "caseRef",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "replacementTree",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "seq",
            "type": "u32"
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "certificateStatusRecord",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "certificate",
            "type": "pubkey"
          },
          {
            "name": "seq",
            "type": "u32"
          },
          {
            "name": "from",
            "type": {
              "defined": {
                "name": "certificateStatus"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "certificateStatus"
              }
            }
          },
          {
            "name": "reasonCode",
            "type": "u16"
          },
          {
            "name": "caseRef",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "replacementTree",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "timestamp",
            "type": "i64"
          },
          {
            "name": "slot",
            "type": "u64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "configUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "requiredApprovals",
            "type": "u8"
          },
          {
            "name": "requireClanMembership",
            "type": "bool"
          },
          {
            "name": "certificateFeeMode",
            "type": "u8"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "evidenceRecord",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tree",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "initializeProtocolParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "verifierManager",
            "type": "pubkey"
          },
          {
            "name": "lifecycleAuthority",
            "type": "pubkey"
          },
          {
            "name": "pauseAuthority",
            "type": "pubkey"
          },
          {
            "name": "feeAuthority",
            "type": "pubkey"
          },
          {
            "name": "attestor",
            "type": "pubkey"
          },
          {
            "name": "requiredApprovals",
            "type": "u8"
          },
          {
            "name": "requireClanMembership",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "membership",
      "docs": [
        "Permanent record: one per (Naturre account hash, category). Never closed."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "accountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "serial",
            "type": "u32"
          },
          {
            "name": "wallet",
            "docs": [
              "Wallet that minted (initial holder). Current holder is derived from the token account."
            ],
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "metadataUri",
            "type": "string"
          },
          {
            "name": "mintedAt",
            "type": "i64"
          },
          {
            "name": "mintedSlot",
            "type": "u64"
          },
          {
            "name": "feePaidLamports",
            "type": "u64"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "membershipStatus"
              }
            }
          },
          {
            "name": "statusSeq",
            "type": "u32"
          },
          {
            "name": "revocationCount",
            "type": "u16"
          },
          {
            "name": "restorationCount",
            "type": "u16"
          },
          {
            "name": "lastStatusChangeAt",
            "type": "i64"
          },
          {
            "name": "lastReasonCode",
            "type": "u16"
          },
          {
            "name": "lastCaseRef",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "lastActor",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "membershipStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "active"
          },
          {
            "name": "revoked"
          },
          {
            "name": "restored"
          }
        ]
      }
    },
    {
      "name": "milestoneBadgeClaimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "badgeAsset",
            "type": "pubkey"
          },
          {
            "name": "tier",
            "type": "u8"
          },
          {
            "name": "treesVerified",
            "type": "u32"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "milestoneCollectionInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "collection",
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "uri",
            "type": "string"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "milestoneReached",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "tier",
            "type": "u8"
          },
          {
            "name": "totalVerifiedTrees",
            "type": "u32"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "mintCertificateArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "accountHash",
            "docs": [
              "Attested Naturre identity of the minting account."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "metadataUri",
            "docs": [
              "ipfs:// certificate metadata produced by Naturre from the approved tree record."
            ],
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "protocolConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "superAdmin",
            "type": "pubkey"
          },
          {
            "name": "pendingSuperAdmin",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "verifierManager",
            "docs": [
              "Approves/revokes Nature Hero verifiers."
            ],
            "type": "pubkey"
          },
          {
            "name": "lifecycleAuthority",
            "docs": [
              "Certificate lifecycle moderation (status changes, revoke/restore)."
            ],
            "type": "pubkey"
          },
          {
            "name": "pauseAuthority",
            "type": "pubkey"
          },
          {
            "name": "feeAuthority",
            "docs": [
              "Fee policy authority (no fee policy is approved yet)."
            ],
            "type": "pubkey"
          },
          {
            "name": "attestor",
            "docs": [
              "Naturre backend key co-signing registrations/mints after verifying account + wallet link."
            ],
            "type": "pubkey"
          },
          {
            "name": "requiredApprovals",
            "type": "u8"
          },
          {
            "name": "requireClanMembership",
            "type": "bool"
          },
          {
            "name": "isPaused",
            "type": "bool"
          },
          {
            "name": "treeCollection",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "badgeCollection",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "treeCount",
            "type": "u64"
          },
          {
            "name": "certificateCount",
            "type": "u64"
          },
          {
            "name": "certificateFeeMode",
            "docs": [
              "0 = Disabled. No other certificate fee policy is approved."
            ],
            "type": "u8"
          },
          {
            "name": "createdAt",
            "type": "i64"
          },
          {
            "name": "updatedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                64
              ]
            }
          }
        ]
      }
    },
    {
      "name": "protocolInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "superAdmin",
            "type": "pubkey"
          },
          {
            "name": "attestor",
            "type": "pubkey"
          },
          {
            "name": "requiredApprovals",
            "type": "u8"
          },
          {
            "name": "requireClanMembership",
            "type": "bool"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "protocolPauseToggled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "isPaused",
            "type": "bool"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "role",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "verifierManager"
          },
          {
            "name": "lifecycle"
          },
          {
            "name": "pause"
          },
          {
            "name": "fee"
          },
          {
            "name": "attestor"
          }
        ]
      }
    },
    {
      "name": "roleUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "role"
              }
            }
          },
          {
            "name": "previous",
            "type": "pubkey"
          },
          {
            "name": "newAuthority",
            "type": "pubkey"
          },
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "submitTreeArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "treeId",
            "docs": [
              "Globally unique Tree ID = sha256(\"naturre:tree:v1:\" || canonical tree UUID), assigned by Naturre."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "planterAccountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "evidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "locationCommitment",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "projectType",
            "type": "u8"
          },
          {
            "name": "metadataCid",
            "type": "string"
          },
          {
            "name": "replaces",
            "docs": [
              "Original tree PDA when this registration is a replacement planting."
            ],
            "type": {
              "option": "pubkey"
            }
          }
        ]
      }
    },
    {
      "name": "superAdminAccepted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "previous",
            "type": "pubkey"
          },
          {
            "name": "newSuperAdmin",
            "type": "pubkey"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "superAdminProposed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "current",
            "type": "pubkey"
          },
          {
            "name": "proposed",
            "type": "pubkey"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "treeCollectionInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "collection",
            "type": "pubkey"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "uri",
            "type": "string"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "treeRecord",
      "docs": [
        "Globally unique per Tree ID (PDA [\"tree\", tree_id])."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "treeId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "planter",
            "docs": [
              "Registering wallet (attested link to the planter account at submission time)."
            ],
            "type": "pubkey"
          },
          {
            "name": "planterAccountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "evidenceHash",
            "docs": [
              "sha256 of the canonical evidence bundle (photos/video manifest). Globally unique."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "locationCommitment",
            "docs": [
              "sha256(precise GPS || salt). Precise location stays off-chain and access-controlled."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "metadataCid",
            "docs": [
              "CID of the approved *public* tree metadata document."
            ],
            "type": "string"
          },
          {
            "name": "projectType",
            "type": "u8"
          },
          {
            "name": "status",
            "type": {
              "defined": {
                "name": "verificationStatus"
              }
            }
          },
          {
            "name": "approvalsCount",
            "type": "u8"
          },
          {
            "name": "rejectionsCount",
            "type": "u8"
          },
          {
            "name": "submittedAt",
            "type": "i64"
          },
          {
            "name": "verifiedAt",
            "type": {
              "option": "i64"
            }
          },
          {
            "name": "certificate",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "replaces",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "replacedBy",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "treeReviewed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "treePda",
            "type": "pubkey"
          },
          {
            "name": "validator",
            "type": "pubkey"
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "fieldEvidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "approvalsCount",
            "type": "u8"
          },
          {
            "name": "rejectionsCount",
            "type": "u8"
          },
          {
            "name": "newStatus",
            "type": {
              "defined": {
                "name": "verificationStatus"
              }
            }
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "treeSubmitted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "planter",
            "type": "pubkey"
          },
          {
            "name": "treePda",
            "type": "pubkey"
          },
          {
            "name": "treeId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "planterAccountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "evidenceHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "locationCommitment",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "projectType",
            "type": "u8"
          },
          {
            "name": "metadataCid",
            "type": "string"
          },
          {
            "name": "replaces",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "userStats",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "user",
            "type": "pubkey"
          },
          {
            "name": "treesPlanted",
            "type": "u32"
          },
          {
            "name": "treesVerified",
            "type": "u32"
          },
          {
            "name": "nftsMinted",
            "type": "u32"
          },
          {
            "name": "claimedMilestones",
            "type": "u8"
          },
          {
            "name": "firstPlantedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "validatorApproved",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "validator",
            "type": "pubkey"
          },
          {
            "name": "accountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "badgeAsset",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "validatorProfile",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "validator",
            "type": "pubkey"
          },
          {
            "name": "accountHash",
            "docs": [
              "Naturre account identity hash of the Nature Hero (conflict-of-interest checks)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "isActive",
            "type": "bool"
          },
          {
            "name": "approvedAt",
            "type": "i64"
          },
          {
            "name": "approvedBy",
            "type": "pubkey"
          },
          {
            "name": "revokedAt",
            "type": {
              "option": "i64"
            }
          },
          {
            "name": "totalReviewed",
            "type": "u32"
          },
          {
            "name": "totalApproved",
            "type": "u32"
          },
          {
            "name": "totalRejected",
            "type": "u32"
          },
          {
            "name": "lastReviewedAt",
            "type": "i64"
          },
          {
            "name": "badgeAsset",
            "type": {
              "option": "pubkey"
            }
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "reserved",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "validatorRevoked",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "validator",
            "type": "pubkey"
          },
          {
            "name": "badgeBurned",
            "type": "bool"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "verificationStatus",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "pending"
          },
          {
            "name": "verified"
          },
          {
            "name": "rejected"
          }
        ]
      }
    },
    {
      "name": "voteRecord",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "tree",
            "type": "pubkey"
          },
          {
            "name": "validator",
            "type": "pubkey"
          },
          {
            "name": "validatorAccountHash",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "approved",
            "type": "bool"
          },
          {
            "name": "fieldEvidenceHash",
            "docs": [
              "sha256 of the field-verification evidence captured in person."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "votedAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    }
  ]
};
