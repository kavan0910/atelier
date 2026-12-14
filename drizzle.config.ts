import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dialect: "sqlite",
  dbCredentials: { url: `${process.env.ATELIER_DATA_DIR ?? "./data"}/atelier.db` },
});
