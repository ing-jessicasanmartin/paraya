import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ParaYA — Stop con amigos",
  description: "Una sala, una letra y muchas respuestas. Juega Stop con tus amigos.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
