import { type BlockTag, Contract, type ContractRunner } from "ethers"
import { address } from "./types"
import { getAavePool } from "./get-aave-addresses"

const poolAbi = ["function ADDRESSES_PROVIDER() view returns (address)"] as const
const providerAbi = ["function getPriceOracle() view returns (address)"] as const
const oracleAbi = [
	"function getAssetPrice(address asset) view returns (uint256)",
	"function BASE_CURRENCY_UNIT() view returns (uint256)",
] as const

type Oracle = { address: address, unit: bigint }

// The oracle and its base unit are reached through two extra calls, and neither changes between
// blocks, so they are resolved once per chain. Evicts on failure for the same reason the decimals
// cache does: this runs in a long-lived cron process, where a cached rejection would never retry.
const oracleCache = new Map<number, Promise<Oracle>>()

function getOracle(runner: ContractRunner, chainId: number): Promise<Oracle> {
	let cached = oracleCache.get(chainId)
	if (cached === undefined) {
		cached = resolveOracle(runner, chainId).catch(e => {
			oracleCache.delete(chainId)
			throw e
		})
		oracleCache.set(chainId, cached)
	}
	return cached
}

/**
 * Asks the pool which oracle it uses rather than hard-coding one.
 *
 * Governance can swap the oracle behind the addresses provider, and a pinned address would then keep
 * reporting a price the protocol itself has stopped believing — the worst kind of stale metric, since
 * it still looks live.
 */
async function resolveOracle(runner: ContractRunner, chainId: number): Promise<Oracle> {
	const pool = getAavePool(chainId)
	if (!pool) {
		throw new Error(`No Aave pool configured for chain ${chainId}`)
	}
	const provider = await new Contract(pool, poolAbi, runner).ADDRESSES_PROVIDER()
	const oracle = await new Contract(provider, providerAbi, runner).getPriceOracle()
	const unit: bigint = await new Contract(oracle, oracleAbi, runner).BASE_CURRENCY_UNIT()
	return { address: oracle, unit }
}

/**
 * Price of an asset in USD, from Aave's own oracle.
 *
 * Aave quotes every asset against a single base currency — USD, at 1e8 — which is what makes prices
 * from it directly comparable across assets, unlike a swap rate that is denominated in whatever the
 * other side of the pair happens to be. It is also the price the protocol liquidates against, so it
 * is the right number to watch next to a position's health.
 */
export async function getAssetPrice(
	runner: ContractRunner,
	chainId: number,
	token: address,
	blockTag: BlockTag = "latest",
) {
	const oracle = await getOracle(runner, chainId)
	const raw: bigint = await new Contract(oracle.address, oracleAbi, runner)
		.getAssetPrice(token, { blockTag })

	if (raw === 0n) {
		// Aave returns zero for an asset it does not list, which would otherwise publish as a real
		// price of $0 and drag any chart or alert built on it to the floor.
		throw new Error(`Aave oracle on chain ${chainId} has no price for ${token}`)
	}

	return {
		id: `asset-price-${chainId}-${token}`,
		result: Number(raw) / Number(oracle.unit),
		oracle: oracle.address,
	}
}
