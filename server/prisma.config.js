import "dotenv/config";
import { defineConfig } from "@prisma/config";

export default defineConfig({
  // For Prisma Migrate
  datasource: {
    url: process.env.DATABASE_URL,
  },
  // For Prisma Client
  datasources: {
    db: {
      url: process.env.DATABASE_URL,
    },
  },
});
