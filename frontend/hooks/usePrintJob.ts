"use client";

/**
 * usePrintJob.ts
 *
 * Hook encapsulating all PrintJob smart contract interactions:
 *  - createJob()
 *  - cancelJob()
 *  - getJob()
 *  - getJobsByOwner()
 */

import { useState } from "react";
import { useWalletClient, usePublicClient } from "wagmi";
import { getContract, parseEventLogs } from "viem";
import { hardhat } from "wagmi/chains";
import { PRINT_JOB_ABI } from "@/lib/abis";

const CONTRACT_ADDRESS = process.env
  .NEXT_PUBLIC_PRINT_JOB_ADDRESS as `0x${string}`;

// ── Types ──────────────────────────────────────────────────────────────────

export enum JobStatus {
  PENDING = 0,
  CLAIMED = 1,
  COMPLETED = 2,
  CANCELLED = 3,
  EXPIRED = 4,
}

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  [JobStatus.PENDING]: "Pending",
  [JobStatus.CLAIMED]: "Claimed",
  [JobStatus.COMPLETED]: "Completed",
  [JobStatus.CANCELLED]: "Cancelled",
  [JobStatus.EXPIRED]: "Expired",
};

export interface PrintJob {
  id: bigint;
  jobOwner: `0x${string}`;
  printer: `0x${string}`;
  ipfsCID: string;
  threshold: bigint;
  fragmentCount: bigint;
  expiryTime: bigint;
  status: JobStatus;
  createdAt: bigint;
  completedAt: bigint;
}

interface ContractState {
  loading: boolean;
  error: string | null;
}

// ── Hook ──────────────────────────────────────────────────────────────────

export function usePrintJob() {
  const { data: walletClient } = useWalletClient();
  // Pin to chainId 31337 (Hardhat) so simulation always targets the local node,
  // regardless of which chain wagmi has as the connected default.
  const publicClient = usePublicClient({ chainId: hardhat.id });
  const [state, setState] = useState<ContractState>({ loading: false, error: null });

  const setLoading = (loading: boolean) =>
    setState((s) => ({ ...s, loading }));
  const setError = (error: string | null) =>
    setState((s) => ({ ...s, error }));

  // ── createJob ───────────────────────────────────────────────────────────

  /**
   * Submit a new print job to the blockchain.
   *
   * @param ipfsCID       CID of the encrypted ciphertext on IPFS.
   * @param keyFragments  Shamir shares of the AES key (each as hex string).
   * @param threshold     Minimum shares needed to reconstruct the key.
   * @param printerAddr   Wallet address of the assigned print shop.
   * @param expirySeconds How long (seconds) before the job expires (300–86400).
   * @returns             The new job ID as a bigint, or null on failure.
   */
  async function createJob(
    ipfsCID: string,
    keyFragments: `0x${string}`[],
    threshold: number,
    printerAddr: `0x${string}`,
    expirySeconds: number
  ): Promise<bigint | null> {
    if (!walletClient || !publicClient) {
      setError("Wallet not connected");
      return null;
    }
    setLoading(true);
    setError(null);
    try {
      const { request } = await publicClient.simulateContract({
        address: CONTRACT_ADDRESS,
        abi: PRINT_JOB_ABI,
        functionName: "createJob",
        args: [ipfsCID, keyFragments, BigInt(threshold), printerAddr, BigInt(expirySeconds)],
        account: walletClient.account,
      });

      const txHash = await walletClient.writeContract(request);
      const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });

      // Extract jobId from the JobCreated event
      const logs = parseEventLogs({
        abi: PRINT_JOB_ABI,
        logs: receipt.logs,
        eventName: "JobCreated",
      });

      const jobId = logs[0]?.args?.jobId ?? null;
      return jobId != null ? BigInt(jobId) : null;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Transaction failed";
      setError(msg);
      throw new Error(msg); // re-throw so callers surface the real revert reason
    } finally {
      setLoading(false);
    }
  }

  // ── cancelJob ───────────────────────────────────────────────────────────

  async function cancelJob(jobId: bigint): Promise<boolean> {
    if (!walletClient || !publicClient) {
      setError("Wallet not connected");
      return false;
    }
    setLoading(true);
    setError(null);
    try {
      const { request } = await publicClient.simulateContract({
        address: CONTRACT_ADDRESS,
        abi: PRINT_JOB_ABI,
        functionName: "cancelJob",
        args: [jobId],
        account: walletClient.account,
      });
      const txHash = await walletClient.writeContract(request);
      await publicClient.waitForTransactionReceipt({ hash: txHash });
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Cancel failed");
      return false;
    } finally {
      setLoading(false);
    }
  }

  // ── getJob ──────────────────────────────────────────────────────────────

  async function getJob(jobId: bigint): Promise<PrintJob | null> {
    if (!publicClient) return null;
    try {
      const result = await publicClient.readContract({
        address: CONTRACT_ADDRESS,
        abi: PRINT_JOB_ABI,
        functionName: "getJob",
        args: [jobId],
      });
      const [id, jobOwner, printer, ipfsCID, threshold, fragmentCount, expiryTime, status, createdAt, completedAt] = result;
      return { id, jobOwner, printer, ipfsCID, threshold, fragmentCount, expiryTime, status: status as JobStatus, createdAt, completedAt };
    } catch {
      return null;
    }
  }

  // ── getJobsByOwner ──────────────────────────────────────────────────────

  async function getJobsByOwner(
    ownerAddr: `0x${string}`,
    fromIndex = 0,
    limit = 50
  ): Promise<PrintJob[]> {
    if (!publicClient) return [];
    try {
      const jobIds = await publicClient.readContract({
        address: CONTRACT_ADDRESS,
        abi: PRINT_JOB_ABI,
        functionName: "getJobsByOwner",
        args: [ownerAddr, BigInt(fromIndex), BigInt(limit)],
      });

      const jobs = await Promise.all((jobIds as bigint[]).map((id) => getJob(id)));
      return jobs.filter((j): j is PrintJob => j !== null);
    } catch {
      return [];
    }
  }

  return {
    ...state,
    createJob,
    cancelJob,
    getJob,
    getJobsByOwner,
  };
}
