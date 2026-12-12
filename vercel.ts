import type { VercelConfig } from "@vercel/config/v1";

export const config: VercelConfig = {
  framework: "nextjs",
  fluid: true,
  // Keep this app private for now: skip production builds, so only
  // protected preview deployments exist. Remove this line to go public.
  ignoreCommand: '[ "$VERCEL_ENV" = "production" ]',
  headers: [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ],
};
