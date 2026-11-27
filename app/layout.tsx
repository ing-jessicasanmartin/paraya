import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ParaYA — Stop en línea",
  description: "Crea una sala, comparte el PIN y juega Stop en tiempo real con tus amigos.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
