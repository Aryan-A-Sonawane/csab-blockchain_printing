import { NextRequest, NextResponse } from "next/server";
import axios from "axios";

/**
 * POST /api/ipfs/upload
 * Body: FormData with field "file" (the encrypted ciphertext blob)
 *
 * Pinata API keys are server-side only — never exposed to the client.
 */
export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    // Validate file size (max 50MB for MVP)
    const MAX_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      return NextResponse.json({ error: "File exceeds 50MB limit" }, { status: 413 });
    }

    const pinataForm = new FormData();
    pinataForm.append("file", file);
    pinataForm.append(
      "pinataMetadata",
      JSON.stringify({ name: `secureprint-${Date.now()}` })
    );
    pinataForm.append(
      "pinataOptions",
      JSON.stringify({ cidVersion: 1 })
    );

    const jwt = process.env.PINATA_JWT;
    if (!jwt) {
      return NextResponse.json({ error: "PINATA_JWT not configured" }, { status: 500 });
    }

    const response = await axios.post(
      "https://api.pinata.cloud/pinning/pinFileToIPFS",
      pinataForm,
      {
        headers: {
          Authorization: `Bearer ${jwt}`,
        },
        maxBodyLength: Infinity,
      }
    );

    const { IpfsHash } = response.data as { IpfsHash: string };
    return NextResponse.json({ cid: IpfsHash });
  } catch (err: unknown) {
    console.error("[IPFS Upload]", err);
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }
}
