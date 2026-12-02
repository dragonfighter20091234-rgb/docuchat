import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "DocuChat | Ask your documents",
  description: "Private PDF question answering with page-cited sources.",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
