import Link from "next/link";
import { ShieldCheckIcon, LockClosedIcon, DocumentTextIcon, TrashIcon } from "@heroicons/react/24/outline";

export default function HomePage() {
  return (
    <div className="flex flex-col items-center text-center gap-12 py-16">
      {/* Hero */}
      <div className="flex flex-col items-center gap-4 max-w-2xl">
        <ShieldCheckIcon className="h-16 w-16 text-indigo-400" />
        <h1 className="text-4xl font-bold tracking-tight">
          Confidential printing,{" "}
          <span className="text-indigo-400">guaranteed.</span>
        </h1>
        <p className="text-lg text-gray-400 leading-relaxed">
          SecurePrint encrypts your document in your browser, splits the key
          using Shamir&apos;s Secret Sharing, and stores only an encrypted copy
          on IPFS. The key is destroyed on-chain the moment printing is confirmed.
        </p>
        <div className="flex flex-wrap justify-center gap-4 mt-4">
          <Link
            href="/print"
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 rounded-lg font-medium transition-colors"
          >
            Print a Document
          </Link>
          <Link
            href="/dashboard"
            className="px-6 py-3 border border-gray-700 hover:border-gray-500 rounded-lg font-medium transition-colors"
          >
            View Dashboard
          </Link>
          <Link
            href="/shop"
            className="px-6 py-3 border border-gray-700 hover:border-gray-500 rounded-lg font-medium transition-colors"
          >
            I&apos;m a Shop Owner
          </Link>
        </div>
      </div>

      {/* Feature cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-4xl">
        <FeatureCard
          icon={<LockClosedIcon className="h-7 w-7 text-indigo-400" />}
          title="AES-256-GCM Encryption"
          description="Your document is encrypted in your browser before it leaves your device. No plaintext ever touches our servers."
        />
        <FeatureCard
          icon={<DocumentTextIcon className="h-7 w-7 text-indigo-400" />}
          title="Shamir Key Splitting"
          description="The encryption key is split into fragments. A threshold number must be combined — impossible to reconstruct individually."
        />
        <FeatureCard
          icon={<TrashIcon className="h-7 w-7 text-indigo-400" />}
          title="On-Chain Key Destruction"
          description="The moment printing is confirmed on-chain, all key fragments are permanently destroyed. The ciphertext becomes unreadable forever."
        />
      </div>
    </div>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col gap-3 p-5 rounded-xl bg-gray-900 border border-gray-800 text-left">
      {icon}
      <h3 className="font-semibold text-white">{title}</h3>
      <p className="text-sm text-gray-400 leading-relaxed">{description}</p>
    </div>
  );
}
