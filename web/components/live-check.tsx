"use client"

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { DefectBoxes } from "@/components/defect-boxes"
import { btn, ghost, type Phase } from "@/components/upload-panel"
import { COLLECT_ZIP_URL, type CollectCounts, type CollectLabel, countsFr, fetchCollectCounts, saveExample, undoLastExample } from "@/lib/collect"
import { type ApiBox, defectProbability, PredictError, predictPackaging } from "@/lib/predict"
import { cn } from "@/lib/utils"

type CameraState = "off" | "starting" | "live" | "error"

interface Reading {
  pDefect: number
  ms: number
  rate: number
  /** the defects the YOLO detector found in the latest frame (none with the classifier) */
  boxes: ApiBox[]
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const FRAME_SIZE = 512 // frames are sent at this size at most: enough for the model (320 px), light on the network
const PAUSE_MS = 120 // breathing time between two analyses

/**
 * The square guide drawn over the video, in the video's own pixels. The video fills its 16:9 box with object-cover,
 * and the guide is the box's centred square, as tall as the box: what the user frames in it is exactly what the model
 * gets, without the hand or the room around it, and without stretching.
 */
function guideCrop(v: HTMLVideoElement) {
  const scale = Math.max(v.clientWidth / v.videoWidth, v.clientHeight / v.videoHeight)
  const side = v.clientHeight > 0 && scale > 0 ? Math.min(v.clientHeight / scale, v.videoWidth, v.videoHeight) : Math.min(v.videoWidth, v.videoHeight)
  return { sx: (v.videoWidth - side) / 2, sy: (v.videoHeight - side) / 2, side }
}

/** The guide's content as a JPEG. */
function snapshot(v: HTMLVideoElement, canvas: HTMLCanvasElement, quality: number) {
  const paint = canvas.getContext("2d")
  if (!paint || v.readyState < 2 || !v.videoWidth) return Promise.resolve(null)
  const { sx, sy, side } = guideCrop(v)
  const size = Math.round(Math.min(side, FRAME_SIZE))
  canvas.width = size
  canvas.height = size
  paint.drawImage(v, sx, sy, side, side, 0, 0, size, size)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
}

/**
 * Open check: the camera films the blister pack and each frame is sent to the API, one at a time (the next frame
 * leaves when the previous answer is back). The verdict is smoothed over the last frames so it does not flicker.
 * The same frames can be recorded with the right answer, to retrain the model on the user's own blister packs.
 */
export function LiveCheck({ onPhase, hasGoodClass = true }: { onPhase?: (phase: Phase) => void; hasGoodClass?: boolean }) {
  const video = React.useRef<HTMLVideoElement>(null)
  const stream = React.useRef<MediaStream | null>(null)
  const run = React.useRef(0)
  const [camera, setCamera] = React.useState<CameraState>("off")
  const [error, setError] = React.useState("")
  const [reading, setReading] = React.useState<Reading | null>(null)
  const [counts, setCounts] = React.useState<CollectCounts | null>(null)
  const [note, setNote] = React.useState("")
  const saving = React.useRef(false)
  const onPhaseRef = React.useRef(onPhase)
  React.useEffect(() => {
    onPhaseRef.current = onPhase
  })

  const defective = reading ? reading.pDefect >= 0.5 : false
  const phase: Phase = camera !== "live" ? "idle" : !reading ? "scanning" : defective ? "defect" : "ok"
  React.useEffect(() => onPhaseRef.current?.(phase), [phase])

  const release = () => {
    run.current++
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    if (video.current) video.current.srcObject = null
  }
  React.useEffect(() => release, [])

  // Next.js keeps this page hidden (React Activity) when the user leaves it, and the cleanup above has released the
  // camera by then: it shows switched off when the page shows again
  React.useLayoutEffect(
    () => () => {
      setCamera("off")
      setReading(null)
      setError("")
      setNote("")
    },
    [],
  )

  // how many examples are already recorded
  React.useEffect(() => {
    const controller = new AbortController()
    fetchCollectCounts(controller.signal).then((c) => {
      if (!controller.signal.aborted) setCounts(c)
    })
    return () => controller.abort()
  }, [])

  const stop = () => {
    release()
    setCamera("off")
    setReading(null)
    setError("")
  }

  const analyse = async (token: number) => {
    const canvas = document.createElement("canvas")
    let smooth: number | null = null
    let last = performance.now()
    while (run.current === token) {
      const v = video.current
      const blob = v ? await snapshot(v, canvas, 0.85) : null
      if (!blob) {
        await wait(100)
        continue
      }
      try {
        const prediction = await predictPackaging(new File([blob], "frame.jpg", { type: "image/jpeg" }))
        if (run.current !== token) return
        const p = defectProbability(prediction)
        smooth = smooth === null ? p : smooth * 0.55 + p * 0.45
        const now = performance.now()
        setReading({ pDefect: smooth, ms: prediction.inference_ms ?? 0, rate: 1000 / (now - last), boxes: prediction.boxes ?? [] })
        last = now
        setError("")
      } catch (e) {
        if (run.current !== token) return
        setError(
          e instanceof PredictError && e.kind === "unreachable"
            ? `${e.message} Lancez-la depuis le dossier du projet : uvicorn api.main:app --port 8000`
            : "L’analyse d’une image a échoué, nouvel essai…",
        )
        await wait(1000)
      }
      await wait(PAUSE_MS)
    }
  }

  const start = async () => {
    setError("")
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Ce navigateur ne donne pas accès à la caméra (ouvrez le site en http://localhost ou en https).")
      setCamera("error")
      return
    }
    setCamera("starting")
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      stream.current = s
      const v = video.current
      if (!v) return
      v.srcObject = s
      await v.play()
      setCamera("live")
      void analyse(++run.current)
    } catch (e) {
      release()
      const name = (e as DOMException).name
      setError(
        name === "NotAllowedError"
          ? "Accès à la caméra refusé. Autorisez-le avec l’icône de la caméra dans la barre d’adresse, puis réessayez."
          : name === "NotFoundError" || name === "OverconstrainedError"
            ? "Aucune caméra trouvée sur cet appareil."
            : name === "NotReadableError"
              ? "La caméra est déjà utilisée par une autre application."
              : "Impossible d’ouvrir la caméra.",
      )
      setCamera("error")
    }
  }

  // Records what is in the guide right now, with the answer the user gives. Not disabled while saving, so the
  // focused button can be pressed again with Space while the user moves the blister pack
  const record = async (label: CollectLabel) => {
    const v = video.current
    if (!v || camera !== "live" || saving.current) return
    saving.current = true
    try {
      const blob = await snapshot(v, document.createElement("canvas"), 0.92)
      if (!blob) throw new Error("la caméra n’a pas encore d’image")
      setCounts(await saveExample(blob, label))
      setNote(label === "good" ? "Image enregistrée comme conforme." : "Image enregistrée comme défectueuse.")
    } catch (e) {
      setNote(`Enregistrement impossible : ${(e as Error).message}`)
    } finally {
      saving.current = false
    }
  }

  const undo = async () => {
    try {
      setCounts(await undoLastExample())
      setNote("Dernière image retirée.")
    } catch (e) {
      setNote(`Impossible d’annuler : ${(e as Error).message}`)
    }
  }

  const pct = reading ? Math.round((defective ? reading.pDefect : 1 - reading.pDefect) * 100) : 0

  return (
    <div>
      <div
        data-verdict={camera === "live" && reading ? (defective ? "defect" : "ok") : "none"}
        className="relative aspect-video overflow-hidden rounded-[14px] border-4 border-pd-line bg-[#0d1417] transition-colors data-[verdict=defect]:border-pd-danger data-[verdict=ok]:border-pd-accent"
      >
        <video ref={video} muted playsInline className={cn("size-full object-cover", camera === "live" ? "opacity-100" : "opacity-0")} />

        {camera === "live" ? (
          // only what is inside this square is analysed (and recorded); the rest of the picture is dimmed
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 aspect-square -translate-x-1/2 rounded-lg border-2 border-dashed border-white/70 shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
          >
            {/* the square is exactly the analysed frame, so the detector's boxes land where the defects are */}
            <DefectBoxes boxes={defective ? reading?.boxes : undefined} />
            <span className="absolute bottom-2 left-1/2 w-max max-w-[calc(100%-1rem)] -translate-x-1/2 rounded-full bg-black/60 px-2.5 py-1 text-center text-xs font-medium text-white">
              Au centre, face imprimée vers vous
            </span>
          </div>
        ) : null}

        {camera !== "live" ? (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div>
              <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mx-auto mb-3 h-12 w-16 text-pd-accent">
                <rect x="4" y="10" width="40" height="30" rx="6" />
                <path d="M44 20l14-8v24l-14-8z" />
                <circle cx="24" cy="25" r="7" />
              </svg>
              <p className="font-heading text-[17px] font-semibold text-white">{camera === "starting" ? "Ouverture de la caméra…" : "Caméra éteinte"}</p>
              <p className="mt-1 text-sm text-white/70">Ouvrez la caméra, puis montrez les comprimés, face imprimée vers vous.</p>
            </div>
          </div>
        ) : null}

        {camera === "live" ? (
          <div
            aria-live="polite"
            className={cn(
              "absolute top-3 left-3 flex items-center gap-2 rounded-full px-3.5 py-2 font-heading text-[15px] font-bold shadow-lg backdrop-blur",
              !reading ? "bg-black/55 text-white" : defective ? "bg-pd-danger text-white" : "bg-pd-accent text-pd-accent-ink",
            )}
          >
            {!reading ? "Analyse…" : defective ? `❌ Défectueux · ${pct} %` : `✅ Conforme · ${pct} %`}
          </div>
        ) : null}

        {camera === "live" && reading ? (
          // top right, beside the live dot, so it never covers the guide's text; phones have no room for it
          <p className="absolute top-1.5 right-8 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white backdrop-blur max-sm:hidden">
            {reading.rate.toFixed(1)} analyses/s · {Math.round(reading.ms)} ms
          </p>
        ) : null}

        {camera === "live" ? <span className="absolute top-3 right-3 size-3 animate-pulse rounded-full bg-red-500 shadow" aria-label="En direct" /> : null}
      </div>

      <div className="mt-4 flex gap-2.5">
        {camera === "live" ? (
          <button type="button" className={cn(btn, ghost, "flex-1 py-[13px]")} onClick={stop}>
            Arrêter la caméra
          </button>
        ) : (
          <button type="button" className={cn(btn, "mt-0 flex-1 py-[13px]")} onClick={start} disabled={camera === "starting"}>
            Ouvrir la caméra
          </button>
        )}
      </div>

      {!hasGoodClass && camera === "live" ? (
        <p className="mt-3 text-[13px] text-pd-muted">
          Le modèle chargé n’a pas de classe « conforme » : il répondra toujours « défectueux ». Remplacez-le par le modèle conforme / défectueux.
        </p>
      ) : null}

      <p role="alert" className="mx-0.5 mt-2 min-h-5 text-sm text-pd-danger">
        {error}
      </p>

      <details className="group mt-2 rounded-[14px] border border-pd-line px-4 py-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-pd-ink [&::-webkit-details-marker]:hidden">
          Le modèle se trompe ? Apprenez-lui vos plaquettes
          <ChevronDown className="size-4 flex-none text-pd-muted transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <p className="mt-2 text-sm text-pd-muted">
          Placez une plaquette dans le cadre, face imprimée vers vous, puis enregistrez l’image avec la bonne réponse. Bougez-la entre deux images (angle,
          distance, lumière) et utilisez plusieurs plaquettes : visez une cinquantaine d’images de chaque sorte. Pour « défectueuse » : une plaquette
          entamée (comprimés déjà sortis) ou un comprimé cassé.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            className={cn(btn, ghost, "mt-0 border-pd-accent px-3 text-pd-accent")}
            onClick={() => record("good")}
            disabled={camera !== "live"}
          >
            ✓ Conforme
          </button>
          <button
            type="button"
            className={cn(btn, ghost, "mt-0 border-pd-danger px-3 text-pd-danger")}
            onClick={() => record("defective")}
            disabled={camera !== "live"}
          >
            ✗ Défectueuse
          </button>
        </div>
        <p aria-live="polite" className="mt-2.5 text-sm text-pd-ink">
          {camera !== "live" ? "Ouvrez d’abord la caméra. " : ""}
          {counts ? `Enregistrées : ${countsFr(counts)}.` : "Compteur indisponible : l’API n’est pas joignable."} {note}
        </p>
        <p className="mt-1 text-[13px] text-pd-muted">Astuce : après un clic, appuyez sur Espace pour enregistrer une autre image avec la même réponse.</p>
        <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
          <button type="button" className="cursor-pointer text-pd-muted underline underline-offset-2 hover:text-pd-ink" onClick={undo}>
            Annuler la dernière image
          </button>
          <a href={COLLECT_ZIP_URL} className="font-semibold text-pd-accent underline underline-offset-2">
            Télécharger le zip pour Colab
          </a>
        </div>
        <p className="mt-2.5 text-[13px] text-pd-muted">
          Ensuite, dans Colab, la section « 2b » du notebook vous demande ce zip. Relancez l’entraînement, puis remplacez{" "}
          <code>models/model_finetuned.pth</code> par le nouveau modèle.
        </p>
      </details>

      <ul className="mt-4 grid gap-2.5 text-[15px] text-pd-muted">
        {[
          ["Les comprimés face à la caméra", " : si la caméra voit le texte imprimé, c’est le dos de la plaquette. Retournez-la."],
          ["Une plaquette, au centre", " : seul le carré en pointillés est analysé. Vers 20 cm, elle le remplit et reste nette ; de plus près, l’image devient floue."],
          ["Tenez-la immobile une seconde", " : le verdict se stabilise sur les dernières images."],
          ["Évitez les reflets", " sur le plastique : inclinez légèrement la plaquette si besoin."],
          ["Autour de 50 %, le modèle hésite", " : ce score n’est pas un vrai verdict."],
        ].map(([bold, rest]) => (
          <li key={bold} className="flex items-start gap-2.5 before:mt-[9px] before:size-2 before:flex-none before:rounded-full before:bg-pd-accent">
            <span>
              <b className="font-semibold text-pd-ink">{bold}</b>
              {rest}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
