"use client"

import * as React from "react"
import { useRouter } from "next/navigation"

import { setPendingPhoto } from "@/lib/pending-photo"
import { cn } from "@/lib/utils"

const MAX_MB = 20

export const TIPS: [string, string][] = [
  ["Posez le médicament à plat", " sur une surface unie, et cadrez toute la plaquette."],
  ["Choisissez une bonne lumière", ", sans reflet sur l’aluminium."],
  ["Gardez l’image nette", " : les comprimés et leurs bords doivent rester bien visibles."],
]

export type Phase = "idle" | "scanning" | "ok" | "defect"

interface Picked {
  file: File
  url: string
}

export const btn =
  "mt-3.5 inline-flex cursor-pointer items-center justify-center rounded-full bg-pd-accent px-[22px] py-[11px] font-semibold text-[15px] text-pd-accent-ink transition hover:brightness-110 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-pd-ink disabled:cursor-not-allowed disabled:opacity-45"
export const ghost = "bg-transparent text-pd-ink border-[1.5px] border-pd-line mt-0"

/** Choose one photo of the blister pack; "Analyser l’emballage" opens the result page (/resultat) with it. */
export function UploadPanel() {
  const router = useRouter()
  const [picked, setPicked] = React.useState<Picked | null>(null)
  const [error, setError] = React.useState("")
  const [over, setOver] = React.useState(false)
  const [opening, startOpening] = React.useTransition()
  const input = React.useRef<HTMLInputElement>(null)

  // the preview's object URL lives as long as it is shown
  React.useEffect(() => () => (picked ? URL.revokeObjectURL(picked.url) : undefined), [picked])

  // Next.js keeps this page hidden (React Activity) while another page is open, and the cleanup above has then released
  // the preview: the panel starts empty again when the page shows again
  React.useLayoutEffect(
    () => () => {
      setPicked(null)
      setError("")
      setOver(false)
    },
    [],
  )

  const pick = React.useCallback(
    (list: FileList | null | undefined) => {
      if (!list || !list.length) return
      const f = list[0]
      setError(list.length > 1 ? "Une seule photo à la fois : nous avons gardé la première." : "")
      if (!/^image\/(jpeg|png)$/.test(f.type)) {
        setError(`« ${f.name} » n’est pas un JPG ou un PNG.`)
        return
      }
      if (f.size > MAX_MB * 1048576) {
        setError(`« ${f.name} » dépasse ${MAX_MB} Mo.`)
        return
      }
      setPicked({ file: f, url: URL.createObjectURL(f) })
      router.prefetch("/resultat")
    },
    [router],
  )

  // a picture pasted anywhere on the page
  React.useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files.length) pick(e.clipboardData.files)
    }
    document.addEventListener("paste", onPaste)
    return () => document.removeEventListener("paste", onPaste)
  }, [pick])

  const analyze = () => {
    if (!picked) return
    setPendingPhoto(picked.file)
    startOpening(() => router.push("/resultat"))
  }

  return (
    <div>
      <section aria-label="Choix de la photo">
        {!picked ? (
          <div>
            <div
              data-over={over}
              onDragEnter={(e) => (e.preventDefault(), setOver(true))}
              onDragOver={(e) => (e.preventDefault(), setOver(true))}
              onDragLeave={(e) => (e.preventDefault(), setOver(false))}
              onDrop={(e) => {
                e.preventDefault()
                setOver(false)
                pick(e.dataTransfer.files)
              }}
              className="rounded-[14px] border-2 border-dashed border-pd-line px-5 py-[34px] text-center transition-colors data-[over=true]:border-pd-accent data-[over=true]:bg-pd-soft"
            >
              <svg
                viewBox="0 0 64 48"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                className="mx-auto mb-2.5 h-12 w-16 text-pd-accent"
              >
                <rect x="4" y="6" width="56" height="36" rx="7" />
                <circle cx="18" cy="19" r="4" />
                <circle cx="18" cy="31" r="4" />
                <circle cx="32" cy="19" r="4" />
                <circle cx="32" cy="31" r="4" />
                <circle cx="46" cy="19" r="4" />
                <circle cx="46" cy="31" r="4" />
              </svg>
              <strong className="block font-heading text-[19px] font-semibold text-pd-ink">Déposez votre photo ici</strong>
              <span className="text-[15px] text-pd-muted">ou</span>
              <br />
              <button type="button" className={btn} onClick={() => input.current?.click()}>
                Choisir dans mes fichiers
              </button>
            </div>
            <p className="mx-0.5 mt-3 text-sm text-pd-muted">JPG ou PNG · {MAX_MB} Mo maximum · une seule photo</p>
          </div>
        ) : (
          <div className="text-center">
            <div className="animate-pd-pop relative inline-block max-w-full -rotate-[1.2deg] rounded-md bg-white px-2.5 pt-2.5 pb-[34px] shadow-[0_4px_14px_rgb(20_40_45/0.22)]">
              {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL, not an optimisable asset */}
              <img src={picked.url} alt="Aperçu de votre photo" className="block max-h-[300px] max-w-full rounded-[2px]" />
              <small className="absolute inset-x-3 bottom-[9px] truncate text-left text-xs text-[#51636a]">{picked.file.name}</small>
            </div>

            <div className="mt-5 flex gap-2.5">
              <button type="button" className={cn(btn, ghost, "flex-1 py-[13px]")} onClick={() => input.current?.click()}>
                Changer de photo
              </button>
              <button type="button" className={cn(btn, "mt-0 flex-1 py-[13px]")} onClick={analyze} disabled={opening}>
                {opening ? "Ouverture…" : "Analyser l’emballage"}
              </button>
            </div>
          </div>
        )}

        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png"
          hidden
          onChange={(e) => {
            pick(e.target.files)
            e.target.value = ""
          }}
        />

        <p role="alert" className="mx-0.5 mt-2 min-h-5 text-sm text-pd-danger">
          {error}
        </p>

        <ul className="mt-[22px] grid gap-2.5 text-[15px] text-pd-muted">
          {TIPS.map(([bold, rest]) => (
            <li key={bold} className="flex items-start gap-2.5 before:mt-[9px] before:size-2 before:flex-none before:rounded-full before:bg-pd-accent">
              <span>
                <b className="font-semibold text-pd-ink">{bold}</b>
                {rest}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
