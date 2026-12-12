"use client"

import * as React from "react"
import Link from "next/link"

import { Brand } from "@/components/brand"
import { DefectBoxes } from "@/components/defect-boxes"
import { PillSpill } from "@/components/ui/pill-spill"
import { type CollectCounts, type CollectLabel, countsFr, saveExample } from "@/lib/collect"
import { getNoPhoto, getPendingPhoto, type PendingPhoto, subscribePendingPhoto } from "@/lib/pending-photo"
import { type ApiPrediction, defectsFr, labelFr, OK_LABELS, PredictError, predictPackaging } from "@/lib/predict"
import { cn } from "@/lib/utils"

type Verdict = "ok" | "defect"

type Outcome = { id: number; kind: "done"; prediction: ApiPrediction } | { id: number; kind: "error"; message: string }

// Pills in three shades of the verdict's colour, and a deeper shade of it for the words, readable on the light page
const LOOK: Record<Verdict, { pills: string[]; ink: string; title: string }> = {
  ok: { pills: ["#1fbf75", "#4fd08f", "#93e2b8"], ink: "#0f6e43", title: "Emballage conforme." },
  defect: { pills: ["#e5484d", "#ee6f72", "#f39c9e"], ink: "#b42328", title: "Emballage défectueux." },
}

// The analysis stays on screen at least this long, so the answer never flashes by
const MIN_WAIT_MS = 1200

// The page's own light colours, as in the pill demo, whatever the system theme; Brand reads them as --pd-* variables
const PAGE_VARS = {
  "--pd-ink": "#141414",
  "--pd-muted": "rgb(20 20 20 / 0.62)",
  "--pd-card": "#ffffff",
  "--pd-accent": "#141414",
  colorScheme: "light",
} as React.CSSProperties

const CSS = `
@keyframes pd-result-rise { from { opacity: 0; transform: translateY(28px); } }
@keyframes pd-result-scan { 0%, 100% { transform: translateY(-15px); } 50% { transform: translateY(15px); } }
@media (prefers-reduced-motion: reduce) {
  @keyframes pd-result-rise { from { opacity: 0; } }
  @keyframes pd-result-scan { 0%, 100% { opacity: 0.3; } 50% { opacity: 1; } }
}`

const primary =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full bg-[#141414] px-6 text-[15px] font-medium text-white transition-colors hover:bg-[#333] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
const secondary =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-[#141414]/20 bg-white/60 px-6 text-[15px] font-medium text-[#141414] backdrop-blur transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#141414]"
const textLink = "cursor-pointer font-medium text-[#141414] underline underline-offset-2 hover:text-black disabled:cursor-wait disabled:opacity-60"
const title = "text-[clamp(2.25rem,6vw,5rem)] leading-[0.95] font-medium tracking-[-0.04em] text-balance"
const lead = "mt-5 max-w-[46ch] text-[15px] leading-[22px] text-[#141414]/70"

/** A gentle entrance: rises and fades in, a beat after `delay` seconds (as in the pill demo). */
function Rise({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <div className={className} style={{ animation: `pd-result-rise 1.1s cubic-bezier(0.22, 1, 0.36, 1) ${delay}s both` }}>
      {children}
    </div>
  )
}

function describe(prediction: ApiPrediction) {
  const verdict: Verdict = prediction.is_defect ? "defect" : "ok"
  // the YOLO detector says which defects it found and where; the classifier only says good or defective
  const found = prediction.boxes ?? []
  const detail = !prediction.is_defect
    ? "Aucun défaut détecté sur la plaquette"
    : found.length
      ? `${found.length > 1 ? `${found.length} défauts trouvés` : "Défaut trouvé"} : ${defectsFr(found)}`
      : prediction.label === "defective"
        ? "Un défaut a été détecté sur la plaquette"
        : `Défaut le plus probable : ${labelFr(prediction.label)}`
  return {
    verdict,
    detail,
    found,
    model: prediction.model ?? "EfficientNet-B0",
    pct: Math.round(prediction.confidence * 100),
    ms: typeof prediction.inference_ms === "number" ? Math.round(prediction.inference_ms) : null,
    noGoodClass: !Object.keys(prediction.probabilities).some((label) => OK_LABELS.has(label.toLowerCase())),
  }
}

/** Records the analysed photo with the right answer, for the next training in Colab (notebook section 2b). */
function Teach({ photo }: { photo: PendingPhoto }) {
  const [saved, setSaved] = React.useState<{ label: CollectLabel; counts: CollectCounts } | null>(null)
  const [error, setError] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  const save = async (label: CollectLabel) => {
    setBusy(true)
    setError("")
    try {
      setSaved({ label, counts: await saveExample(photo.file, label) })
    } catch (e) {
      setError(`Enregistrement impossible : ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div aria-live="polite" className="mt-3 max-w-[56ch] text-[13px] leading-5 text-[#141414]/70">
      {saved ? (
        <p>
          Photo enregistrée comme {saved.label === "good" ? "conforme" : "défectueuse"} pour le prochain entraînement (
          {countsFr(saved.counts)}).
        </p>
      ) : (
        <p>
          Le modèle s’est trompé ? Enregistrez la bonne réponse :{" "}
          <button type="button" className={textLink} onClick={() => save("good")} disabled={busy}>
            c’est conforme
          </button>{" "}
          ·{" "}
          <button type="button" className={textLink} onClick={() => save("defective")} disabled={busy}>
            c’est défectueux
          </button>
        </p>
      )}
      {error ? <p className="text-[#b42328]">{error}</p> : null}
    </div>
  )
}

function Answer({ prediction, photo }: { prediction: ApiPrediction; photo: PendingPhoto }) {
  const { verdict, detail, found, model, pct, ms, noGoodClass } = describe(prediction)
  const look = LOOK[verdict]
  return (
    <>
      <Rise>
        <figure className="mx-auto mb-5 w-fit -rotate-2 rounded-md bg-white p-2 shadow-[0_6px_18px_rgb(20_20_20/0.18)]">
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset */}
            <img
              src={photo.url}
              alt={found.length ? "La photo analysée, défauts encadrés en rouge" : "La photo analysée"}
              // a bigger photo when the detector has boxes to show on it
              className={cn("block max-w-[40vw] rounded-[2px] object-contain", found.length ? "max-h-[20svh]" : "max-h-[11svh]")}
            />
            <DefectBoxes boxes={found} labels={false} />
          </div>
        </figure>
      </Rise>
      <Rise delay={0.05}>
        <p className="text-[13px] font-medium tracking-[0.14em] text-[#141414]/60 uppercase">Résultat de l’analyse</p>
      </Rise>
      <Rise delay={0.1}>
        <h1 className="mt-3 text-[clamp(2.5rem,7vw,7rem)] leading-[0.9] font-medium tracking-[-0.05em] text-balance" style={{ color: look.ink }}>
          {look.title}
        </h1>
      </Rise>
      <Rise delay={0.2}>
        <p className={cn(lead, "mt-4 max-w-[60ch]")}>
          {detail} · confiance {pct} %
        </p>
      </Rise>
      <Rise delay={0.3} className="flex flex-col items-center">
        <Link href="/verifier" className={cn(primary, "mt-6")}>
          Analyser une autre photo
        </Link>
        <p className="mt-3 max-w-[56ch] text-[13px] leading-5 text-[#141414]/55">
          {ms !== null ? `Analyse faite en ${ms} ms par ${model}.` : `Analyse faite par ${model}.`}
          {noGoodClass
            ? " Le modèle chargé ne connaît pas encore les plaquettes conformes : il répond toujours « défectueux ». Entraînez le modèle conforme / défectueux dans Colab (notebook/training.ipynb)."
            : ""}
        </p>
        <Teach photo={photo} />
      </Rise>
    </>
  )
}

function Analysing() {
  return (
    <>
      <div aria-hidden="true" className="relative mx-auto mb-8 h-[60px] w-[80px] text-[#141414]">
        <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="size-full">
          <rect x="4" y="6" width="56" height="36" rx="7" />
          <circle cx="18" cy="19" r="4" />
          <circle cx="18" cy="31" r="4" />
          <circle cx="32" cy="19" r="4" />
          <circle cx="32" cy="31" r="4" />
          <circle cx="46" cy="19" r="4" />
          <circle cx="46" cy="31" r="4" />
        </svg>
        <span
          className="absolute inset-x-[-6px] top-1/2 -mt-px h-0.5 rounded-full bg-[#141414] shadow-[0_0_10px_rgb(20_20_20/0.4)]"
          style={{ animation: "pd-result-scan 1.6s ease-in-out infinite" }}
        />
      </div>
      <h1 className={title}>Analyse en cours…</h1>
      <p className={lead}>Le modèle examine votre plaquette.</p>
    </>
  )
}

function Failed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <Rise>
        <h1 className={title}>Analyse impossible.</h1>
      </Rise>
      <Rise delay={0.1}>
        <p className={lead}>{message}</p>
      </Rise>
      <Rise delay={0.2} className="mt-7 flex flex-wrap justify-center gap-3">
        <button type="button" className={primary} onClick={onRetry}>
          Réessayer
        </button>
        <Link href="/verifier" className={secondary}>
          Choisir une autre photo
        </Link>
      </Rise>
    </>
  )
}

function Missing() {
  return (
    <>
      <Rise>
        <h1 className={title}>Aucune photo à analyser.</h1>
      </Rise>
      <Rise delay={0.1}>
        <p className={lead}>Choisissez d’abord une photo de la plaquette : le résultat de l’analyse s’affichera ici.</p>
      </Rise>
      <Rise delay={0.2}>
        <Link href="/verifier" className={cn(primary, "mt-7")}>
          Choisir une photo
        </Link>
      </Rise>
    </>
  )
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex h-full flex-col">
      <Brand back />
      {/* kept above the heap of pills that settles at the bottom */}
      <div className="flex flex-1 flex-col items-center justify-center px-[5vw] pt-20 pb-[30svh] text-center">{children}</div>
    </div>
  )
}

/**
 * The result of the analysis of the photo chosen on /verifier: pills pour from the top, green when the packaging is
 * fine, red when it is defective, over the verdict.
 */
export function ResultPage({ className }: { className?: string }) {
  const photo = React.useSyncExternalStore(subscribePendingPhoto, getPendingPhoto, getNoPhoto)
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
  const [attempt, setAttempt] = React.useState(0)

  // Next.js keeps this page hidden (React Activity) when the user leaves it: the next visit starts the analysis again,
  // for the photo chosen by then, instead of showing the previous answer
  React.useLayoutEffect(() => () => setOutcome(null), [])

  React.useEffect(() => {
    if (!photo) return
    const controller = new AbortController()
    const started = performance.now()
    const settle = (next: Outcome) => {
      const timer = window.setTimeout(() => setOutcome(next), Math.max(0, MIN_WAIT_MS - (performance.now() - started)))
      controller.signal.addEventListener("abort", () => window.clearTimeout(timer))
    }
    predictPackaging(photo.file, controller.signal).then(
      (prediction) => settle({ id: photo.id, kind: "done", prediction }),
      (error: unknown) => {
        if (controller.signal.aborted) return
        settle({
          id: photo.id,
          kind: "error",
          message:
            error instanceof PredictError && error.kind === "unreachable"
              ? `${error.message} Lancez-la depuis le dossier du projet : uvicorn api.main:app --port 8000`
              : error instanceof PredictError
                ? `Le serveur n’a pas pu analyser cette photo : ${error.message}`
                : "L’analyse a échoué. Réessayez dans un instant.",
        })
      },
    )
    return () => controller.abort()
  }, [photo, attempt])

  // an answer always belongs to the photo it was computed for
  const current = photo && outcome?.id === photo.id ? outcome : null
  const answer = current?.kind === "done" ? describe(current.prediction) : null

  const retry = () => {
    setOutcome(null)
    setAttempt((n) => n + 1)
  }

  const announcement = !photo
    ? "Aucune photo à analyser."
    : !current
      ? "Analyse en cours…"
      : current.kind === "error"
        ? `Analyse impossible. ${current.message}`
        : `${LOOK[answer!.verdict].title} Confiance ${answer!.pct} %.`

  const body = !photo ? (
    <Missing />
  ) : !current ? (
    <Analysing />
  ) : current.kind === "error" ? (
    <Failed message={current.message} onRetry={retry} />
  ) : (
    <Answer prediction={current.prediction} photo={photo} />
  )

  return (
    <main className={cn("relative h-svh min-h-[560px] w-full overflow-hidden bg-[#ebe9e5] text-[#141414]", className)} style={PAGE_VARS}>
      <style href="pd-result-page" precedence="medium">
        {CSS}
      </style>

      <p role="status" className="sr-only">
        {announcement}
      </p>

      {answer && photo ? (
        <PillSpill key={`${photo.id}-${answer.verdict}`} colors={LOOK[answer.verdict].pills}>
          <Frame>{body}</Frame>
        </PillSpill>
      ) : (
        <Frame>{body}</Frame>
      )}
    </main>
  )
}
