import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { polygonMumbai, hardhat } from "wagmi/chains";
import { http } from "wagmi";

export const wagmiConfig = getDefaultConfig({
  appName: "SecurePrint",
  projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "default",
  // Hardhat FIRST so it is the default chain in local dev.
  // publicClient defaults to the first chain when no wallet is connected.
  chains: [hardhat, polygonMumbai],
  transports: {
    // Explicit HTTP transport for local node — avoids WalletConnect routing.
    [hardhat.id]: http("http://127.0.0.1:8545"),
    [polygonMumbai.id]: http(),
  },
  ssr: true,
});
