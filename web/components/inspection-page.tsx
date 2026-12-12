"use client"

import * as React from "react"

import { Brand } from "@/components/brand"
import { CheckPanel } from "@/components/check-panel"
import { BeadCapsule } from "@/components/ui/bead-capsule"
import { type Phase } from "@/components/upload-panel"

const STATUS: Record<Phase, string> = {
  idle: "Prêt pour l’analyse",
  scanning: "Analyse en cours…",
  ok: "Emballage conforme",
  defect: "Défaut détecté",
}

// The capsule's room, as in its demo: near black, so the clear glass shows
const ROOM = "#0b0f0d"

// Green and pearl beads; the green ones turn red while the camera sees a defect
const BEADS: Record<Phase, string> = {
  idle: "#1fbf75",
  scanning: "#1fbf75",
  ok: "#1fbf75",
  defect: "#e5484d",
}

/** The check page: the glass bead capsule on the left, the photo / camera panel on the right. Always dark. */
export function InspectionPage() {
  const [phase, setPhase] = React.useState<Phase>("idle")

  return (
    <main
      className="dark relative min-h-svh w-full bg-pd-bg text-pd-ink lg:h-svh lg:overflow-hidden"
      style={{ "--pd-bg": ROOM } as React.CSSProperties}
    >
      <div className="relative h-[54svh] min-h-[360px] w-full lg:absolute lg:inset-y-0 lg:left-0 lg:h-full lg:w-[54%]">
        <BeadCapsule
          label="Une gélule de verre remplie de billes vertes et nacrées"
          keyboardHint="Appuyez sur Entrée ou Espace pour secouer les billes, et sur les flèches pour tourner la gélule."
          size={640}
          backgroundColor={ROOM}
          fastColor={BEADS[phase]}
        />

        <Brand back />

        <p
          aria-live="polite"
          data-phase={phase}
          className="pointer-events-none absolute inset-x-0 bottom-5 mx-auto w-fit rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white/80 backdrop-blur lg:bottom-8 data-[phase=defect]:text-[#ff8f92] data-[phase=ok]:text-[#5fe0a0]"
        >
          {STATUS[phase]}
        </p>
      </div>

      <div className="relative z-20 px-4 pt-6 pb-10 lg:absolute lg:inset-y-0 lg:right-0 lg:w-[min(600px,46vw)] lg:overflow-y-auto lg:py-10 lg:pr-10 lg:pl-0">
        <div className="mx-auto w-full max-w-[560px] lg:flex lg:min-h-full lg:items-center">
          <CheckPanel onPhase={setPhase} />
        </div>
      </div>
    </main>
  )
}
