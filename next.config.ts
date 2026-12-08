import type { NextConfig } from 'next';

const config: NextConfig = {
  poweredByHeader: false,
  // Next.js would otherwise append its own section to AGENTS.md on every dev start; our agent rules live in CLAUDE.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['pg'],
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    }];
  },
};
export default config;
