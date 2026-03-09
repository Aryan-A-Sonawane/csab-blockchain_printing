# SecurePrint — Blockchain-Based Confidential Document Printing

> **Status:** Planning Complete — Development Starting Phase 1

---

## Problem Statement

When a user sends a document to a local print shop, the file is copied onto the shop's computer. There is no technical enforcement mechanism to ensure the shop deletes the file after printing. Sensitive documents (Aadhaar cards, bank statements, legal documents, medical records) are permanently at risk of misuse, theft, or unauthorized redistribution.

---

## Solution Overview

SecurePrint is an end-to-end encrypted, blockchain-audited document printing system. The document owner encrypts their file in the browser, splits the encryption key using Shamir's Secret Sharing, stores the encrypted file on IPFS, and manages access via a smart contract. The print shop's Electron agent claims a one-time access token, decrypts the file entirely in RAM, prints it, confirms completion on-chain, and then zeros all memory buffers — leaving no recoverable digital footprint.

---

## Security Guarantees

| Threat | Mitigation |
|---|---|
| Print shop reads file before printing | File is AES-256-GCM encrypted; key not available until job is officially claimed |
| Print shop saves file after printing | File decrypted in RAM only, never written to disk; RAM zeroed post-print |
| Printer stores the job internally | Compliance recommendation to use printers without persistent storage (e.g., HP LaserJet Enterprise) |
| Key theft from a single location | Shamir's Secret Sharing — key split into N fragments, threshold K required to reconstruct |
| Replay / reuse of access token | Smart contract marks token consumed on first use; cannot be replayed |
| Document tampering in transit | IPFS content-addressed storage (CID); blockchain parity check on completion |
| Time-window abuse | Job has an on-chain expiry timestamp (e.g., 30 minutes); auto-invalidates |
| Unauthorized printer claiming job | Job assigned to a specific registered printer wallet address |
| User loses control before printing | Owner can call `cancelJob()` on-chain to destroy key fragments before shop claims |

---

## System Architecture

```
USER BROWSER (Web App — React + Vite)
│
│  1. Select document (PDF / image)
│  2. AES-256-GCM encrypt → in browser via Web Crypto API
│  3. Shamir split the AES key → N fragments (default: 3-of-5)
│  4. Upload encrypted ciphertext to IPFS → receive CID
│  5. Submit CreateJob transaction to smart contract
│     └─ Payload: CID, encrypted key fragments, printer wallet, expiry
│
▼
SMART CONTRACT — PrintJob.sol (Solidity, deployed on Polygon Mumbai)
│
│  Job lifecycle states:
│  CREATED → CLAIMED → PRINTING → COMPLETED
│                             └──► EXPIRED (time exceeded)
│                             └──► CANCELLED (owner revoked)
│
│  Functions:
│  - createJob()      → owner creates a new print job
│  - claimJob()       → printer claims and locks the job
│  - confirmPrint()   → printer signals job complete; key fragments destroyed
│  - cancelJob()      → owner cancels before claiming; key destroyed
│  - expireJob()      → anyone can call after expiry time passes
│
▼
ELECTRON AGENT (Installed at the Print Shop — Windows / macOS / Linux)
│
│  1. Monitors blockchain for jobs assigned to shop's wallet address
│  2. Receives new job notification (polling or event listener)
│  3. Shop operator reviews job metadata (page count, owner address)
│  4. Agent calls claimJob() — one-time token issued on-chain
│  5. Fetches encrypted ciphertext from IPFS using CID
│  6. Fetches key fragments from contract + IPFS
│  7. Reconstructs AES key in RAM (Shamir threshold met)
│  8. Decrypts document in memory — no disk write
│  9. Pipes decrypted stream directly to OS print spooler
│  10. Receives print completion event from OS
│  11. Calls confirmPrint() on-chain → fragments destroyed in contract
│  12. Zeros all RAM buffers (Buffer.fill(0), sodium-native)
│
▼
PRINTER (HP / Canon / Epson / any — unchanged hardware)
  Receives a standard OS print job — has zero awareness of blockchain
```

---

## Project Structure

```
csab-blockchain_printing/
│
├── contracts/                  ← Solidity smart contracts
│   ├── PrintJob.sol            ← Core job lifecycle contract
│   ├── PrintRegistry.sol       ← Registered print shop directory
│   └── test/
│       └── PrintJob.test.js    ← Hardhat test suite
│
├── frontend/                   ← React + Vite web app (document owner)
│   ├── src/
│   │   ├── components/
│   │   │   ├── UploadPanel/    ← File selection + encryption UI
│   │   │   ├── JobDashboard/   ← Active jobs, status, revoke
│   │   │   └── AuditLog/       ← On-chain event history
│   │   ├── hooks/
│   │   │   ├── useContract.js  ← ethers.js contract interaction
│   │   │   └── useIPFS.js      ← Pinata upload/fetch
│   │   ├── crypto/
│   │   │   ├── encrypt.js      ← AES-256-GCM via Web Crypto API
│   │   │   └── shamir.js       ← Key splitting via shamirs-secret-sharing
│   │   └── App.jsx
│   └── package.json
│
├── printer-agent/              ← Electron app (print shop)
│   ├── main/
│   │   ├── index.js            ← Electron main process
│   │   ├── jobWatcher.js       ← Blockchain event listener
│   │   ├── decryptPrint.js     ← In-memory decrypt + print pipeline
│   │   └── memoryWipe.js       ← RAM zeroing after job
│   ├── renderer/
│   │   └── index.html          ← Simple job management UI
│   └── package.json
│
├── backend/                    ← Node.js + Express API server
│   ├── routes/
│   │   ├── ipfs.js             ← Pinata upload/fetch proxy
│   │   └── notify.js           ← Push notifications to print shop
│   ├── server.js
│   └── package.json
│
├── scripts/                    ← Hardhat deploy + utility scripts
│   └── deploy.js
│
├── hardhat.config.js
├── .env.example
└── README.md
```

---

## Tech Stack

| Layer | Technology | Version |
|---|---|---|
| Smart Contract Language | Solidity | ^0.8.20 |
| Contract Framework | Hardhat | Latest |
| Blockchain Network | Polygon Mumbai (testnet) | — |
| Contract Interaction | ethers.js | v6 |
| Frontend Framework | React + Vite | Latest |
| Wallet Integration | MetaMask / wagmi | Latest |
| Encryption | Browser Web Crypto API | Native |
| Secret Sharing | `shamirs-secret-sharing` | npm |
| Decentralized Storage | IPFS via Pinata API | — |
| Desktop Agent | Electron | Latest |
| Printing (Node) | `pdf-to-printer` | npm |
| Memory Security | `sodium-native` | npm |
| Notifications | Socket.io | Latest |

---

## Development Phases

### Phase 1 — Smart Contracts (Start Here)
- [ ] Write `PrintJob.sol` with full job lifecycle
- [ ] Write `PrintRegistry.sol` for shop registration
- [ ] Hardhat local test suite (all state transitions)
- [ ] Deploy to Polygon Mumbai testnet
- [ ] Export ABI for frontend and agent

### Phase 2 — Frontend: User Portal
- [ ] MetaMask wallet connection
- [ ] File upload + AES-256-GCM in-browser encryption (Web Crypto API)
- [ ] Shamir key splitting — generate N fragments
- [ ] Pinata IPFS upload of encrypted ciphertext
- [ ] `createJob()` transaction to smart contract
- [ ] Job dashboard: status polling, cancel button
- [ ] Audit log view from on-chain events

### Phase 3 — Electron Agent: Printer Portal
- [ ] Blockchain event listener — detect assigned jobs
- [ ] Job list UI + claim button
- [ ] IPFS fetch of encrypted file
- [ ] Shamir key reconstruction in RAM
- [ ] AES-256-GCM decryption in memory (no disk write)
- [ ] OS print API call via `pdf-to-printer`
- [ ] `confirmPrint()` on-chain transaction
- [ ] RAM zero-wipe post-print

### Phase 4 — Backend API
- [ ] Pinata IPFS proxy endpoints
- [ ] Socket.io push notifications to registered shop agent
- [ ] QR code job handoff (alternative to wallet-based flow)

### Phase 5 — Integration & Hardening
- [ ] End-to-end test: upload → encrypt → create → claim → print → confirm
- [ ] Smart contract audit checklist (reentrancy, access control, overflow)
- [ ] Rate limiting on backend
- [ ] Replay attack prevention verification
- [ ] Final deployment to Polygon Mainnet (production)

---

## Environment Variables

Copy `.env.example` to `.env` and fill in:

```env
# Blockchain
PRIVATE_KEY=your_deployer_wallet_private_key
POLYGON_MUMBAI_RPC=https://rpc-mumbai.maticvigil.com
CONTRACT_ADDRESS=deployed_contract_address

# IPFS / Pinata
PINATA_API_KEY=your_pinata_api_key
PINATA_SECRET_KEY=your_pinata_secret_key

# Backend
PORT=4000
```

---

## Getting Started (Per Team)

### Contract Team
```bash
cd contracts
npm install
npx hardhat test          # run test suite
npx hardhat run scripts/deploy.js --network mumbai
```

### Frontend Team
```bash
cd frontend
npm install
npm run dev               # starts on localhost:5173
```

### Agent Team
```bash
cd printer-agent
npm install
npm run dev               # starts Electron in dev mode
```

### Backend Team
```bash
cd backend
npm install
npm run dev               # starts Express on localhost:4000
```

---

## Key Design Decisions

**Why Shamir's Secret Sharing over just encrypting the key?**
A single encrypted key, if compromised, exposes the entire document. With Shamir (e.g., 3-of-5), fragments are mathematically useless individually. A shop operator cannot reconstruct the document even if they intercept some fragments — they need the threshold number, which only happens during an active, claimed job.

**Why IPFS for storage instead of a centralized server?**
IPFS node operators only store ciphertext — they have no key and cannot read the content. The CID (content hash) also serves as a tamper-detection mechanism: any modification to the file changes the CID, which would mismatch the on-chain record.

**Why Electron for the print shop agent, not a web app?**
Browser-based printing (`window.print()`) exposes a print preview dialog which can briefly render the document on screen. Electron has direct OS print API access, enabling silent printing with no screen exposure, and also enables cryptographic memory zeroing after the job — not possible in a browser sandbox.

**Why Polygon (not Ethereum mainnet)?**
Creating print jobs involves multiple transactions (createJob, claimJob, confirmPrint). On Ethereum mainnet, gas fees would make this prohibitively expensive per print. Polygon provides near-zero fees with the same EVM compatibility.

---

## Compliance Notes

- Recommend shops use printers **without internal HDDs** (most desktop laser printers qualify)
- HP LaserJet Enterprise series has built-in "Secure Erase" and JetAdvantage security modules — ideal for high-security deployments
- Print shop must agree to a **Service Agreement** (generated by the platform) before receiving any jobs
- All on-chain actions are permanently auditable by the document owner

---

## Team

| Role | Responsibility |
|---|---|
| Smart Contract Dev | `PrintJob.sol`, `PrintRegistry.sol`, Hardhat tests, deployment |
| Frontend Dev | React user portal, Web Crypto encryption, ethers.js integration |
| Electron Dev | Printer agent, in-memory decryption, OS print API, RAM wipe |
| Backend Dev | IPFS/Pinata bridge, Socket.io notifications, QR job handoff |
| Security Review | Contract audit, penetration testing, threat model validation |

---

*SecurePrint — because printed paper shouldn't cost you your privacy.*
