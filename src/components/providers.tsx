"use client";
import { NextIntlClientProvider } from "next-intl";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "sonner";
import { en, ar } from "@/i18n/messages";
function ThemedToaster({ rtl }: { rtl: boolean }) {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      position={rtl ? "bottom-left" : "bottom-right"}
      dir={rtl ? "rtl" : "ltr"}
      richColors
      closeButton
    />
  );
}
export function Providers({ locale, children }: { locale: string; children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale={locale} messages={locale === "ar" ? ar : en} timeZone="UTC">
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <>
          {children}
          <ThemedToaster rtl={locale === "ar"} />
        </>
      </ThemeProvider>
    </NextIntlClientProvider>
  );
}
