"use client";

/**
 * useIPFS.ts
 *
 * Hook for uploading an encrypted ciphertext blob to IPFS via the
 * server-side /api/ipfs/upload route (Pinata API keys never leave server).
 */

import { useState } from "react";

interface UploadState {
  uploading: boolean;
  cid: string | null;
  error: string | null;
}

interface UseIPFSReturn extends UploadState {
  uploadToIPFS: (ciphertext: Uint8Array) => Promise<string | null>;
  reset: () => void;
}

export function useIPFS(): UseIPFSReturn {
  const [state, setState] = useState<UploadState>({
    uploading: false,
    cid: null,
    error: null,
  });

  const uploadToIPFS = async (ciphertext: Uint8Array): Promise<string | null> => {
    setState({ uploading: true, cid: null, error: null });
    try {
      const blob = new Blob([ciphertext.buffer as ArrayBuffer], { type: "application/octet-stream" });
      const formData = new FormData();
      formData.append("file", blob, "encrypted.bin");

      const res = await fetch("/api/ipfs/upload", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const { error } = (await res.json()) as { error: string };
        throw new Error(error ?? "Upload failed");
      }

      const { cid } = (await res.json()) as { cid: string };
      setState({ uploading: false, cid, error: null });
      return cid;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error";
      setState({ uploading: false, cid: null, error: message });
      return null;
    }
  };

  const reset = () => setState({ uploading: false, cid: null, error: null });

  return { ...state, uploadToIPFS, reset };
}
