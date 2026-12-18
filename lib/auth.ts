import { env } from "cloudflare:workers";
import { z } from "zod";
import { type AppDb, getDb } from "@/db";
import { createAuth } from "@/lib/auth-config";

const environmentSchema = z.object({
  AUTH_SECRET: z
    .string()
    .min(32, "AUTH_SECRET must contain at least 32 characters"),
  APP_URL: z.url(),
  GOOGLE_CREDENTIALS: z.string().min(1),
});

const googleCredentialsSchema = z.object({
  web: z.object({
    client_id: z.string().min(1),
    client_secret: z.string().min(1),
  }),
});

function readEnvironment() {
  const environment = environmentSchema.parse({
    AUTH_SECRET: env.AUTH_SECRET,
    APP_URL: env.APP_URL,
    GOOGLE_CREDENTIALS: env.GOOGLE_CREDENTIALS,
  });
  const googleCredentials = googleCredentialsSchema.parse(
    JSON.parse(environment.GOOGLE_CREDENTIALS),
  ).web;
  return {
    secret: environment.AUTH_SECRET,
    baseURL: environment.APP_URL,
    googleClientId: googleCredentials.client_id,
    googleClientSecret: googleCredentials.client_secret,
  };
}

const authByDb = new WeakMap<AppDb, ReturnType<typeof createAuth>>();

/** Per-request Better Auth instance bound to the request-scoped database. */
export function getAuth() {
  const db = getDb();
  let auth = authByDb.get(db);
  if (!auth) {
    auth = createAuth(db, readEnvironment());
    authByDb.set(db, auth);
  }
  return auth;
}
