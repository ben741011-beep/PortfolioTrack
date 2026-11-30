import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import { SiteFooter } from "@/app/components/SiteFooter";
import { SiteHeader } from "@/app/components/SiteHeader";
import { AutoLoginGate } from "@/app/components/AutoLoginGate";
import { getAutoLoginCredentials } from "@/lib/auto-login-config";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "家庭資產簿｜親子投資資產管理",
  description: "用一個帳號分開管理自己與孩子的台美股資產",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const autoLogin = Boolean(getAutoLoginCredentials());
  const content = <>
    <SiteHeader autoLogin={autoLogin} />
    {children}
    <SiteFooter />
  </>;
  return (
    <html
      lang="zh-Hant"
      data-scroll-behavior="smooth"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        {autoLogin ? <AutoLoginGate>{content}</AutoLoginGate> : content}
      </body>
    </html>
  );
}
