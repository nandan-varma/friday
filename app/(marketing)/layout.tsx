import type { Metadata } from "next";
import type { ReactNode } from "react";
import { createMetadata } from "@/lib/site";

export const metadata: Metadata = createMetadata({
  title: "Friday: calendar and AI scheduling assistant",
  description:
    "Friday brings your Google Calendar into one focused workspace, with an AI assistant for managing your schedule.",
  path: "/",
});

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return children;
}
