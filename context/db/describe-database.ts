/**
 * A connection string with the credentials taken out, for logging.
 *
 * Postgres URLs carry the password inline, so logging one puts a live credential into stdout, CI
 * output and any log aggregator downstream — and into whatever gets pasted when someone reports an
 * error. Host, port and database name are the parts worth seeing anyway: they answer "which database
 * did I just connect to", which is the actual reason for the line.
 *
 * Falls back to a bare placeholder rather than the raw string if parsing fails — an unparseable value
 * is exactly the case where the password might survive into the output.
 */
export function describeDatabase(connectionString: string): string {
	try {
		const url = new URL(connectionString)
		return `${url.host}${url.pathname}`
	} catch {
		return "<unparseable connection string>"
	}
}
