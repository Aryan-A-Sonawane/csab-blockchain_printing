# SecurePrint — Blockchain-Based Confidential Document Printing

> **Status:** Phase 1–3 Complete — End-to-End Flow Working on Local Hardhat Network

---

## Problem Statement

When a user sends a document to a local print shop, the file is copied onto the shop's computer. There is no technical enforcement mechanism to ensure the shop deletes the file after printing. Sensitive documents (Aadhaar cards, bank statements, legal documents, medical records) are permanently at risk of misuse, theft, or unauthorized redistribution.

---

## Solution Overview

SecurePrint is an end-to-end encrypted, blockchain-audited document printing system. The document owner encrypts their file in the browser, splits the encryption key using Shamir's Secret Sharing, stores the **ciphertext only** on IPFS, and manages all key material and job access via a smart contract. The print shop's Electron agent listens for assigned jobs via on-chain events, downloads and decrypts the file entirely in RAM, renders it in a sandboxed window with no save capability, prints it, then destroys all key material on-chain — leaving no recoverable digital footprint.

---

## End-to-End Flow

```
USER BROWSER (Next.js 15 — TypeScript + Tailwind)
│
│  1. Connect MetaMask wallet (wagmi v2 + RainbowKit)
│  2. Select PDF document
│  3. AES-256-GCM encrypt → Web Crypto API (browser-native)
│  4. Shamir split AES key → 3 shares, threshold = 2
│  5. Upload encrypted ciphertext to IPFS via Pinata → receive CID
│  6. Call createJob(CID, [share1, share2, share3], threshold=2, printerAddress, expiry)
│     └─ Transaction submitted on Hardhat Localhost (chainId 31337)
│
▼
SMART CONTRACT — PrintJob.sol + PrintRegistry.sol (Solidity ^0.8.20)
│
│  Job lifecycle:
│  PENDING → COMPLETED / EXPIRED / CANCELLED
│
│  Functions:
│  - createJob()       → owner submits job with CID + Shamir shares
│  - getJob()          → fetch job metadata and key shares
│  - markCompleted()   → printer marks job done; key shares destroyed on-chain
│  - cancelJob()       → owner cancels before printing; key destroyed
│  - getJobsByPrinter()→ returns array of job IDs assigned to a printer address
│
│  Events emitted:
│  - JobCreated(jobId, owner, printer, cid, expiry)
│
▼
IPFS (Pinata — dedicated gateway)
│
│  Stores ONLY the AES-256-GCM encrypted ciphertext blob.
│  The AES key is NEVER uploaded here — only lives on-chain as Shamir shares.
│  CID is a content hash — any tampering changes the CID, detectable on-chain.
│
▼
ELECTRON AGENT (Installed at the Print Shop — Windows / macOS / Linux)
│
│  1. blockchainService.init() — connects to local node via ethers v6
│  2. Listens for JobCreated events (ContractEventPayload → args[0] = jobId)
│  3. getAssignedJobs() — fetches job IDs for this printer, then each job struct
│  4. Operator clicks "Claim & Print" in the agent UI
│  5. ipfsService.js — downloads ciphertext from IPFS via Pinata gateway
│  6. cryptoService.js — reconstructs AES key from 2-of-3 Shamir shares
│  7. cryptoService.js — AES-256-GCM decrypt → plaintext PDF in memory
│  8. printService.js — PDF loaded as data: URL in sandboxed BrowserWindow
│     └─ devTools: false, menu: null, session blocks all downloads
│  9. webContents.print() → OS system print dialog
│  10. Window destroyed after dialog closes — plaintext freed from memory
│  11. blockchainService.markCompleted(jobId) — key shares destroyed on-chain
│
▼
PRINTER (any — unchanged hardware)
  Receives a standard OS print job via system spooler
```

---

## Security Guarantees

| Threat | Mitigation |
|---|---|
| Print shop reads file before printing | File is AES-256-GCM encrypted; key only accessible on-chain to the assigned printer |
| Print shop saves file after printing | PDF loaded as `data:` URL in sandboxed Electron window — never written to disk |
| User downloads PDF from print window | Electron `session.on('will-download')` cancels every download attempt at API level |
| Key theft from a single location | Shamir's Secret Sharing (3 shares, threshold 2) — individual shares are mathematically useless |
| Document tampering in transit | IPFS CID is a content hash; mismatch detectable on-chain |
| Time-window abuse | Job has on-chain expiry timestamp; auto-invalidates after deadline |
| Unauthorized printer claiming job | Job assigned to a specific registered printer wallet address via `PrintRegistry` |
| Key reuse after printing | `markCompleted()` deletes all Shamir shares from contract storage |
| User loses control before printing | Owner calls `cancelJob()` to destroy key fragments before they are used |
| AES-GCM integrity failure | GCM auth tag (16 bytes) + IV (12 bytes) verified on every decrypt |

---

## Project Structure

```
csab-blockchain_printing/
│
├── contracts/
│   ├── PrintJob.sol             ← Job lifecycle: create, complete, cancel, expire
│   ├── PrintRegistry.sol        ← Print shop registration and lookup
│   └── test/                   ← Hardhat test suite (47 tests, all passing)
│
├── frontend/                   ← Next.js 15 (TypeScript, Tailwind, App Router)
│   ├── app/
│   │   ├── page.tsx             ← Landing page
│   │   ├── print/page.tsx       ← Job creation UI (encrypt + submit)
│   │   ├── dashboard/           ← Job status dashboard
│   │   └── providers.tsx        ← wagmi + RainbowKit providers
│   ├── hooks/
│   │   ├── usePrintJob.ts       ← Contract read/write via wagmi v2
│   │   └── useIPFS.ts           ← Pinata upload hook
│   └── lib/
│       ├── wagmi.ts             ← Chain config (hardhat first, then polygonMumbai)
│       ├── abis.ts              ← Contract ABIs
│       └── crypto/
│           ├── encrypt.ts       ← AES-256-GCM via Web Crypto API
│           └── shamir.ts        ← Key splitting (shamirs-secret-sharing)
│
├── printer-agent/              ← Electron app (print shop client)
│   ├── main.js                  ← Main process, IPC handlers, app lifecycle
│   ├── preload.js               ← Context bridge (renderer ↔ main)
│   ├── renderer/                ← Agent UI (job list, claim, print, status)
│   └── src/
│       ├── blockchainService.js ← ethers v6: job fetch, events, markCompleted
│       ├── ipfsService.js       ← Pinata gateway download
│       ├── cryptoService.js     ← Shamir reconstruct + AES-256-GCM decrypt
│       └── printService.js      ← Sandboxed BrowserWindow PDF print, download blocked
│
├── scripts/
│   ├── deploy.js                ← Hardhat deploy script
│   └── setup-local.js          ← Registers Account #1 as print shop on local node
│
├── hardhat.config.js
├── .env / .env.example
└── README.md
```

---

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Smart Contract Language | Solidity | ^0.8.20 |
| Contract Framework | Hardhat | v2 |
| Local Blockchain | Hardhat Node | localhost:8545, chainId 31337 |
| Target Network (prod) | Polygon | EVM-compatible, low gas |
| Contract Interaction | ethers.js | v6 |
| Frontend Framework | Next.js (TypeScript) | 15 |
| Wallet Integration | wagmi v2 + RainbowKit | Latest |
| In-Browser Encryption | Web Crypto API | Native (AES-256-GCM) |
| Secret Sharing | `shamirs-secret-sharing` | npm |
| Decentralized Storage | IPFS via Pinata API | — |
| Desktop Agent | Electron | v35+ |
| Secure PDF Rendering | Electron `BrowserWindow` + `webContents.print()` | — |
| Download Blocking | Electron `session.on('will-download')` | — |

---

## Development Status

### Phase 1 — Smart Contracts ✅
- [x] `PrintJob.sol` — full job lifecycle with key fragment storage
- [x] `PrintRegistry.sol` — print shop registration
- [x] Hardhat test suite — 47/47 tests passing
- [x] Local deployment via `scripts/deploy.js`
- [x] `setup-local.js` — registers Account #1 as local print shop

### Phase 2 — Frontend: User Portal ✅
- [x] MetaMask wallet connection (wagmi v2 + RainbowKit)
- [x] AES-256-GCM in-browser encryption (Web Crypto API)
- [x] Shamir key splitting — 3 shares, threshold 2
- [x] Pinata IPFS upload of encrypted ciphertext
- [x] `createJob()` transaction to smart contract
- [x] Wrong-network detection with one-click "Switch to Hardhat" banner
- [x] Job dashboard with live status

### Phase 3 — Electron Agent: Printer Portal ✅
- [x] ethers v6 event listener for `JobCreated` (ContractEventPayload handled correctly)
- [x] Job list UI with claim + print button
- [x] IPFS ciphertext download via Pinata gateway
- [x] Shamir key reconstruction (2-of-3) in memory
- [x] AES-256-GCM in-memory decryption (no disk write)
- [x] Sandboxed `BrowserWindow` PDF printing — download button blocked via `will-download`
- [x] `markCompleted()` on-chain → key shares destroyed
- [x] Blockchain init before window creation (race condition fixed)

### Phase 4 — Backend API ⏳ (Not Started)
- [ ] Pinata IPFS proxy endpoints
- [ ] Socket.io push notifications to registered shop agent
- [ ] QR code job handoff

### Phase 5 — Testnet / Mainnet Deployment ⏳
- [ ] Deploy to Polygon testnet
- [ ] Replace Hardhat localhost with Polygon RPC in config
- [ ] Smart contract audit (reentrancy, access control, overflow)
- [ ] Production `.env` configuration

---

## Local Development Setup

### Prerequisites
- Node.js 18+, npm
- MetaMask browser extension — import Account #0 (`0xf39F...`) with Hardhat private key

### 1. Start Hardhat Node
```bash
npx hardhat node
# Runs on localhost:8545, chainId 31337
```

### 2. Deploy Contracts + Register Print Shop
```bash
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/setup-local.js --network localhost
# Copy new contract addresses to .env, frontend/.env.local, printer-agent/.env
```

### 3. Start Frontend
```bash
cd frontend
npm install
npm run dev
# Runs on localhost:3000
```

### 4. Start Electron Agent
```bash
cd printer-agent
npm install
npm start
```

### MetaMask Network Config
Add a custom network in MetaMask:
- Network Name: `Hardhat Localhost`
- RPC URL: `http://127.0.0.1:8545`
- Chain ID: `31337`
- Currency: `ETH`

---

## Environment Variables

### Root `.env`
```env
PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
PRINT_REGISTRY_ADDRESS=<deployed address>
PRINT_JOB_ADDRESS=<deployed address>
```

### `frontend/.env.local`
```env
NEXT_PUBLIC_PRINT_REGISTRY_ADDRESS=<deployed address>
NEXT_PUBLIC_PRINT_JOB_ADDRESS=<deployed address>
NEXT_PUBLIC_PINATA_JWT=<your Pinata JWT>
NEXT_PUBLIC_PINATA_GATEWAY=<your-gateway>.mypinata.cloud
```

### `printer-agent/.env`
```env
BLOCKCHAIN_RPC=http://localhost:8545
PRINTER_PRIVATE_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
PRINT_REGISTRY_ADDRESS=<deployed address>
PRINT_JOB_ADDRESS=<deployed address>
PINATA_JWT=<your Pinata JWT>
PINATA_GATEWAY=<your-gateway>.mypinata.cloud
```

> ⚠️ The private keys above are Hardhat's publicly known test accounts — safe for local development only. Never use them on any live network.

---

## Key Design Decisions

**Why Shamir's Secret Sharing over just encrypting the key?**
A single encrypted key, if compromised, exposes the entire document. With Shamir (3 shares, threshold 2), individual shares are mathematically useless. The full key is only reconstructed in the agent's RAM during an active, claimed job — and destroyed on-chain immediately after printing.

**Why IPFS for document storage instead of a centralized server?**
Only the AES-256-GCM ciphertext is stored on IPFS — the key never leaves the blockchain. The CID (Content Identifier) is a cryptographic hash of the content: any tampering produces a different CID, immediately detectable. Storing bulk encrypted data on-chain would be prohibitively expensive in gas.

**Why Electron for the print shop agent, not a web app?**
Electron gives direct access to `webContents.print()` (OS print dialog without a separate preview step) and the `session.on('will-download')` API to cancel downloads at the API level. The sandboxed `BrowserWindow` renders the PDF from a `data:` URL in memory — the decrypted plaintext is never written to any file.

**Why Polygon for production instead of Ethereum mainnet?**
Creating print jobs involves multiple transactions. Ethereum mainnet gas fees would make this prohibitively expensive per print. Polygon provides near-zero fees with the same Solidity/EVM compatibility, requiring only an RPC URL change.

---

## Compliance Notes

- Recommend shops use printers **without internal HDDs** (most desktop laser printers qualify)
- All on-chain job events are permanently auditable by the document owner
- Print shop must be registered on-chain in `PrintRegistry` before receiving any jobs
- Key shares are deleted from contract storage as part of `markCompleted()` — not just flagged

---

*SecurePrint — because printed paper shouldn't cost you your privacy.*
