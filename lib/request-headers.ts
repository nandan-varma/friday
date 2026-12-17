import { headers } from "next/headers";

/** Small seam around next/headers so Node tests can mock request headers. */
export function getRequestHeaders(): Promise<Headers> {
  return headers();
}
