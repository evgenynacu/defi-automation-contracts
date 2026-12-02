import {Pool} from "pg"
import {DataService} from "./service/data-service"
import {ContractRunner, ethers} from "ethers"
import {SyncService} from "./service/sync-service"
import {DuneService} from "./service/dune-service"
import {DuneSyncService} from "./service/dune-sync-service"
import {StrategyService} from './service/strategy-service'
import {MetricPublisher} from "./service/metric-publisher"
import {describeDatabase} from "./db/describe-database"

export type Context = {
	connectionString: string
	connectionPool: Pool
	dataService: DataService
	syncService: SyncService
	duneService: DuneService
	duneSyncService: DuneSyncService
	strategyService: StrategyService
	metricPublisher: MetricPublisher
	ethRunner: ContractRunner
	arbRunner: ContractRunner
}

export async function createContext(): Promise<Context> {
	const connectionString = process.env.DATABASE_URL || "postgresql://postgres:mysecretpassword@localhost:5432/postgres"
	console.log("Connecting to " + describeDatabase(connectionString))
	const connectionPool = new Pool({ connectionString })

	const ethRunner = new ethers.JsonRpcProvider(process.env.ETHEREUM_RPC_URL || "https://eth.llamarpc.com")
	const arbRunner = new ethers.JsonRpcProvider(process.env.ARBITRUM_RPC_URL || "https://arb1.arbitrum.io/rpc")
	const plasmaRunner = new ethers.JsonRpcProvider(process.env.PLASMA_RPC_URL || "https://rpc.plasma.to")

	const dataService = new DataService(ethRunner, arbRunner, plasmaRunner)
	const metricPublisher = new MetricPublisher()
	const syncService = new SyncService(connectionPool, dataService, metricPublisher)
	const duneService = new DuneService()
	const duneSyncService = new DuneSyncService(connectionPool, duneService)
	const strategyService = new StrategyService(connectionPool)

	return {
		connectionString,
		connectionPool,
		dataService,
		syncService,
		duneService,
		duneSyncService,
		strategyService,
		metricPublisher,
		ethRunner,
		arbRunner,
	}
}