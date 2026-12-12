"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowRight, Brain, Camera, Gauge } from "lucide-react"

import { Brand } from "@/components/brand"
import { PalettePicker } from "@/components/palette-picker"
import { GlassBlister, type GlassBlisterPalette } from "@/components/ui/glass-blister"
import { useMediaQuery } from "@/hooks/use-media-query"

const FEATURES = [
  { Icon: Camera, text: "Photo ou caméra en direct" },
  { Icon: Brain, text: "EfficientNet-B0 fine-tuné" },
  { Icon: Gauge, text: "Résultat en moins d’une seconde" },
]

/** The home page: the glass blister, what the project does, and the way in to the check. */
export function LandingPage() {
  const [palette, setPalette] = React.useState<GlassBlisterPalette>("pharma")
  const wide = useMediaQuery("(min-width: 1024px)")
  const centerX = wide ? 0.66 : 0.5

  return (
    <main className="relative h-svh min-h-[560px] w-full overflow-hidden bg-pd-bg">
      <div className="absolute inset-0">
        <GlassBlister palette={palette} theme="auto" wheelZoom={false} centerX={centerX} centerY={wide ? 0.45 : 0.66} />
      </div>

      <Brand />

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-linear-to-t from-pd-bg via-pd-bg/90 to-transparent px-6 pt-24 pb-8 lg:inset-y-0 lg:right-auto lg:flex lg:w-[min(600px,48vw)] lg:items-center lg:bg-none lg:p-0 lg:pl-14">
        <div className="pointer-events-auto max-w-[540px]">
          <p className="mb-3 text-[13px] font-semibold tracking-[0.08em] text-pd-accent uppercase">Deep learning · Industrie pharmaceutique</p>
          <h1 className="font-heading text-[clamp(32px,5.2vw,58px)] font-bold leading-[1.02] tracking-[-0.03em] text-pd-ink">
            Aucune plaquette défectueuse ne doit atteindre le patient.
          </h1>
          <p className="mt-4 max-w-[46ch] text-[17px] leading-relaxed text-pd-muted">
            Un comprimé cassé ou une alvéole vide peut être dangereux. PackagingDefect Lab examine la plaquette et indique si son emballage est
            conforme ou défectueux, à partir d’une photo ou en direct avec la caméra.
          </p>

          <Link
            href="/verifier"
            className="group/cta mt-7 inline-flex items-center gap-2.5 rounded-full bg-pd-accent px-7 py-4 text-[16px] font-semibold text-pd-accent-ink shadow-[0_12px_30px_rgb(27_127_114/0.35)] transition hover:brightness-110 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-pd-ink"
          >
            Vérifier l’emballage de votre médicament
            <ArrowRight className="size-5 transition-transform group-hover/cta:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
          </Link>

          <ul className="mt-7 flex flex-wrap gap-2">
            {FEATURES.map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-2 rounded-full border border-pd-line bg-pd-card/80 px-3 py-1.5 text-[13px] text-pd-ink backdrop-blur">
                <Icon className="size-4 text-pd-accent" aria-hidden="true" />
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <PalettePicker
        value={palette}
        onChange={setPalette}
        className="absolute bottom-5 z-20 hidden -translate-x-1/2 lg:flex"
        style={{ left: `${centerX * 100}%` }}
      />
    </main>
  )
}
