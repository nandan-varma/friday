import type { Metadata } from "next";
import type { ReactNode } from "react";
import { createMetadata } from "@/lib/site";

export const metadata: Metadata = createMetadata({
  title: "Friday: support and contact",
  description:
    "Get help with Friday: contact support about calendar sync, Google sign-in, AI chat and account questions.",
  path: "/support",
});

export default function SupportLayout({ children }: { children: ReactNode }) {
  return children;
}
