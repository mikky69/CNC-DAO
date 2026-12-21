/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/naturre_clan.json`.
 */
export type NaturreClan = {
  "address": "JYRtGkdzKyGPnUmepVXK2F4QtAWSsjHvFS2CZnJuwrJ",
  "metadata": {
    "name": "naturreClan",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "Naturre Clan Identity NFT (non-transferable Token-2022 badge) program"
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
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
      "name": "initCategory",
      "discriminator": [
        65,
        189,
        58,
        79,
        222,
        156,
        189,
        133
      ],
      "accounts": [
        {
          "name": "configAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "category",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  97,
                  116,
                  101,
                  103,
                  111,
                  114,
                  121
                ]
              },
              {
                "kind": "arg",
                "path": "p.category_id"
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
          "name": "params",
          "type": {
            "defined": {
              "name": "initCategoryParams"
            }
          }
        }
      ]
    },
    {
      "name": "initializeClan",
      "discriminator": [
        188,
        112,
        77,
        102,
        174,
        36,
        147,
        63
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "docs": [
            "ProgramData of this program (PDA of the upgradeable loader seeded by the program id)."
          ],
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  4,
                  126,
                  105,
                  34,
                  28,
                  18,
                  58,
                  180,
                  215,
                  165,
                  143,
                  24,
                  19,
                  138,
                  67,
                  153,
                  66,
                  202,
                  176,
                  136,
                  137,
                  215,
                  142,
                  0,
                  212,
                  99,
                  1,
                  7,
                  158,
                  245,
                  178,
                  147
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
              "name": "initializeClanParams"
            }
          }
        }
      ]
    },
    {
      "name": "mintClanBadge",
      "discriminator": [
        156,
        60,
        215,
        107,
        139,
        157,
        112,
        115
      ],
      "accounts": [
        {
          "name": "wallet",
          "docs": [
            "Wallet that receives the badge and pays rent/fee. Must be the wallet the attestor verified."
          ],
          "writable": true,
          "signer": true
        },
        {
          "name": "attestor",
          "docs": [
            "Naturre attestor co-signature = proof of registered account + verified wallet link."
          ],
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "category",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  97,
                  116,
                  101,
                  103,
                  111,
                  114,
                  121
                ]
              },
              {
                "kind": "arg",
                "path": "args.category_id"
              }
            ]
          }
        },
        {
          "name": "membership",
          "docs": [
            "Permanent entitlement record. `init` fails if the account already claimed this category,",
            "regardless of wallet, token possession, burn or revocation."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  109,
                  98,
                  101,
                  114,
                  115,
                  104,
                  105,
                  112
                ]
              },
              {
                "kind": "arg",
                "path": "args.account_hash"
              },
              {
                "kind": "arg",
                "path": "args.category_id"
              }
            ]
          }
        },
        {
          "name": "badgeMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  97,
                  100,
                  103,
                  101,
                  95,
                  109,
                  105,
                  110,
                  116
                ]
              },
              {
                "kind": "account",
                "path": "membership"
              }
            ]
          }
        },
        {
          "name": "badgeTokenAccount",
          "docs": [
            "which validates the derivation."
          ],
          "writable": true
        },
        {
          "name": "priceUpdate",
          "optional": true
        },
        {
          "name": "treasury",
          "writable": true,
          "optional": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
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
              "name": "mintBadgeArgs"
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
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
      "name": "restoreMembership",
      "discriminator": [
        200,
        128,
        61,
        200,
        162,
        28,
        183,
        118
      ],
      "accounts": [
        {
          "name": "moderationAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "membership",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  109,
                  98,
                  101,
                  114,
                  115,
                  104,
                  105,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "membership.account_hash",
                "account": "membership"
              },
              {
                "kind": "account",
                "path": "membership.category_id",
                "account": "membership"
              }
            ]
          }
        },
        {
          "name": "statusRecord",
          "writable": true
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
      "name": "revokeMembership",
      "discriminator": [
        109,
        67,
        109,
        170,
        189,
        213,
        233,
        204
      ],
      "accounts": [
        {
          "name": "moderationAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "membership",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  101,
                  109,
                  98,
                  101,
                  114,
                  115,
                  104,
                  105,
                  112
                ]
              },
              {
                "kind": "account",
                "path": "membership.account_hash",
                "account": "membership"
              },
              {
                "kind": "account",
                "path": "membership.category_id",
                "account": "membership"
              }
            ]
          }
        },
        {
          "name": "statusRecord",
          "writable": true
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
      "name": "setAuthority",
      "discriminator": [
        133,
        250,
        37,
        21,
        110,
        163,
        26,
        121
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
              "name": "authorityRole"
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
      "name": "setFeeConfig",
      "discriminator": [
        221,
        222,
        52,
        206,
        114,
        198,
        64,
        91
      ],
      "accounts": [
        {
          "name": "feeAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "fee",
          "type": {
            "defined": {
              "name": "feeConfig"
            }
          }
        }
      ]
    },
    {
      "name": "setMaxTotalSupply",
      "discriminator": [
        249,
        164,
        34,
        254,
        160,
        89,
        214,
        12
      ],
      "accounts": [
        {
          "name": "superAdmin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "maxTotalSupply",
          "type": "u32"
        }
      ]
    },
    {
      "name": "setPause",
      "discriminator": [
        63,
        32,
        154,
        2,
        56,
        103,
        79,
        45
      ],
      "accounts": [
        {
          "name": "authority",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
    },
    {
      "name": "updateCategory",
      "discriminator": [
        249,
        192,
        204,
        253,
        57,
        132,
        107,
        44
      ],
      "accounts": [
        {
          "name": "configAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  108,
                  97,
                  110,
                  95,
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
          "name": "category",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  97,
                  116,
                  101,
                  103,
                  111,
                  114,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "category.category_id",
                "account": "clanCategory"
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "enabled",
          "type": "bool"
        },
        {
          "name": "collectionUri",
          "type": {
            "option": "string"
          }
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "clanCategory",
      "discriminator": [
        44,
        43,
        231,
        109,
        23,
        167,
        212,
        203
      ]
    },
    {
      "name": "clanConfig",
      "discriminator": [
        245,
        166,
        210,
        55,
        115,
        5,
        190,
        45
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
      "name": "membershipStatusRecord",
      "discriminator": [
        57,
        171,
        11,
        121,
        39,
        76,
        8,
        242
      ]
    }
  ],
  "events": [
    {
      "name": "authorityUpdated",
      "discriminator": [
        133,
        207,
        24,
        122,
        14,
        234,
        91,
        34
      ]
    },
    {
      "name": "badgeMinted",
      "discriminator": [
        53,
        227,
        68,
        72,
        115,
        78,
        25,
        14
      ]
    },
    {
      "name": "categoryInitialized",
      "discriminator": [
        235,
        251,
        56,
        131,
        184,
        183,
        147,
        224
      ]
    },
    {
      "name": "categoryUpdated",
      "discriminator": [
        127,
        35,
        182,
        218,
        11,
        225,
        65,
        230
      ]
    },
    {
      "name": "clanInitialized",
      "discriminator": [
        101,
        54,
        6,
        239,
        75,
        180,
        214,
        192
      ]
    },
    {
      "name": "feeCharged",
      "discriminator": [
        10,
        15,
        44,
        253,
        165,
        0,
        86,
        248
      ]
    },
    {
      "name": "feeConfigUpdated",
      "discriminator": [
        45,
        50,
        42,
        173,
        193,
        67,
        52,
        244
      ]
    },
    {
      "name": "maxTotalSupplyUpdated",
      "discriminator": [
        184,
        34,
        114,
        10,
        170,
        30,
        0,
        50
      ]
    },
    {
      "name": "membershipRegistered",
      "discriminator": [
        106,
        132,
        75,
        199,
        38,
        61,
        64,
        80
      ]
    },
    {
      "name": "membershipStatusChanged",
      "discriminator": [
        32,
        116,
        56,
        62,
        235,
        232,
        150,
        77
      ]
    },
    {
      "name": "pauseToggled",
      "discriminator": [
        105,
        215,
        89,
        53,
        198,
        232,
        136,
        161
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
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "notUpgradeAuthority",
      "msg": "Signer is not the program upgrade authority."
    },
    {
      "code": 6001,
      "name": "invalidProgramData",
      "msg": "Program data account does not belong to this program."
    },
    {
      "code": 6002,
      "name": "unauthorized",
      "msg": "Signer does not hold the required authority."
    },
    {
      "code": 6003,
      "name": "noPendingSuperAdmin",
      "msg": "No pending super admin transfer for this signer."
    },
    {
      "code": 6004,
      "name": "paused",
      "msg": "Clan minting is paused."
    },
    {
      "code": 6005,
      "name": "invalidAttestor",
      "msg": "Attestation signer is not the configured Naturre attestor."
    },
    {
      "code": 6006,
      "name": "categoryDisabled",
      "msg": "This category is disabled."
    },
    {
      "code": 6007,
      "name": "categorySupplyExhausted",
      "msg": "This category has reached its mint limit."
    },
    {
      "code": 6008,
      "name": "totalSupplyExhausted",
      "msg": "The collection has reached its total mint limit."
    },
    {
      "code": 6009,
      "name": "supplyAllocationExceeded",
      "msg": "Category supply allocation would exceed the total supply cap."
    },
    {
      "code": 6010,
      "name": "invalidSupply",
      "msg": "Invalid supply value."
    },
    {
      "code": 6011,
      "name": "invalidCategoryText",
      "msg": "Invalid category name, symbol or title."
    },
    {
      "code": 6012,
      "name": "invalidMetadataUri",
      "msg": "Metadata URI must be a non-empty ipfs:// URI within the length limit."
    },
    {
      "code": 6013,
      "name": "invalidAccountHash",
      "msg": "Account identity hash must not be zero."
    },
    {
      "code": 6014,
      "name": "invalidStatusTransition",
      "msg": "Membership is not in a state that allows this transition."
    },
    {
      "code": 6015,
      "name": "invalidFeeConfig",
      "msg": "Fee configuration is invalid."
    },
    {
      "code": 6016,
      "name": "priceAccountRequired",
      "msg": "A SOL/USD price update account is required while the fee is enabled."
    },
    {
      "code": 6017,
      "name": "invalidTreasury",
      "msg": "The treasury account is missing or does not match the configured treasury."
    },
    {
      "code": 6018,
      "name": "invalidPriceAccount",
      "msg": "Price account is not a valid Pyth PriceUpdateV2 account."
    },
    {
      "code": 6019,
      "name": "priceNotFullyVerified",
      "msg": "Price update is not fully verified."
    },
    {
      "code": 6020,
      "name": "priceFeedMismatch",
      "msg": "Price feed does not match the approved SOL/USD feed."
    },
    {
      "code": 6021,
      "name": "stalePrice",
      "msg": "The SOL/USD price quote is stale."
    },
    {
      "code": 6022,
      "name": "invalidPrice",
      "msg": "The SOL/USD price is invalid."
    },
    {
      "code": 6023,
      "name": "priceConfidenceTooWide",
      "msg": "The SOL/USD price confidence interval is too wide."
    },
    {
      "code": 6024,
      "name": "feeOutOfBounds",
      "msg": "Computed fee is outside the approved bounds."
    },
    {
      "code": 6025,
      "name": "mathOverflow",
      "msg": "Arithmetic overflow."
    }
  ],
  "types": [
    {
      "name": "authorityRole",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "config"
          },
          {
            "name": "fee"
          },
          {
            "name": "moderation"
          },
          {
            "name": "pause"
          },
          {
            "name": "attestor"
          }
        ]
      }
    },
    {
      "name": "authorityUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "role",
            "type": {
              "defined": {
                "name": "authorityRole"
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
      "name": "badgeMinted",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "membership",
            "type": "pubkey"
          },
          {
            "name": "mint",
            "type": "pubkey"
          },
          {
            "name": "tokenAccount",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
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
            "name": "metadataUri",
            "type": "string"
          },
          {
            "name": "categoryMinted",
            "type": "u32"
          },
          {
            "name": "totalMinted",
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
      "name": "categoryInitialized",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "maxSupply",
            "type": "u32"
          },
          {
            "name": "collectionUri",
            "type": "string"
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
      "name": "categoryUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "enabled",
            "type": "bool"
          },
          {
            "name": "collectionUri",
            "type": "string"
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
      "name": "clanCategory",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "guardianTitle",
            "type": "string"
          },
          {
            "name": "enabled",
            "type": "bool"
          },
          {
            "name": "maxSupply",
            "docs": [
              "Immutable after initialization."
            ],
            "type": "u32"
          },
          {
            "name": "minted",
            "docs": [
              "Successful historical mints. Never decremented."
            ],
            "type": "u32"
          },
          {
            "name": "collectionUri",
            "docs": [
              "ipfs:// URI of the collection-level metadata document."
            ],
            "type": "string"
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
                32
              ]
            }
          }
        ]
      }
    },
    {
      "name": "clanConfig",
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
            "name": "configAuthority",
            "type": "pubkey"
          },
          {
            "name": "feeAuthority",
            "type": "pubkey"
          },
          {
            "name": "moderationAuthority",
            "type": "pubkey"
          },
          {
            "name": "pauseAuthority",
            "type": "pubkey"
          },
          {
            "name": "attestor",
            "docs": [
              "Naturre backend key that co-signs mints after verifying account registration + linked wallet."
            ],
            "type": "pubkey"
          },
          {
            "name": "isPaused",
            "type": "bool"
          },
          {
            "name": "maxTotalSupply",
            "type": "u32"
          },
          {
            "name": "allocatedSupply",
            "docs": [
              "Sum of max_supply over all categories (cannot exceed max_total_supply)."
            ],
            "type": "u32"
          },
          {
            "name": "totalMinted",
            "type": "u32"
          },
          {
            "name": "categoryCount",
            "type": "u16"
          },
          {
            "name": "fee",
            "type": {
              "defined": {
                "name": "feeConfig"
              }
            }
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
      "name": "clanInitialized",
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
            "name": "maxTotalSupply",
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
      "name": "feeCharged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "membership",
            "type": "pubkey"
          },
          {
            "name": "payer",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "lamports",
            "type": "u64"
          },
          {
            "name": "usdMicros",
            "type": "u64"
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "type": "i64"
          },
          {
            "name": "timestamp",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "feeConfig",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "mode",
            "type": {
              "defined": {
                "name": "feeMode"
              }
            }
          },
          {
            "name": "usdMicros",
            "docs": [
              "Fee in USD micro-units (1_000_000 = USD $1.00)."
            ],
            "type": "u64"
          },
          {
            "name": "priceFeedId",
            "docs": [
              "Approved Pyth price feed id (SOL/USD)."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "maxPriceAgeSecs",
            "type": "u32"
          },
          {
            "name": "maxConfBps",
            "docs": [
              "Maximum confidence interval as basis points of price."
            ],
            "type": "u16"
          },
          {
            "name": "minLamports",
            "type": "u64"
          },
          {
            "name": "maxLamports",
            "type": "u64"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "feeConfigUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "fee",
            "type": {
              "defined": {
                "name": "feeConfig"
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
      "name": "feeMode",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "disabled"
          },
          {
            "name": "pythSolUsd"
          }
        ]
      }
    },
    {
      "name": "initCategoryParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "name",
            "type": "string"
          },
          {
            "name": "symbol",
            "type": "string"
          },
          {
            "name": "guardianTitle",
            "type": "string"
          },
          {
            "name": "maxSupply",
            "type": "u32"
          },
          {
            "name": "collectionUri",
            "type": "string"
          },
          {
            "name": "enabled",
            "type": "bool"
          }
        ]
      }
    },
    {
      "name": "initializeClanParams",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "configAuthority",
            "type": "pubkey"
          },
          {
            "name": "feeAuthority",
            "type": "pubkey"
          },
          {
            "name": "moderationAuthority",
            "type": "pubkey"
          },
          {
            "name": "pauseAuthority",
            "type": "pubkey"
          },
          {
            "name": "attestor",
            "type": "pubkey"
          },
          {
            "name": "maxTotalSupply",
            "type": "u32"
          }
        ]
      }
    },
    {
      "name": "maxTotalSupplyUpdated",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "actor",
            "type": "pubkey"
          },
          {
            "name": "maxTotalSupply",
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
      "name": "membershipRegistered",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "membership",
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
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "serial",
            "type": "u32"
          },
          {
            "name": "wallet",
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
      "name": "membershipStatusChanged",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "membership",
            "type": "pubkey"
          },
          {
            "name": "categoryId",
            "type": "u16"
          },
          {
            "name": "from",
            "type": {
              "defined": {
                "name": "membershipStatus"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "membershipStatus"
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
      "name": "membershipStatusRecord",
      "docs": [
        "Append-only status history entry."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "membership",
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
                "name": "membershipStatus"
              }
            }
          },
          {
            "name": "to",
            "type": {
              "defined": {
                "name": "membershipStatus"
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
      "name": "mintBadgeArgs",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "accountHash",
            "docs": [
              "HMAC-derived, fixed-length Naturre account identity (no PII on-chain)."
            ],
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
            "name": "metadataUri",
            "docs": [
              "ipfs:// metadata URI produced by the Naturre generation pipeline (attestor-approved)."
            ],
            "type": "string"
          }
        ]
      }
    },
    {
      "name": "pauseToggled",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "actor",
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
    }
  ]
};
