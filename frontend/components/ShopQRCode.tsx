"use client";

/**
 * ShopQRCode.tsx
 *
 * Renders a QR code that encodes a deep link into the SecurePrint customer
 * page with the shop's wallet pre-filled:
 *
 *   {appUrl}/print?shop=0xABC...&v=1
 *
 * Provides "Download PNG" and "Download Poster" actions so the shopkeeper
 * can print and display the QR in their physical shop.
 *
 * Pure client component — qrcode.toDataURL runs in the browser.
 */

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  ArrowDownTrayIcon,
  DocumentArrowDownIcon,
} from "@heroicons/react/24/outline";

interface ShopQRCodeProps {
  shopAddress: `0x${string}`;
  shopName: string;
  shopLocation: string;
  /** Override the origin used in the encoded URL. Defaults to window.location.origin. */
  appUrl?: string;
  /** QR code size in pixels (square). */
  size?: number;
}

function buildShopUrl(appUrl: string, shopAddress: string): string {
  // Strip any trailing slash and append the print path with shop param.
  const base = appUrl.replace(/\/+$/, "");
  return `${base}/print?shop=${shopAddress}&v=1`;
}

export function ShopQRCode({
  shopAddress,
  shopName,
  shopLocation,
  appUrl,
  size = 256,
}: ShopQRCodeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [resolvedUrl, setResolvedUrl] = useState<string>("");

  useEffect(() => {
    // Default to window origin (works for both localhost dev and prod).
    const origin =
      appUrl ||
      process.env.NEXT_PUBLIC_APP_URL ||
      (typeof window !== "undefined" ? window.location.origin : "");
    const url = buildShopUrl(origin, shopAddress);
    setResolvedUrl(url);

    // Render to canvas (for inline display) and to data URL (for download).
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, url, {
        width: size,
        margin: 2,
        errorCorrectionLevel: "M",
        color: { dark: "#000000", light: "#ffffff" },
      }).catch((err) => {
        console.error("[ShopQRCode] toCanvas error:", err);
      });
    }
    QRCode.toDataURL(url, {
      width: size * 4, // hi-res for download
      margin: 2,
      errorCorrectionLevel: "M",
    })
      .then(setDataUrl)
      .catch((err) => console.error("[ShopQRCode] toDataURL error:", err));
  }, [shopAddress, appUrl, size]);

  function downloadPNG() {
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `secureprint-qr-${shopName.replace(/\W+/g, "_")}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function downloadPoster() {
    if (!dataUrl) return;
    // Build a printable HTML document with shop name, address and QR.
    // The shopkeeper can open it and Ctrl+P to print directly.
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>SecurePrint QR — ${shopName}</title>
  <style>
    @page { size: A4; margin: 1.5cm; }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 90vh;
      margin: 0;
      padding: 2rem;
      text-align: center;
      color: #111;
    }
    .brand   { font-size: 1.1rem; color: #555; letter-spacing: 0.3em; text-transform: uppercase; }
    .title   { font-size: 2.6rem; font-weight: 700; margin: 0.4rem 0 0.2rem; }
    .name    { font-size: 1.6rem; font-weight: 600; margin: 0.3rem 0; }
    .loc     { font-size: 1rem; color: #555; margin-bottom: 1.6rem; }
    .qr      { padding: 1rem; background: #fff; border: 2px solid #000; border-radius: 8px; }
    .qr img  { display: block; width: 280px; height: 280px; }
    .footer  { margin-top: 1.4rem; font-size: 0.9rem; color: #444; max-width: 32rem; }
    .addr    { font-family: ui-monospace, "SF Mono", Menlo, monospace; font-size: 0.75rem; color: #888; margin-top: 0.6rem; word-break: break-all; }
  </style>
</head>
<body>
  <div class="brand">SecurePrint</div>
  <div class="title">Scan to Print Securely</div>
  <div class="name">${shopName}</div>
  <div class="loc">${shopLocation}</div>
  <div class="qr"><img src="${dataUrl}" alt="Shop QR" /></div>
  <div class="footer">
    Your document is encrypted in your browser. The shop can never read your file —
    only print it once, then the key is destroyed on-chain.
  </div>
  <div class="addr">${shopAddress}</div>
  <script>
    window.addEventListener('load', () => setTimeout(() => window.print(), 250));
  </script>
</body>
</html>`;
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `secureprint-poster-${shopName.replace(/\W+/g, "_")}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="p-4 bg-white rounded-xl">
        <canvas ref={canvasRef} width={size} height={size} />
      </div>

      <p className="text-xs text-gray-500 break-all max-w-xs text-center">
        Encodes:{" "}
        <span className="font-mono text-gray-400">{resolvedUrl || "…"}</span>
      </p>

      <div className="flex gap-3">
        <button
          onClick={downloadPNG}
          disabled={!dataUrl}
          className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
        >
          <ArrowDownTrayIcon className="h-4 w-4" />
          Download PNG
        </button>
        <button
          onClick={downloadPoster}
          disabled={!dataUrl}
          className="flex items-center gap-2 px-4 py-2 border border-gray-700 hover:border-gray-500 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
        >
          <DocumentArrowDownIcon className="h-4 w-4" />
          Printable Poster
        </button>
      </div>
    </div>
  );
}
