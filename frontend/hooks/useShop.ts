"use client";

/**
 * useShop.ts
 *
 * Hook for PrintRegistry contract interactions:
 *  - registerShop(name, location)   → submit on-chain registration
 *  - isRegistered(wallet)           → bool
 *  - getShop(wallet)                → full Shop struct
 *  - deregisterShop(wallet)         → mark inactive (self or contract owner only)
 */

import { useState } from "react";
import { useWalletClient, usePublicClient } from "wagmi";
import { hardhat } from "wagmi/chains";
import { PRINT_REGISTRY_ABI } from "@/lib/abis";

const REGISTRY_ADDRESS = process.env
  .NEXT_PUBLIC_PRINT_REGISTRY_ADDRESS as `0x${string}`;

export interface Shop {
  wallet: `0x${string}`;
  name: string;
  location: string;
  active: boolean;
  registeredAt: bigint;
}

interface ContractState {
  loading: boolean;
  error: string | null;
}

export function useShop() {
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient({ chainId: hardhat.id });
  const [state, setState] = useState<ContractState>({ loading: false, error: null });

  const setLoading = (loading: boolean) => setState((s) => ({ ...s, loading }));
  const setError = (error: string | null) => setState((s) => ({ ...s, error }));

  // ── registerShop ────────────────────────────────────────────────────────

  async function registerShop(name: string, location: string): Promise<boolean> {
    if (!walletClient || !publicClient) {
      setError("Wallet not connected");
      return false;
    }
    setLoading(true);
    setError(null);
    try {
      const { request } = await publicClient.simulateContract({
        address: REGISTRY_ADDRESS,
        abi: PRINT_REGISTRY_ABI,
        functionName: "registerShop",
        args: [name, location],
        account: walletClient.account,
      });
      const txHash = await walletClient.writeContract(request);
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Registration failed";
      setError(msg);
      throw new Error(msg);
    } finally {
      setLoading(false);
    }
  }

  // ── deregisterShop ──────────────────────────────────────────────────────

  async function deregisterShop(wallet: `0x${string}`): Promise<boolean> {
    if (!walletClient || !publicClient) {
      setError("Wallet not connected");
      return false;
    }
    setLoading(true);
    setError(null);
    try {
      const { request } = await publicClient.simulateContract({
        address: REGISTRY_ADDRESS,
        abi: PRINT_REGISTRY_ABI,
        functionName: "deregisterShop",
        args: [wallet],
        account: walletClient.account,
      });
      const txHash = await walletClient.writeContract(request);
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Deregistration failed");
      return false;
    } finally {
      setLoading(false);
    }
  }

  // ── isRegistered ────────────────────────────────────────────────────────

  async function isRegistered(wallet: `0x${string}`): Promise<boolean> {
    if (!publicClient) return false;
    try {
      const result = await publicClient.readContract({
        address: REGISTRY_ADDRESS,
        abi: PRINT_REGISTRY_ABI,
        functionName: "isRegistered",
        args: [wallet],
      });
      return result as boolean;
    } catch {
      return false;
    }
  }

  // ── getShop ─────────────────────────────────────────────────────────────

  async function getShop(wallet: `0x${string}`): Promise<Shop | null> {
    if (!publicClient) return null;
    try {
      const result = await publicClient.readContract({
        address: REGISTRY_ADDRESS,
        abi: PRINT_REGISTRY_ABI,
        functionName: "getShop",
        args: [wallet],
      });
      const shop = result as Shop;
      // PrintRegistry returns a zero-initialised struct for unknown wallets;
      // active=false signals "not registered".
      if (!shop.active && shop.registeredAt === 0n) return null;
      return shop;
    } catch {
      return null;
    }
  }

  return {
    ...state,
    registerShop,
    deregisterShop,
    isRegistered,
    getShop,
  };
}
