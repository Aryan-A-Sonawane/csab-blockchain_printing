declare module "shamirs-secret-sharing" {
  /**
   * Split a secret Buffer into `shares` shares, requiring `threshold` to reconstruct.
   */
  export function split(
    secret: Buffer,
    options: { shares: number; threshold: number }
  ): Buffer[];

  /**
   * Reconstruct a secret from at least `threshold` shares.
   */
  export function combine(shares: Buffer[]): Buffer;
}
