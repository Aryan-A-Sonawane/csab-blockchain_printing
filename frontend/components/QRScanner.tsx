"use client";

/**
 * QRScanner.tsx
 *
 * In-app webcam QR scanner. Expects URLs of the form:
 *   <origin>/print?shop=0x...&v=1
 *
 * On a successful scan, calls onResult with the parsed shop address (or a
 * raw 0x... if the QR encodes only an address). Handles permission errors
 * and falls back gracefully.
 */

import { useEffect, useRef, useState } from "react";
import {
  Html5Qrcode,
  Html5QrcodeSupportedFormats,
  type CameraDevice,
} from "html5-qrcode";
import { XMarkIcon, CameraIcon } from "@heroicons/react/24/outline";

interface QRScannerProps {
  onResult: (shopAddress: `0x${string}`) => void;
  onClose: () => void;
}

const ELEMENT_ID = "secureprint-qr-scanner-region";

function extractShopAddress(text: string): `0x${string}` | null {
  const trimmed = text.trim();

  // Case 1: full URL with ?shop=0x...
  try {
    const url = new URL(trimmed);
    const shop = url.searchParams.get("shop");
    if (shop && /^0x[a-fA-F0-9]{40}$/.test(shop)) {
      return shop as `0x${string}`;
    }
  } catch {
    /* not a URL, fall through */
  }

  // Case 2: bare 0x address
  if (/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
    return trimmed as `0x${string}`;
  }

  return null;
}

export function QRScanner({ onResult, onClose }: QRScannerProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const scanner = new Html5Qrcode(ELEMENT_ID, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      verbose: false,
    });
    scannerRef.current = scanner;

    async function start() {
      try {
        const cameras: CameraDevice[] = await Html5Qrcode.getCameras();
        if (cancelled) return;
        if (!cameras || cameras.length === 0) {
          setError("No camera found on this device.");
          setStarting(false);
          return;
        }
        // Prefer back camera if available — usually labelled "back" or "rear"
        const back = cameras.find((c) =>
          /back|rear|environment/i.test(c.label || "")
        );
        const deviceId = back?.id ?? cameras[0].id;

        await scanner.start(
          deviceId,
          {
            fps: 10,
            qrbox: { width: 240, height: 240 },
            aspectRatio: 1.0,
          },
          (decoded) => {
            const shop = extractShopAddress(decoded);
            if (shop) {
              // Stop scanning before bubbling the result up so we don't
              // double-fire on subsequent frames.
              try {
                if (scanner.isScanning) {
                  scanner
                    .stop()
                    .catch(() => {})
                    .finally(() => onResult(shop));
                } else {
                  onResult(shop);
                }
              } catch (e) {
                onResult(shop);
              }
            }
          },
          () => {
            // Per-frame failure (no QR in view) — ignore.
          }
        );
        if (!cancelled) setStarting(false);
      } catch (err: unknown) {
        if (cancelled) return;
        const msg =
          err instanceof Error ? err.message : "Failed to start camera";
        setError(
          msg.includes("Permission")
            ? "Camera permission denied. Allow access and try again."
            : msg
        );
        setStarting(false);
      }
    }

    start();

    return () => {
      cancelled = true;
      // Best-effort teardown — stop() can throw synchronously if not scanning.
      // E.g., under React strict mode double-mounts, the cleanup runs immediately
      // before start() completes.
      if (scannerRef.current) {
        try {
          if (scannerRef.current.isScanning) {
            scannerRef.current
              .stop()
              .catch(() => {})
              .finally(() => {
                try { scannerRef.current?.clear(); } catch (_) {}
              });
          } else {
            scannerRef.current.clear();
          }
        } catch (e) {
          try { scannerRef.current?.clear(); } catch (_) {}
        }
      }
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-gray-900 border border-gray-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <CameraIcon className="h-5 w-5 text-indigo-400" />
            Scan Shop QR Code
          </h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
            aria-label="Close scanner"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
        </div>

        <div
          id={ELEMENT_ID}
          className="w-full aspect-square bg-black rounded-lg overflow-hidden"
        />

        {starting && !error && (
          <p className="text-sm text-gray-400 text-center">
            Starting camera…
          </p>
        )}

        {error && (
          <p className="text-sm text-red-400 text-center">{error}</p>
        )}

        <p className="text-xs text-gray-500 text-center">
          Point the camera at the shop&apos;s QR code. The shop address will
          auto-fill on the form.
        </p>
      </div>
    </div>
  );
}
