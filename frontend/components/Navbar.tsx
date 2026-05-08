"use client";

import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ShieldCheckIcon } from "@heroicons/react/24/solid";

export function Navbar() {
  return (
    <nav className="border-b border-gray-800 bg-gray-900 px-4 py-3">
      <div className="container mx-auto flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 text-indigo-400 hover:text-indigo-300 transition-colors">
          <ShieldCheckIcon className="h-6 w-6" />
          <span className="text-lg font-semibold tracking-tight">SecurePrint</span>
        </Link>

        <div className="flex items-center gap-6">
          <Link href="/print" className="text-sm text-gray-300 hover:text-white transition-colors">
            New Job
          </Link>
          <Link href="/dashboard" className="text-sm text-gray-300 hover:text-white transition-colors">
            Dashboard
          </Link>
          <Link href="/shop" className="text-sm text-gray-300 hover:text-white transition-colors">
            My Shop
          </Link>
          <ConnectButton
            accountStatus="address"
            chainStatus="icon"
            showBalance={false}
          />
        </div>
      </div>
    </nav>
  );
}
