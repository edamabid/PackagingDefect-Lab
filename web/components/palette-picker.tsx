"use client"

import type * as React from "react"

import { GLASS_BLISTER_PALETTES, type GlassBlisterPalette } from "@/components/ui/glass-blister"
import { cn } from "@/lib/utils"

// The ready colour sets as dots: one click repaints the tablets.
export const PICKS: { id: GlassBlisterPalette; name: string }[] = [
  { id: "pharma", name: "Pharma" },
  { id: "ocean", name: "Océan" },
  { id: "blue", name: "Bleu" },
  { id: "violet", name: "Violet" },
  { id: "lavender", name: "Lavande" },
  { id: "sunset", name: "Couchant" },
  { id: "fire", name: "Feu" },
  { id: "aurora", name: "Aurore" },
  { id: "ice", name: "Glace" },
]

export function PalettePicker({
  value,
  onChange,
  className,
  style,
}: {
  value: GlassBlisterPalette
  onChange: (palette: GlassBlisterPalette) => void
  className?: string
  style?: React.CSSProperties
}) {
  const active = PICKS.find((p) => p.id === value)
  return (
    <div
      role="group"
      aria-label="Couleurs des comprimés"
      style={style}
      className={cn(
        "flex items-center gap-1.5 rounded-full border border-white/90 bg-white/85 py-1.5 pr-3.5 pl-1.5 text-[13px] font-medium whitespace-nowrap text-[#23262f] shadow-[0_10px_30px_rgb(30_28_48/0.16)] backdrop-blur max-[400px]:gap-1 max-[400px]:pr-1.5",
        className,
      )}
    >
      {PICKS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          title={name}
          aria-label={name}
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className="size-6 cursor-pointer rounded-full border-0 p-0 shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#23262f] aria-pressed:shadow-[0_0_0_2px_#fff,0_0_0_4px_#23262f] motion-reduce:transition-none max-[400px]:size-5"
          style={{ background: `linear-gradient(90deg, ${GLASS_BLISTER_PALETTES[id].light.join(", ")})` }}
        />
      ))}
      <span className="min-w-[58px] pl-1 max-[400px]:hidden" aria-live="polite">
        {active?.name}
      </span>
    </div>
  )
}
