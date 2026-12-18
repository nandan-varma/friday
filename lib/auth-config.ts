import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { type AppDb, schema } from "../db/schema";

export interface AuthEnvironment {
  secret: string;
  baseURL: string;
  googleClientId: string;
  googleClientSecret: string;
}

export function createAuth(db: AppDb, environment: AuthEnvironment) {
  return betterAuth({
    secret: environment.secret,
    baseURL: environment.baseURL,
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    account: {
      // Better Auth encrypts OAuth access/refresh tokens with `secret` before
      // storing them and decrypts internally on refresh - no custom crypto needed.
      encryptOAuthTokens: true,
      accountLinking: {
        enabled: true,
        trustedProviders: ["google"],
      },
    },
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: {
      google: {
        clientId: environment.googleClientId,
        clientSecret: environment.googleClientSecret,
        accessType: "offline",
        prompt: "select_account consent",
        scope: ["https://www.googleapis.com/auth/calendar"],
      },
    },
    plugins: [
      passkey(),
      nextCookies(), // must be last
    ],
  });
}
