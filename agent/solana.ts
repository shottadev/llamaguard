import { Connection } from '@solana/web3.js'

/** Default devnet endpoint. */
export const DEVNET_RPC = 'https://api.devnet.solana.com'

/** Devnet-guarded Connection factory. */
export function solanaConnection(url: string = process.env.SOLANA_RPC_URL ?? DEVNET_RPC): Connection {
  if (process.env.ALLOW_MAINNET !== '1' && /mainnet/i.test(url)) {
    throw new Error(
      `Refusing mainnet RPC "${url}" — this kit is devnet-only. ` +
        `Set ALLOW_MAINNET=1 to override (never with a funded key).`,
    )
  }
  return new Connection(url, 'confirmed')
}
