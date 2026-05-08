"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useShop, Shop } from "@/hooks/useShop";
import { ShopQRCode } from "@/components/ShopQRCode";
import {
  BuildingStorefrontIcon,
  ShieldCheckIcon,
  ExclamationTriangleIcon,
  ComputerDesktopIcon,
} from "@heroicons/react/24/outline";

const HARDHAT_CHAIN_ID = 31337;

export default function ShopPage() {
  const { isConnected, address } = useAccount();
  const chainId = useChainId();
  const isWrongNetwork = isConnected && chainId !== HARDHAT_CHAIN_ID;
  const { switchChain, isPending: isSwitching } = useSwitchChain();

  const { getShop } = useShop();
  const [shop, setShop] = useState<Shop | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isConnected || !address) {
      setShop(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getShop(address)
      .then((result) => {
        if (!cancelled) setShop(result);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, address, chainId]);

  // ── Not connected ────────────────────────────────────────────────────────
  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-6 py-20">
        <BuildingStorefrontIcon className="h-12 w-12 text-indigo-400" />
        <h1 className="text-2xl font-bold">Shop Owner Portal</h1>
        <p className="text-gray-400 text-center max-w-md">
          Connect the wallet you want to use as your shop&apos;s identity.
          You&apos;ll register on-chain and get a QR code customers can scan to
          send you encrypted print jobs.
        </p>
        <ConnectButton />
      </div>
    );
  }

  // ── Wrong network ───────────────────────────────────────────────────────
  if (isWrongNetwork) {
    return (
      <div className="max-w-xl mx-auto">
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
      </div>
    );
  }

  // ── Loading ─────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <span className="animate-spin h-6 w-6 border-2 border-indigo-400 border-t-transparent rounded-full" />
      </div>
    );
  }

  // ── Not yet registered ───────────────────────────────────────────────────
  if (!shop || !shop.active) {
    return (
      <div className="max-w-xl mx-auto flex flex-col items-center gap-6 py-12 text-center">
        <BuildingStorefrontIcon className="h-12 w-12 text-indigo-400" />
        <h1 className="text-2xl font-bold">Register Your Shop</h1>
        <p className="text-gray-400 max-w-md">
          This wallet isn&apos;t registered as a print shop yet. Complete a
          one-time on-chain registration with your shop name and location to
          start receiving encrypted print jobs.
        </p>
        <p className="text-xs text-gray-500 font-mono break-all max-w-sm">
          Wallet: {address}
        </p>
        <Link
          href="/shop/register"
          className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 rounded-lg font-medium transition-colors"
        >
          Register This Shop
        </Link>
      </div>
    );
  }

  // ── Registered: show shop info + QR ──────────────────────────────────────
  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">My Shop</h1>
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border bg-green-950 text-green-300 border-green-700">
          <ShieldCheckIcon className="h-3.5 w-3.5" />
          Registered
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Shop details card */}
        <div className="flex flex-col gap-4 p-5 rounded-xl bg-gray-900 border border-gray-800">
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-500 mb-1">
              Shop Name
            </p>
            <p className="text-lg font-semibold text-white">{shop.name}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-500 mb-1">
              Location
            </p>
            <p className="text-sm text-gray-300">{shop.location}</p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-500 mb-1">
              Wallet Address
            </p>
            <p className="text-xs font-mono text-gray-400 break-all">
              {shop.wallet}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-gray-500 mb-1">
              Registered At
            </p>
            <p className="text-sm text-gray-300">
              {new Date(Number(shop.registeredAt) * 1000).toLocaleString()}
            </p>
          </div>
        </div>

        {/* QR card */}
        <div className="flex flex-col items-center gap-3 p-5 rounded-xl bg-gray-900 border border-gray-800">
          <p className="text-sm font-medium text-gray-300">
            Customer-facing QR code
          </p>
          <ShopQRCode
            shopAddress={shop.wallet}
            shopName={shop.name}
            shopLocation={shop.location}
          />
          <p className="text-xs text-gray-500 text-center max-w-xs mt-2">
            Print this and display it at your counter. Customers scan it to send
            you an encrypted print job — no need to type your wallet address.
          </p>
        </div>
      </div>

      {/* Launch Agent Button */}
      <div className="mt-8 flex justify-center">
        <a
          href={`secureprint://login?address=${shop.wallet}`}
          className="flex items-center gap-2 px-8 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-semibold shadow-lg shadow-indigo-900/20 transition-all hover:-translate-y-0.5 active:translate-y-0"
        >
          <ComputerDesktopIcon className="h-5 w-5" />
          Launch Printer Agent Desktop App
        </a>
      </div>
    </div>
  );
}
