import type { Metadata } from "next";
import { notFound } from "next/navigation";
import TestCartes from "./TestCartes";

export const metadata: Metadata = { title: "Aperçu des raretés", robots: { index: false } };

/** Page de travail : visible en local et sur les aperçus Vercel, jamais sur le site en ligne. */
export default function Page() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <TestCartes />;
}
