import {DuneSyncOptions, DuneSyncService} from "./dune-sync-service";
import {DuneService} from "./dune-service";
import {Pool} from "pg";
import {describeDatabase} from "../db/describe-database";
import {sleep} from "../../common/sleep";

const DEFAULT_CONNECTION = "postgresql://postgres:mysecretpassword@localhost:5432/postgres"

// Railway's public TCP proxy resets a connection now and then, which killed a run at pool.connect()
// before any work had started. A few attempts cover that without re-running anything expensive.
const CONNECT_ATTEMPTS = 5
const CONNECT_RETRY_MS = 2000

/**
 * Confirms the database is reachable, retrying a reset connection.
 *
 * Deliberately separate from the sync itself rather than retrying the whole operation: a sync may
 * execute a Dune query, and those cost credits, so a transient network fault must not re-run one. The
 * successful probe also leaves an idle client in the pool for the sync to reuse.
 */
async function waitForDatabase(pool: Pool) {
	for (let attempt = 1; ; attempt++) {
		try {
			await pool.query("select 1")
			return
		} catch (e) {
			if (attempt >= CONNECT_ATTEMPTS) {
				throw e
			}
			console.warn(`Database unreachable (attempt ${attempt}/${CONNECT_ATTEMPTS}), retrying:`, e)
			await sleep(CONNECT_RETRY_MS)
		}
	}
}

/**
 * Runs one Dune -> Postgres sync, and fails loudly when it does not work.
 *
 * syncQueryToPostgres signals failure by returning { success: false } instead of throwing, so without
 * this check a reset connection ends the script with a cheerful completion message and exit code 0 —
 * which is exactly what happened. Ending the pool lets the process exit rather than idle on an open
 * connection.
 */
async function runSync(options: Omit<DuneSyncOptions, "apiKey">) {
	const connectionString = process.env.DATABASE_URL || DEFAULT_CONNECTION
	console.log("Connecting to " + describeDatabase(connectionString))
	const pool = new Pool({connectionString})

	try {
		await waitForDatabase(pool)
		const service = new DuneSyncService(pool, new DuneService())
		const result = await service.syncQueryToPostgres({
			...options,
			apiKey: process.env.DUNE_API_KEY!,
		})
		if (!result.success) {
			throw result.error ?? new Error(`Sync of ${result.tableName} reported failure`)
		}
		console.log(`✓ ${result.tableName}: ${result.totalRecords} record(s) over ${result.totalPages} page(s) in ${result.duration}ms`)
	} finally {
		await pool.end()
	}
}

const syncUSDe = () => runSync({
	queryId: "5836121",
	pageSize: 20000,
	tableName: "susde_rates",
	truncateBeforeInsert: true,
	doNotExecute: true,
})

const syncwstETH = () => runSync({
	queryId: "5837743",
	pageSize: 20000,
	tableName: "wsteth_rates",
	truncateBeforeInsert: true,
	doNotExecute: false,
})

const syncweETH = () => runSync({
	queryId: "5873260",
	pageSize: 20000,
	tableName: "weeth_rates",
	truncateBeforeInsert: true,
	doNotExecute: false,
})

async function sync() {
	await syncUSDe()
	console.log("sync USDe completed")
	// await syncwstETH()
	// console.log("sync wstETH completed")
	// await syncweETH()
	// console.log("sync weETH completed")
}

sync().catch(e => {
	console.error("sync failed:", e)
	process.exit(1)
})
