"use client"

import * as React from "react"
import { Upload, Video } from "lucide-react"

import { LiveCheck } from "@/components/live-check"
import { type Phase, UploadPanel } from "@/components/upload-panel"
import { API_URL, type ApiHealth, fetchHealth, OK_LABELS } from "@/lib/predict"
import { cn } from "@/lib/utils"

type Mode = "photo" | "live"

const TABS: { id: Mode; label: string; Icon: typeof Upload }[] = [
  { id: "photo", label: "Photo", Icon: Upload },
  { id: "live", label: "Open check · caméra", Icon: Video },
]

/** The two ways to check a blister pack: send a photo, or film it live. */
export function CheckPanel({ onPhase }: { onPhase?: (phase: Phase) => void }) {
  const [mode, setMode] = React.useState<Mode>("photo")
  const [health, setHealth] = React.useState<ApiHealth | null | undefined>(undefined)

  React.useEffect(() => {
    const controller = new AbortController()
    fetchHealth(controller.signal).then((h) => {
      if (!controller.signal.aborted) setHealth(h)
    })
    return () => controller.abort()
  }, [])

  const hasGoodClass = health ? health.classes.some((c) => OK_LABELS.has(c.toLowerCase())) : true
  const f1 = health?.test_macro_f1

  return (
    <div className="w-full max-w-[560px]">
      <header>
        <h1 className="mb-2 font-heading text-[clamp(27px,5vw,36px)] font-bold leading-[1.1] tracking-[-0.02em] text-pd-ink">
          Vérifiez l’emballage de votre médicament
        </h1>
        <p className="mb-5 max-w-[48ch] text-pd-muted">
          Envoyez une photo de la plaquette, ou ouvrez la caméra et montrez-la : l’analyse indique si l’emballage est conforme (vert) ou
          défectueux (rouge).
        </p>
      </header>

      <section className="rounded-[20px] border border-pd-line bg-pd-card/95 p-[22px] shadow-[0_24px_60px_rgb(20_40_45/0.14)] backdrop-blur">
        <div role="tablist" aria-label="Mode d’analyse" className="mb-5 grid grid-cols-2 gap-1 rounded-full bg-pd-soft p-1">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => {
                setMode(id)
                // the photo is analysed on the result page: back on this tab, nothing is being checked here
                if (id === "photo") onPhase?.("idle")
              }}
              className={cn(
                "flex cursor-pointer items-center justify-center gap-2 rounded-full px-3 py-2.5 text-[15px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pd-ink",
                mode === id ? "bg-pd-card text-pd-ink shadow-sm" : "text-pd-muted hover:text-pd-ink",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {!hasGoodClass ? (
          <p className="mb-4 rounded-xl bg-pd-soft px-3.5 py-2.5 text-[13px] text-pd-ink">
            Le modèle actuellement chargé reconnaît des types de défauts mais n’a pas de classe « conforme ». Entraînez le modèle conforme /
            défectueux dans Colab (notebook/training.ipynb), puis remplacez <code>models/model_finetuned.pth</code>.
          </p>
        ) : null}

        {mode === "photo" ? <UploadPanel /> : <LiveCheck onPhase={onPhase} hasGoodClass={hasGoodClass} />}
      </section>

      <p className="mt-4 px-1 text-[13px] text-pd-muted">
        {health?.kind === "detector" ? `Analyse par ${health.model ?? "YOLO"}, détecteur de défauts` : "Analyse par EfficientNet-B0 fine-tuné"}
        {typeof f1 === "number" ? ` · Macro-F1 ${f1.toFixed(3).replace(".", ",")} sur le jeu de test` : ""} · API :{" "}
        <code className="text-pd-ink">{API_URL}</code>
        {health === null ? " (non joignable)" : ""}
      </p>
    </div>
  )
}
