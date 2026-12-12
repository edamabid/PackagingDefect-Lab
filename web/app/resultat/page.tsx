import type { Metadata } from "next"
import { Host_Grotesk } from "next/font/google"

import { ResultPage } from "@/components/result-page"

// the typeface of the pill demo the result page follows
const hostGrotesk = Host_Grotesk({ subsets: ["latin"] })

export const metadata: Metadata = {
  title: "Résultat de l’analyse · PackagingDefect Lab",
}

export default function ResultatPage() {
  return <ResultPage className={hostGrotesk.className} />
}
