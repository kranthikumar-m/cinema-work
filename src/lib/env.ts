const optionalEnvFallbacks = {
  DATABASE_URL: "file:./data/cinema.sqlite",
  AUTH_SECRET: "local-dev-auth-secret-change-in-production",
} as const;
const productionSupabaseProjectUrl = "https://jnevaakkhhndokvnickz.supabase.co";

function getOptionalEnvVar(key: string, fallback?: string): string | undefined {
  return process.env[key] ?? fallback;
}

function getConfiguredDatabaseUrl(): string | undefined {
  const isProduction = (process.env.NODE_ENV || "development") === "production";
  const configuredUrl =
    process.env.DATABASE_URL ??
    process.env.SUPABASE_URL ??
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  if (configuredUrl) {
    return configuredUrl;
  }

  if (isProduction) {
    return productionSupabaseProjectUrl;
  }

  return optionalEnvFallbacks.DATABASE_URL;
}

// Links in emails, share previews and the sitemap need a full address. On Vercel
// the platform provides it, so setting NEXT_PUBLIC_SITE_URL is optional there.
function getSiteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;

  const vercelHost =
    process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL
      : process.env.VERCEL_URL;
  return vercelHost ? `https://${vercelHost}` : "http://localhost:3000";
}

function getConfiguredEnvVar(key: string): string | undefined {
  const allowFallbacks = (process.env.NODE_ENV || "development") !== "production";
  const fallback =
    allowFallbacks && key in optionalEnvFallbacks
      ? optionalEnvFallbacks[key as keyof typeof optionalEnvFallbacks]
      : undefined;

  return getOptionalEnvVar(key, fallback);
}

export const env = {
  TMDB_API_KEY: getOptionalEnvVar("TMDB_API_KEY"),
  GOOGLE_IMAGES_USER_AGENT: getOptionalEnvVar("GOOGLE_IMAGES_USER_AGENT"),
  DATABASE_URL: getConfiguredDatabaseUrl(),
  SUPABASE_SERVICE_ROLE_KEY: getOptionalEnvVar("SUPABASE_SERVICE_ROLE_KEY"),
  AUTH_SECRET: getConfiguredEnvVar("AUTH_SECRET"),
  ADMIN_BOOTSTRAP_EMAIL: getOptionalEnvVar("ADMIN_BOOTSTRAP_EMAIL"),
  ADMIN_BOOTSTRAP_PASSWORD: getOptionalEnvVar("ADMIN_BOOTSTRAP_PASSWORD"),
  YOUTUBE_API_KEY: getOptionalEnvVar("YOUTUBE_API_KEY"),
  OMDB_API_KEY: getOptionalEnvVar("OMDB_API_KEY"),
  X_BEARER_TOKEN: getOptionalEnvVar("X_BEARER_TOKEN"),
  SPOTIFY_CLIENT_ID: getOptionalEnvVar("SPOTIFY_CLIENT_ID"),
  SPOTIFY_CLIENT_SECRET: getOptionalEnvVar("SPOTIFY_CLIENT_SECRET"),
  GENIUS_ACCESS_TOKEN: getOptionalEnvVar("GENIUS_ACCESS_TOKEN"),
  CRON_SECRET: getOptionalEnvVar("CRON_SECRET"),
  CONTACT_EMAIL: getOptionalEnvVar("CONTACT_EMAIL"),
  SMTP_HOST: getOptionalEnvVar("SMTP_HOST") || "smtp.gmail.com",
  SMTP_PORT: Number(getOptionalEnvVar("SMTP_PORT")) || 465,
  SMTP_USER: getOptionalEnvVar("SMTP_USER"),
  SMTP_PASSWORD: getOptionalEnvVar("SMTP_PASSWORD"),
  MAIL_FROM: getOptionalEnvVar("MAIL_FROM"),
  TWITTER_MENTIONS_API_KEY: getOptionalEnvVar("TWITTER_MENTIONS_API_KEY"),
  TWITTER_MENTIONS_API_URL: getOptionalEnvVar(
    "TWITTER_MENTIONS_API_URL",
    "https://api.twitterapi.io/twitter/tweet/advanced_search"
  ),
  TMDB_BASE_URL:
    getOptionalEnvVar("TMDB_BASE_URL", "https://api.themoviedb.org/3") ||
    "https://api.themoviedb.org/3",
  NEXT_PUBLIC_SITE_URL: getSiteUrl(),
  NODE_ENV: process.env.NODE_ENV || "development",
} as const;

export function requireEnvVar(key: string): string {
  const value = getConfiguredEnvVar(key);

  if (!value) {
    throw new Error(
      `Missing required environment variable: ${key}. Check your deployment environment or .env.local file.`
    );
  }

  return value;
}
