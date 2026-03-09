// Auto-generated from contracts/artifacts — re-run `npm run compile` in root to regenerate
export const PRINT_JOB_ABI = [
  // ── Events ────────────────────────────────────────────────────────────────
  {
    type: "event",
    name: "JobCreated",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "owner", type: "address", indexed: true },
      { name: "printer", type: "address", indexed: true },
      { name: "ipfsCID", type: "string", indexed: false },
      { name: "expiryTime", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobClaimed",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "printer", type: "address", indexed: true },
      { name: "claimedAt", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobCompleted",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "completedAt", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobCancelled",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "cancelledAt", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobExpired",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "expiredAt", type: "uint256", indexed: false },
    ],
  },
  // ── Write functions ───────────────────────────────────────────────────────
  {
    type: "function",
    name: "createJob",
    stateMutability: "nonpayable",
    inputs: [
      { name: "ipfsCID", type: "string" },
      { name: "keyFragments", type: "bytes[]" },
      { name: "threshold", type: "uint256" },
      { name: "printer", type: "address" },
      { name: "expiryDuration", type: "uint256" },
    ],
    outputs: [{ name: "jobId", type: "uint256" }],
  },
  {
    type: "function",
    name: "claimJob",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "completePrint",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "cancelJob",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
  },
  {
    type: "function",
    name: "expireJob",
    stateMutability: "nonpayable",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
  },
  // ── Read functions ────────────────────────────────────────────────────────
  {
    type: "function",
    name: "getJob",
    stateMutability: "view",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [
      { name: "id", type: "uint256" },
      { name: "jobOwner", type: "address" },
      { name: "printer", type: "address" },
      { name: "ipfsCID", type: "string" },
      { name: "threshold", type: "uint256" },
      { name: "fragmentCount", type: "uint256" },
      { name: "expiryTime", type: "uint256" },
      { name: "status", type: "uint8" },
      { name: "createdAt", type: "uint256" },
      { name: "completedAt", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "getJobsByOwner",
    stateMutability: "view",
    inputs: [
      { name: "ownerAddr", type: "address" },
      { name: "fromIndex", type: "uint256" },
      { name: "limit", type: "uint256" },
    ],
    outputs: [{ name: "jobIds", type: "uint256[]" }],
  },
  {
    type: "function",
    name: "getJobsByPrinter",
    stateMutability: "view",
    inputs: [
      { name: "printerAddr", type: "address" },
      { name: "fromIndex", type: "uint256" },
      { name: "limit", type: "uint256" },
    ],
    outputs: [{ name: "jobIds", type: "uint256[]" }],
  },
  {
    type: "function",
    name: "jobCount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export const PRINT_REGISTRY_ABI = [
  {
    type: "event",
    name: "ShopRegistered",
    inputs: [
      { name: "wallet", type: "address", indexed: true },
      { name: "name", type: "string", indexed: false },
      { name: "location", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "ShopDeregistered",
    inputs: [{ name: "wallet", type: "address", indexed: true }],
  },
  {
    type: "function",
    name: "registerShop",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "string" },
      { name: "location", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "deregisterShop",
    stateMutability: "nonpayable",
    inputs: [{ name: "shopWallet", type: "address" }],
    outputs: [],
  },
  {
    type: "function",
    name: "isRegistered",
    stateMutability: "view",
    inputs: [{ name: "wallet", type: "address" }],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "getShop",
    stateMutability: "view",
    inputs: [{ name: "wallet", type: "address" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "wallet", type: "address" },
          { name: "name", type: "string" },
          { name: "location", type: "string" },
          { name: "active", type: "bool" },
          { name: "registeredAt", type: "uint256" },
        ],
      },
    ],
  },
] as const;
