import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Next.js only reads .env files from apps/web; the shared keys live in the repo root.
const rootEnv = fileURLToPath(new URL('../../.env.local', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
