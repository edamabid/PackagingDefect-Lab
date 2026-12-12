import type { Metadata } from "next"
import { Bricolage_Grotesque, Figtree } from "next/font/google"
import "./globals.css"

const heading = Bricolage_Grotesque({ variable: "--font-head", subsets: ["latin"], weight: ["500", "700"] })
const body = Figtree({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600"] })

export const metadata: Metadata = {
  title: "Analyser l’emballage de votre médicament · PackagingDefect Lab",
  description: "Inspection visuelle automatisée des emballages pharmaceutiques par deep learning (EfficientNet-B0).",
}

// follows the system's light or dark setting through the .dark class (read by shadcn and the 3D blister)
const themeScript = `(()=>{const q=matchMedia("(prefers-color-scheme: dark)");const s=()=>document.documentElement.classList.toggle("dark",q.matches);s();q.addEventListener("change",s)})()`

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" suppressHydrationWarning className={`${heading.variable} ${body.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
