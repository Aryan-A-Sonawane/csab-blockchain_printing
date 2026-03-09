"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePrintJob, PrintJob, JobStatus, JOB_STATUS_LABEL } from "@/hooks/usePrintJob";
import { ShieldCheckIcon, XCircleIcon, ClockIcon } from "@heroicons/react/24/outline";

// ── Status badge ─────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<JobStatus, string> = {
  [JobStatus.PENDING]:   "bg-yellow-900 text-yellow-300 border-yellow-700",
  [JobStatus.CLAIMED]:   "bg-blue-900 text-blue-300 border-blue-700",
  [JobStatus.COMPLETED]: "bg-green-900 text-green-300 border-green-700",
  [JobStatus.CANCELLED]: "bg-gray-800 text-gray-400 border-gray-700",
  [JobStatus.EXPIRED]:   "bg-red-900 text-red-300 border-red-700",
};

function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${STATUS_COLORS[status]}`}>
      {JOB_STATUS_LABEL[status]}
    </span>
  );
}

// ── Job card ─────────────────────────────────────────────────────────────────

function JobCard({
  job,
  onCancel,
  cancelling,
}: {
  job: PrintJob;
  onCancel: (id: bigint) => void;
  cancelling: boolean;
}) {
  const expiryDate = new Date(Number(job.expiryTime) * 1000);
  const isExpired = Date.now() > Number(job.expiryTime) * 1000;

  return (
    <div className="flex flex-col gap-3 p-5 rounded-xl bg-gray-900 border border-gray-800">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-gray-400">Job <span className="font-mono text-white">#{job.id.toString()}</span></p>
          <p className="text-xs text-gray-500 mt-0.5 font-mono truncate max-w-[200px]">
            {job.printer}
          </p>
        </div>
        <StatusBadge status={job.status} />
      </div>

      {/* IPFS CID (cleared after completion) */}
      <div className="text-xs text-gray-500 font-mono truncate">
        {job.ipfsCID || <span className="text-gray-600 italic">CID destroyed</span>}
      </div>

      {/* Meta row */}
      <div className="flex items-center gap-4 text-xs text-gray-500">
        <span className="flex items-center gap-1">
          <ClockIcon className="h-3.5 w-3.5" />
          Expires: {expiryDate.toLocaleString()}
          {isExpired && <span className="text-red-400 ml-1">(expired)</span>}
        </span>
        <span>{job.fragmentCount.toString()} fragments · threshold {job.threshold.toString()}</span>
      </div>

      {/* Cancel button — only for PENDING jobs */}
      {job.status === JobStatus.PENDING && (
        <button
          onClick={() => onCancel(job.id)}
          disabled={cancelling}
          className="flex items-center gap-1.5 text-xs text-red-400 hover:text-red-300 disabled:opacity-50 transition-colors self-start"
        >
          <XCircleIcon className="h-4 w-4" />
          {cancelling ? "Cancelling..." : "Cancel & Destroy Key"}
        </button>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { isConnected, address } = useAccount();
  const { getJobsByOwner, cancelJob, loading } = usePrintJob();

  const [jobs, setJobs] = useState<PrintJob[]>([]);
  const [fetching, setFetching] = useState(false);
  const [cancellingId, setCancellingId] = useState<bigint | null>(null);

  const fetchJobs = async () => {
    if (!address) return;
    setFetching(true);
    const result = await getJobsByOwner(address);
    setJobs(result.sort((a, b) => Number(b.createdAt - a.createdAt)));
    setFetching(false);
  };

  useEffect(() => {
    if (isConnected && address) fetchJobs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isConnected, address]);

  const handleCancel = async (jobId: bigint) => {
    setCancellingId(jobId);
    const ok = await cancelJob(jobId);
    if (ok) setJobs((prev) => prev.map((j) => j.id === jobId ? { ...j, status: JobStatus.CANCELLED, ipfsCID: "", fragmentCount: 0n } : j));
    setCancellingId(null);
  };

  if (!isConnected) {
    return (
      <div className="flex flex-col items-center gap-6 py-20">
        <ShieldCheckIcon className="h-12 w-12 text-indigo-400" />
        <p className="text-gray-400">Connect your wallet to view your print jobs.</p>
        <ConnectButton />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">My Print Jobs</h1>
        <button
          onClick={fetchJobs}
          disabled={fetching || loading}
          className="text-sm text-indigo-400 hover:text-indigo-300 disabled:opacity-50 transition-colors"
        >
          {fetching ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {fetching && jobs.length === 0 ? (
        <div className="flex justify-center py-16">
          <span className="animate-spin h-6 w-6 border-2 border-indigo-400 border-t-transparent rounded-full" />
        </div>
      ) : jobs.length === 0 ? (
        <div className="text-center py-16 text-gray-500">
          <p>No print jobs found for this wallet.</p>
          <a href="/print" className="text-indigo-400 hover:text-indigo-300 text-sm mt-2 inline-block">
            Create your first job →
          </a>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {jobs.map((job) => (
            <JobCard
              key={job.id.toString()}
              job={job}
              onCancel={handleCancel}
              cancelling={cancellingId === job.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
