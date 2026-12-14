/**
 * CREATE TABLE statements for tables the app creates itself on first use, so an existing data folder works without
 * `npm run db:push`. Pure strings (no DB import) so `__tests__/ddl.test.ts` can check them against the Drizzle schema:
 * the live data folder gets these tables, while `db:push` (and so a fresh test DB) builds them from the schema, and the
 * two must never drift apart.
 */

export const INVITE_CODES_DDL = `
CREATE TABLE IF NOT EXISTS \`invite_codes\` (
	\`id\` text PRIMARY KEY NOT NULL,
	\`code_hash\` text NOT NULL,
	\`hint\` text NOT NULL,
	\`created_by\` text NOT NULL,
	\`created_at\` integer NOT NULL,
	\`expires_at\` integer NOT NULL,
	\`claim_hash\` text,
	\`claim_expires_at\` integer,
	\`used_at\` integer,
	\`used_by\` text,
	\`revoked_at\` integer,
	FOREIGN KEY (\`created_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (\`used_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE set null
);
CREATE UNIQUE INDEX IF NOT EXISTS \`invite_codes_code_hash_unique\` ON \`invite_codes\` (\`code_hash\`);
CREATE INDEX IF NOT EXISTS \`invite_codes_created\` ON \`invite_codes\` (\`created_at\`);
`;

export const USER_API_KEYS_DDL = `
CREATE TABLE IF NOT EXISTS \`user_api_keys\` (
	\`user_id\` text NOT NULL,
	\`provider\` text NOT NULL,
	\`secret\` text NOT NULL,
	\`hint\` text NOT NULL,
	\`updated_at\` integer NOT NULL,
	PRIMARY KEY(\`user_id\`, \`provider\`),
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
`;

export const TEMP_ACCOUNTS_DDL = `
CREATE TABLE IF NOT EXISTS \`temp_accounts\` (
	\`user_id\` text PRIMARY KEY NOT NULL,
	\`created_by\` text,
	\`created_at\` integer NOT NULL,
	\`expires_at\` integer NOT NULL,
	FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
);
CREATE INDEX IF NOT EXISTS \`temp_accounts_expires\` ON \`temp_accounts\` (\`expires_at\`);
`;
