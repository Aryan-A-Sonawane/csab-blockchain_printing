"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { encryptFile } from "@/lib/crypto/encrypt";
import { shamirSplit } from "@/lib/crypto/shamir";
import { useIPFS } from "@/hooks/useIPFS";
import { usePrintJob } from "@/hooks/usePrintJob";
import { useShop, Shop } from "@/hooks/useShop";
import { QRScanner } from "@/components/QRScanner";
import {
  ArrowUpTrayIcon,
  ShieldCheckIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  QrCodeIcon,
  BuildingStorefrontIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";

const HARDHAT_CHAIN_ID = 31337;
const ADDR_RE = /^0x[a-fA-F0-9]{40}$/;

type Step = "idle" | "encrypting" | "uploading" | "submitting" | "done" | "error";

// ── Page wrapper (Suspense boundary required for useSearchParams) ─────────
export default function PrintPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-gray-400">Loading…</div>}>
      <PrintPageInner />
    </Suspense>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────
function PrintPageInner() {
  const { isConnected, address } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = isConnected && chainId !== HARDHAT_CHAIN_ID;
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const searchParams = useSearchParams();

  const { uploadToIPFS } = useIPFS();
  const { createJob } = usePrintJob();
  const { getShop } = useShop();

  // ── Form state ────────────────────────────────────────────────────────
  const [file, setFile] = useState<File | null>(null);
  const [printerAddress, setPrinterAddress] = useState("");
  const [totalShares, setTotalShares] = useState(3);
  const [threshold, setThreshold] = useState(2);
  const [expiryMinutes, setExpiryMinutes] = useState(60);
  const [showScanner, setShowScanner] = useState(false);

  const [step, setStep] = useState<Step>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);

  // Resolved shop info from PrintRegistry. null = not yet looked up;
  // {active:false,...} signals "wallet is not a registered shop".
  const [shop, setShop] = useState<Shop | null>(null);
  const [shopLookupState, setShopLookupState] = useState<
    "idle" | "loading" | "found" | "not-found"
  >("idle");

  // QR-driven flow: if ?shop=0x... is present, lock the field and show shop name
  const shopFromUrl = searchParams.get("shop");
  const lockedFromUrl = !!shopFromUrl && ADDR_RE.test(shopFromUrl);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-fill the printer field from the URL param when we land here from a QR.
  useEffect(() => {
    if (lockedFromUrl && shopFromUrl) {
      setPrinterAddress(shopFromUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedFromUrl, shopFromUrl]);

  // Look up the shop in the registry whenever the address field becomes a
  // syntactically valid 0x address. Debounced via the simple "different value"
  // check below so we don't spam the RPC on every keystroke.
  useEffect(() => {
    const addr = printerAddress.trim();
    if (!ADDR_RE.test(addr)) {
      setShop(null);
      setShopLookupState("idle");
      return;
    }
    let cancelled = false;
    setShopLookupState("loading");
    getShop(addr as `0x${string}`)
      .then((result) => {
        if (cancelled) return;
        if (result && result.active) {
          setShop(result);
          setShopLookupState("found");
        } else {
          setShop(null);
          setShopLookupState("not-found");
        }
      })
      .catch(() => {
        if (!cancelled) setShopLookupState("not-found");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printerAddress, chainId]);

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
      // Defensive: make sure the resolved shop matches the locked URL param.
      if (lockedFromUrl && shopFromUrl !== printerAddress) {
        return fail("Shop address mismatch — refresh the page and rescan.");
      }
      if (shopLookupState !== "found") {
        return fail(
          "The print shop address is not registered on-chain. Ask the shop to complete registration."
        );
      }

      // ── Step 1: Encrypt in browser ──────────────────────────────────────
      setStep("encrypting");
      const fileBytes = new Uint8Array(await file.arrayBuffer());
      const { ciphertext, rawKey } = await encryptFile(fileBytes);

      // ── Step 2: Shamir split ────────────────────────────────────────────
      const { shares } = shamirSplit(rawKey, totalShares, threshold);
      const hexFragments = shares.map(
        (s) => ("0x" + Buffer.from(s).toString("hex")) as `0x${string}`
      );

      // ── Step 3: Upload ciphertext to IPFS ───────────────────────────────
      setStep("uploading");
      const cid = await uploadToIPFS(ciphertext);
      if (!cid) return fail("IPFS upload failed. Check Pinata credentials.");

      // ── Step 4: Submit to smart contract ────────────────────────────────
      setStep("submitting");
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

  function handleScannerResult(shopAddress: `0x${string}`) {
    setShowScanner(false);
    setPrinterAddress(shopAddress);
  }

  function clearLockedShop() {
    // Drop the ?shop= param so the user can pick a different address.
    const url = new URL(window.location.href);
    url.searchParams.delete("shop");
    url.searchParams.delete("v");
    window.history.replaceState({}, "", url.toString());
    setPrinterAddress("");
    setShop(null);
    setShopLookupState("idle");
  }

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
        <p className="text-gray-400">
          Job ID: <span className="text-white font-mono">#{jobId}</span>
        </p>
        {shop && (
          <p className="text-sm text-gray-400">
            Sent to <span className="text-white">{shop.name}</span> — {shop.location}
          </p>
        )}
        <p className="text-sm text-gray-500 max-w-md text-center">
          The print shop has been assigned. Once they claim the job, the key fragments
          become accessible. After printing is confirmed on-chain, all keys are destroyed.
        </p>
        <button
          onClick={() => {
            setStep("idle");
            setFile(null);
            setJobId(null);
            if (!lockedFromUrl) {
              setPrinterAddress("");
              setShop(null);
              setShopLookupState("idle");
            }
          }}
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

      {showScanner && (
        <QRScanner
          onResult={handleScannerResult}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Action banner for manual wallet input users: Prompts to use QR instead */}
      {!lockedFromUrl && !showScanner && !printerAddress && (
        <div className="flex items-center justify-between p-4 mb-6 rounded-xl bg-gradient-to-r from-indigo-900/40 to-fuchsia-900/40 border border-indigo-500/30">
          <div className="flex items-start gap-4">
            <div className="p-2 bg-indigo-500/20 rounded-lg">
              <QrCodeIcon className="h-6 w-6 text-indigo-400" />
            </div>
            <div>
              <h3 className="font-semibold text-indigo-100">At the shop?</h3>
              <p className="text-xs text-indigo-300 mt-1 max-w-[280px]">
                Don't type the long wallet address! Just scan the shop's QR code at the counter.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            className="shrink-0 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Scan QR
          </button>
        </div>
      )}

      {isWrongNetwork && (
        <div className="flex items-start gap-3 p-4 mb-6 rounded-lg bg-yellow-950 border border-yellow-700 text-yellow-300">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <div className="text-sm flex-1">
            <p className="font-semibold mb-1">
              Wrong network — connected to chain {chainId}, need Hardhat (31337)
            </p>
            <button
              type="button"
              onClick={() => switchChain({ chainId: HARDHAT_CHAIN_ID })}
              disabled={isSwitching}
              className="mt-1 px-3 py-1.5 bg-yellow-700 hover:bg-yellow-600 disabled:opacity-50 text-white rounded text-xs font-semibold transition-colors"
            >
              {isSwitching ? "Switching…" : "Switch to Hardhat Localhost"}
            </button>
            <p className="mt-2 text-yellow-500 text-xs">
              If switching fails, add the network manually in MetaMask: RPC{" "}
              <code className="bg-yellow-900 px-1 rounded">http://127.0.0.1:8545</code> · Chain ID{" "}
              <code className="bg-yellow-900 px-1 rounded">31337</code> · Symbol{" "}
              <code className="bg-yellow-900 px-1 rounded">ETH</code>
            </p>
            <p className="mt-1 text-yellow-500 text-xs">
              Still failing after switching? MetaMask → Settings → Advanced →{" "}
              <strong>Reset Account</strong>
            </p>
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

        {/* Print shop selection */}
        <ShopField
          printerAddress={printerAddress}
          setPrinterAddress={setPrinterAddress}
          shop={shop}
          shopLookupState={shopLookupState}
          locked={lockedFromUrl}
          onClearLocked={clearLockedShop}
          onScan={() => setShowScanner(true)}
        />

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
          disabled={
            !file ||
            !printerAddress ||
            isProcessing ||
            shopLookupState !== "found"
          }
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

// ── Shop selection sub-component ─────────────────────────────────────────────
interface ShopFieldProps {
  printerAddress: string;
  setPrinterAddress: (addr: string) => void;
  shop: Shop | null;
  shopLookupState: "idle" | "loading" | "found" | "not-found";
  locked: boolean;
  onClearLocked: () => void;
  onScan: () => void;
}

function ShopField({
  printerAddress,
  setPrinterAddress,
  shop,
  shopLookupState,
  locked,
  onClearLocked,
  onScan,
}: ShopFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between items-baseline mb-1">
        <label className="text-sm font-medium text-gray-300">
          Print Shop Wallet Address
        </label>
        {!locked && (
          <button
            type="button"
            onClick={onScan}
            className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 bg-indigo-500/10 px-2 py-0.5 rounded transition-colors"
          >
            <QrCodeIcon className="h-3.5 w-3.5" />
            Scan Instead
          </button>
        )}
      </div>

      {locked && shopLookupState === "found" && shop ? (
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-700 flex items-start gap-4 shadow-inner shadow-black/50">
          <div className="p-2 bg-indigo-950 rounded-lg">
            <BuildingStorefrontIcon className="h-6 w-6 text-indigo-400" />
          </div>
          <div className="flex-1 min-w-0 flex flex-col justify-center">
            <p className="font-semibold text-white truncate text-base leading-tight">{shop.name}</p>
            <p className="text-xs text-gray-400 truncate mt-0.5">{shop.location}</p>
            <p className="text-[10px] font-mono text-gray-500 truncate mt-1">
              {printerAddress}
            </p>
          </div>
          <button
            type="button"
            onClick={onClearLocked}
            className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded transition-colors"
            title="Clear selected shop"
          >
            <XCircleIcon className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <input
          type="text"
          required
          readOnly={locked}
          placeholder="0x..."
          value={printerAddress}
          onChange={(e) => setPrinterAddress(e.target.value)}
          className={`w-full px-3 py-2.5 rounded-lg bg-gray-800 border ${
            shopLookupState === 'not-found' 
              ? 'border-red-500/50 focus:border-red-500' 
              : shopLookupState === 'found'
                ? 'border-green-500/50 focus:border-green-500'
                : 'border-gray-700 focus:border-indigo-500'
          } focus:outline-none font-mono text-sm transition-colors`}
        />
      )}

      {/* Inline shop resolution feedback */}
      {(!locked || shopLookupState !== "found") && (
        <div className="text-xs h-4 mt-1">
          {shopLookupState === "loading" && (
            <span className="text-gray-400 animate-pulse">Resolving shop...</span>
          )}
          {shopLookupState === "found" && shop && (
            <span className="text-green-400 flex items-center gap-1">
              <CheckCircleIcon className="h-3.5 w-3.5" />
              Found: {shop.name} ({shop.location})
            </span>
          )}
          {shopLookupState === "not-found" && printerAddress.length > 0 && (
            <span className="text-red-400 flex items-center gap-1">
              <ExclamationTriangleIcon className="h-3.5 w-3.5" />
              Wallet is not registered as a print shop
            </span>
          )}
        </div>
      )}
    </div>
  );
}
