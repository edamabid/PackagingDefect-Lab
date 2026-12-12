/** Client for the PackagingDefect Lab FastAPI server (api/main.py, POST /predict). */

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/+$/, "")

/** A defect found by the YOLO detector, in the picture that was analysed. */
export interface ApiBox {
  label: string
  confidence: number
  /** corners x1, y1, x2, y2, from 0 to 1 of the picture's width and height */
  box: [number, number, number, number]
}

export interface ApiPrediction {
  label: string
  confidence: number
  is_defect: boolean
  probabilities: Record<string, number>
  inference_ms?: number
  /** "EfficientNet-B0" (classifier) or the detector's name, e.g. "YOLO26s" */
  model?: string
  /** detector only: the defects found, strongest first */
  boxes?: ApiBox[]
}

export class PredictError extends Error {
  constructor(
    message: string,
    readonly kind: "unreachable" | "rejected",
  ) {
    super(message)
  }
}

/** French names of the model's classes (dataset v4) and of a possible "good" class. */
export const LABELS_FR: Record<string, string> = {
  broken_pill: "Comprimé cassé",
  crack_pill: "Comprimé fissuré",
  color_mismatch: "Couleur non conforme",
  empty_pills: "Alvéole vide",
  foreign_object: "Objet étranger",
  good: "Plaquette conforme",
  defective: "Plaquette défectueuse",
}

export const labelFr = (label: string) => LABELS_FR[label] ?? label.replace(/_/g, " ")

/** "Alvéole vide ×2, comprimé cassé": the defects found, each kind once. */
export function defectsFr(boxes: ApiBox[]) {
  const counts = new Map<string, number>()
  for (const b of boxes) counts.set(b.label, (counts.get(b.label) ?? 0) + 1)
  return [...counts]
    .map(([label, n], i) => {
      const name = labelFr(label)
      return `${i === 0 ? name : name.charAt(0).toLowerCase() + name.slice(1)}${n > 1 ? ` ×${n}` : ""}`
    })
    .join(", ")
}

export const OK_LABELS = new Set(["good", "ok", "normal"])

/** Probability that the blister pack is defective, whatever the model's classes. */
export function defectProbability(p: ApiPrediction): number {
  const good = Object.entries(p.probabilities).find(([label]) => OK_LABELS.has(label.toLowerCase()))
  if (good) return 1 - good[1]
  // no "good" class: keep the model's own decision on the right side of 0.5
  return p.is_defect ? 0.5 + p.confidence / 2 : 0.5 - p.confidence / 2
}

export interface ApiHealth {
  classes: string[]
  device: string
  /** which model answers: the EfficientNet-B0 classifier, or the YOLO detector when models/detector.pt exists */
  kind?: "classifier" | "detector"
  model?: string
  test_macro_f1?: number | null
}

export async function fetchHealth(signal?: AbortSignal): Promise<ApiHealth | null> {
  try {
    const response = await fetch(`${API_URL}/health`, { signal })
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

export async function predictPackaging(file: File, signal?: AbortSignal): Promise<ApiPrediction> {
  const body = new FormData()
  body.append("file", file)
  let response: Response
  try {
    response = await fetch(`${API_URL}/predict`, { method: "POST", body, signal })
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error
    throw new PredictError(`Impossible de joindre l'API d'analyse (${API_URL}).`, "unreachable")
  }
  if (!response.ok) {
    let detail = ""
    try {
      detail = (await response.json()).detail ?? ""
    } catch {}
    throw new PredictError(detail || `Le serveur a répondu ${response.status}.`, "rejected")
  }
  return response.json()
}
