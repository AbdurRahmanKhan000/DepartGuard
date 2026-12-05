import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The database drivers run on the server only and must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // The SQL migrations are read from disk when the local database starts.
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql"] },
  poweredByHeader: false,
};

export default nextConfig;
