import type { NextConfig } from 'next';

/**
 * The browser talks to the API through this app at /api, so requests are
 * same-origin wherever the site is served from (localhost, a workspace proxy
 * or Docker). Rewrites are resolved at build time for `next build`.
 */
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  // Stops `next dev` from writing an AGENTS.md file into the project.
  agentRules: false,
  // The sidebar's account menu sits bottom left; keep the dev-only indicator clear of it.
  devIndicators: { position: 'bottom-right' },
  allowedDevOrigins: ['3000--main--kinemlabs--emma66886.workspace.kinemlabs.com'],
  experimental: {
    // Assistant replies stream for as long as the model takes; the default is 30 seconds.
    proxyTimeout: 120_000,
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiTarget}/:path*` }];
  },
};

export default nextConfig;
