import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { polygonMumbai, hardhat } from "wagmi/chains";

export const wagmiConfig = getDefaultConfig({
  appName: "SecurePrint",
  projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "default",
  chains: [polygonMumbai, hardhat],
  ssr: true,
});
