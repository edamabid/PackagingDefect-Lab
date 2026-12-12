import type { Metadata } from "next"

import { InspectionPage } from "@/components/inspection-page"

export const metadata: Metadata = {
  title: "Vérifier l’emballage de votre médicament · PackagingDefect Lab",
}

export default function VerifierPage() {
  return <InspectionPage />
}
