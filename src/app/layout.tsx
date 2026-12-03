import type { Metadata } from "next";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { AuthProvider } from "@/features/auth/AuthProvider";
import { SyncProvider } from "@/features/sync/SyncProvider";

export const metadata: Metadata = {
  title: "FlowBPMN Studio",
  description: "BPMN 2.0 modeling and process simulation",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body><I18nProvider><AuthProvider><SyncProvider>{children}</SyncProvider></AuthProvider></I18nProvider></body>
    </html>
  );
}
