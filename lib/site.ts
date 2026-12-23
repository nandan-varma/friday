import type { Metadata } from "next";

export const SITE_URL = "https://friday.nandanvarma.com";
export const SITE_NAME = "Friday";
export const SITE_DESCRIPTION =
  "Friday brings your Google Calendar into one focused workspace, with an AI assistant for managing your schedule.";

export function createMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const url = new URL(path, SITE_URL).toString();
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      url,
    },
    twitter: {
      card: "summary",
      title,
      description,
    },
  };
}

export const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: SITE_NAME,
  description: SITE_DESCRIPTION,
  url: `${SITE_URL}/`,
  applicationCategory: "ProductivityApplication",
  operatingSystem: "Web",
  author: {
    "@type": "Person",
    name: "Nandan Varma",
    url: "https://www.nandan.fyi",
  },
};
