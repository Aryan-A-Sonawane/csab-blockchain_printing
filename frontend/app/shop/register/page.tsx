"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useShop } from "@/hooks/useShop";
import {
  BuildingStorefrontIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
} from "@heroicons/react/24/outline";

const HARDHAT_CHAIN_ID = 31337;

type Step = "idle" | "submitting" | "done" | "error";

export default function ShopRegisterPage() {
  const router = useRouter();
  const { isConnected, address } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = isConnected && chainId !== HARDHAT_CHAIN_ID;
  const { switchChain, isPending: isSwitching } = useSwitchChain();
  const { registerShop, getShop } = useShop();

  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);

  // If the connected wallet is already an active shop, surface that early so
  // the user doesn't waste a transaction trying to re-register.
  useEffect(() => {
    if (!address) return;
    let cancelled = false;
    getShop(address).then((shop) => {
      if (!cancelled && shop?.active) setAlreadyRegistered(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, chainId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!address || !name.trim() || !location.trim()) return;

    setStep("submitting");
    setErrorMsg("");
    try {
      await registerShop(name.trim(), location.trim());
      setStep("done");
      // Redirect to /shop after a beat so the user sees the confirmation.
      setTimeout(() => router.push("/shop"), 1500);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Registration failed");
      setStep("error");
    }
  }

  // ── Not connected ────────────────────────────────────────────────────────
  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-6 py-20">
        <BuildingStorefrontIcon className="h-12 w-12 text-indigo-400" />
        <p className="text-gray-400">Connect your wallet to register a shop.</p>
        <ConnectButton />
      </div>
    );
  }

  // ── Done ─────────────────────────────────────────────────────────────────
  if (step === "done") {
    return (
      <div className="flex flex-col items-center gap-4 py-20">
        <CheckCircleIcon className="h-14 w-14 text-green-400" />
        <h2 className="text-2xl font-bold">Shop Registered</h2>
        <p className="text-gray-400">Redirecting to your shop dashboard…</p>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto">
      <h1 className="text-2xl font-bold mb-2">Register Your Print Shop</h1>
      <p className="text-sm text-gray-400 mb-6">
        This is a one-time on-chain transaction. After registration you&apos;ll
        receive a QR code customers can scan to send you encrypted print jobs.
      </p>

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
          </div>
        </div>
      )}

      {alreadyRegistered && (
        <div className="flex items-start gap-3 p-4 mb-6 rounded-lg bg-blue-950 border border-blue-800 text-blue-300">
          <CheckCircleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <p className="text-sm">
            This wallet is already registered as an active shop.{" "}
            <a href="/shop" className="underline hover:text-blue-200">
              Go to your shop dashboard
            </a>
            .
          </p>
        </div>
      )}

      {step === "error" && (
        <div className="flex items-start gap-3 p-4 mb-6 rounded-lg bg-red-950 border border-red-800 text-red-300">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0 mt-0.5" />
          <p className="text-sm">{errorMsg}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-300">
            Shop Name
          </label>
          <input
            type="text"
            required
            placeholder="e.g. QuickPrint, ABC Xerox"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 focus:border-indigo-500 focus:outline-none text-sm"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-300">
            Location
          </label>
          <input
            type="text"
            required
            placeholder="e.g. 123 Main St, Pune, MH"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 focus:border-indigo-500 focus:outline-none text-sm"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-300">
            Wallet Address
          </label>
          <p className="px-3 py-2 rounded-lg bg-gray-900 border border-gray-800 text-xs font-mono text-gray-400 break-all">
            {address}
          </p>
          <p className="text-xs text-gray-500">
            This wallet becomes your shop&apos;s permanent on-chain identity.
            All print jobs assigned to this address can only be claimed by it.
          </p>
        </div>

        <button
          type="submit"
          disabled={
            !name.trim() ||
            !location.trim() ||
            step === "submitting" ||
            isWrongNetwork ||
            alreadyRegistered
          }
          className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-gray-700 disabled:text-gray-500 rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
        >
          {step === "submitting" ? (
            <>
              <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
              Submitting on-chain…
            </>
          ) : (
            "Register Shop"
          )}
        </button>
      </form>
    </div>
  );
}
