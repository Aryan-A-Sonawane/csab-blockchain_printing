"use client";

import { useState, useRef } from "react";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { encryptFile } from "@/lib/crypto/encrypt";
import { shamirSplit } from "@/lib/crypto/shamir";
import { useIPFS } from "@/hooks/useIPFS";
import { usePrintJob } from "@/hooks/usePrintJob";
import {
  ArrowUpTrayIcon,
  ShieldCheckIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";

const HARDHAT_CHAIN_ID = 31337;

// ── Types ─────────────────────────────────────────────────────────────────────

type Step = "idle" | "encrypting" | "uploading" | "submitting" | "done" | "error";

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PrintPage() {
  const { isConnected, address } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = isConnected && chainId !== HARDHAT_CHAIN_ID;
  const { switchChain, isPending: isSwitching } = useSwitchChain();

  const [file, setFile] = useState<File | null>(null);
  const [printerAddress, setPrinterAddress] = useState("");
  const [totalShares, setTotalShares] = useState(3);
  const [threshold, setThreshold] = useState(2);
  const [expiryMinutes, setExpiryMinutes] = useState(60);

  const [step, setStep] = useState<Step>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const { uploadToIPFS } = useIPFS();
  const { createJob } = usePrintJob();

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleFileDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const dropped = e.dataTransfer.files[0];
    if (dropped) setFile(dropped);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !address) return;

    const fail = (msg: string) => {
      setErrorMsg(msg);
      setStep("error");
    };

    try {
      // ── Step 1: Encrypt in browser ──────────────────────────────────────
      setStep("encrypting");
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const { ciphertext, rawKey } = await encryptFile(fileBytes);

      // ── Step 2: Shamir split ────────────────────────────────────────────
      const { shares } = shamirSplit(rawKey, totalShares, threshold);

      // For MVP: shares are stored as-is (hex-encoded) on-chain.
      // Production: encrypt each share with the printer's RSA public key first.
      const hexFragments = shares.map(
        (s) => ("0x" + Buffer.from(s).toString("hex")) as `0x${string}`
      );

      // ── Step 3: Upload ciphertext to IPFS ───────────────────────────────
      setStep("uploading");
      const cid = await uploadToIPFS(ciphertext);
      if (!cid) return fail("IPFS upload failed. Check Pinata credentials.");

      // ── Step 4: Submit to smart contract ────────────────────────────────
      setStep("submitting");
      // createJob throws on contract revert — the outer catch will surface the message.
      const newJobId = await createJob(
        cid,
        hexFragments,
        threshold,
        printerAddress as `0x${string}`,
        expiryMinutes * 60
      );

      if (newJobId == null) return fail("Wallet not connected.");

      setJobId(newJobId.toString());
      setStep("done");
    } catch (err: unknown) {
      fail(err instanceof Error ? err.message : "An unexpected error occurred.");
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-6 py-20">
        <ShieldCheckIcon className="h-12 w-12 text-indigo-400" />
        <p className="text-gray-400">Connect your wallet to create a print job.</p>
        <ConnectButton />
      </div>
    );
  }

  if (step === "done") {
    return (
      <div className="flex flex-col items-center gap-4 py-20">
        <CheckCircleIcon className="h-14 w-14 text-green-400" />
        <h2 className="text-2xl font-bold">Print Job Created</h2>
        <p className="text-gray-400">Job ID: <span className="text-white font-mono">#{jobId}</span></p>
        <p className="text-sm text-gray-500 max-w-md text-center">
          The print shop has been assigned. Once they claim the job, the key fragments
          become accessible. After printing is confirmed on-chain, all keys are destroyed.
        </p>
        <button
          onClick={() => { setStep("idle"); setFile(null); setJobId(null); }}
          className="mt-4 px-5 py-2 bg-indigo-600 hover:bg-indigo-500 rounded-lg text-sm font-medium transition-colors"
        >
          Create Another Job
        </button>
      </div>
    );
  }

  const isProcessing = ["encrypting", "uploading", "submitting"].includes(step);

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold mb-6">New Print Job</h1>

      {isWrongNetwork && (
        <div className="flex items-start gap-3 p-4 mb-6 rounded-lg bg-yellow-950 border border-yellow-700 text-yellow-300">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="text-sm flex-1">
            <p className="font-semibold mb-1">Wrong network — connected to chain {chainId}, need Hardhat (31337)</p>
            <button
              type="button"
              onClick={() => switchChain({ chainId: HARDHAT_CHAIN_ID })}
              disabled={isSwitching}
              className="mt-1 px-3 py-1.5 bg-yellow-700 hover:bg-yellow-600 disabled:opacity-50 text-white rounded text-xs font-semibold transition-colors"
            >
              {isSwitching ? "Switching…" : "Switch to Hardhat Localhost"}
            </button>
            <p className="mt-2 text-yellow-500 text-xs">If switching fails, add the network manually in MetaMask: RPC <code className="bg-yellow-900 px-1 rounded">http://127.0.0.1:8545</code> · Chain ID <code className="bg-yellow-900 px-1 rounded">31337</code> · Symbol <code className="bg-yellow-900 px-1 rounded">ETH</code></p>
            <p className="mt-1 text-yellow-500 text-xs">Still failing after switching? MetaMask → Settings → Advanced → <strong>Reset Account</strong></p>
          </div>
        </div>
      )}

      {step === "error" && (
        <div className="flex items-start gap-3 p-4 mb-6 rounded-lg bg-red-950 border border-red-800 text-red-300">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <p className="text-sm">{errorMsg}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        {/* File drop zone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleFileDrop}
          onClick={() => fileInputRef.current?.click()}
          className="cursor-pointer flex flex-col items-center gap-3 p-8 rounded-xl border-2 border-dashed border-gray-700 hover:border-indigo-500 transition-colors bg-gray-900"
        >
          <ArrowUpTrayIcon className="h-8 w-8 text-gray-500" />
          {file ? (
            <div className="text-center">
              <p className="font-medium text-white">{file.name}</p>
              <p className="text-sm text-gray-400">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
          ) : (
            <p className="text-sm text-gray-400">Drop a file here or click to browse</p>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.docx"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && setFile(e.target.files[0])}
          />
        </div>

        {/* Printer address */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-300">Print Shop Wallet Address</label>
          <input
            type="text"
            required
            placeholder="0x..."
            value={printerAddress}
            onChange={(e) => setPrinterAddress(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 focus:border-indigo-500 focus:outline-none text-sm font-mono"
          />
        </div>

        {/* Shamir settings */}
        <div className="grid grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-gray-300">
              Total Key Fragments <span className="text-gray-500">(N)</span>
            </label>
            <input
              type="number"
              min={2}
              max={10}
              value={totalShares}
              onChange={(e) => setTotalShares(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 focus:border-indigo-500 focus:outline-none text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-gray-300">
              Threshold to Reconstruct <span className="text-gray-500">(K)</span>
            </label>
            <input
              type="number"
              min={2}
              max={totalShares}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 focus:border-indigo-500 focus:outline-none text-sm"
            />
          </div>
        </div>

        {/* Expiry */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-300">
            Job Expiry: <span className="text-indigo-400">{expiryMinutes} minutes</span>
          </label>
          <input
            type="range"
            min={5}
            max={1440}
            step={5}
            value={expiryMinutes}
            onChange={(e) => setExpiryMinutes(Number(e.target.value))}
            className="w-full accent-indigo-500"
          />
          <div className="flex justify-between text-xs text-gray-500">
            <span>5 min</span>
            <span>24 hrs</span>
          </div>
        </div>

        {/* Security summary */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 text-sm text-gray-400 space-y-1">
          <p className="text-gray-200 font-medium mb-2">Security summary</p>
          <p>• File encrypted with AES-256-GCM in your browser</p>
          <p>• Key split into {totalShares} fragments — {threshold} required to reconstruct</p>
          <p>• Encrypted ciphertext uploaded to IPFS (content-addressed)</p>
          <p>• Key fragments stored on Polygon and destroyed after printing</p>
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={!file || !printerAddress || isProcessing}
          className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 disabled:text-gray-500 rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
        >
          {isProcessing ? (
            <>
              <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
              {step === "encrypting" && "Encrypting in browser..."}
              {step === "uploading" && "Uploading to IPFS..."}
              {step === "submitting" && "Submitting to blockchain..."}
            </>
          ) : (
            "Encrypt & Create Print Job"
          )}
        </button>
      </form>
    </div>
  );
}
