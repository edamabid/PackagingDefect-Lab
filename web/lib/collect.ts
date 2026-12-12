/**
 * Examples recorded with the right answer, to retrain the model on the user's own blister packs and camera
 * (api/main.py, /collect routes). The zip goes to the Colab notebook, section 2b.
 */

import { API_URL } from "@/lib/predict"

export type CollectLabel = "good" | "defective"

export interface CollectCounts {
  good: number
  defective: number
}

export const COLLECT_ZIP_URL = `${API_URL}/collect/zip`

async function readCounts(response: Response): Promise<CollectCounts> {
  if (!response.ok) {
    let detail = ""
    try {
      detail = (await response.json()).detail ?? ""
    } catch {}
    throw new Error(detail || `Le serveur a répondu ${response.status}.`)
  }
  return response.json()
}

export async function fetchCollectCounts(signal?: AbortSignal): Promise<CollectCounts | null> {
  try {
    const response = await fetch(`${API_URL}/collect`, { signal })
    return response.ok ? await response.json() : null
  } catch {
    return null
  }
}

export async function saveExample(image: Blob, label: CollectLabel): Promise<CollectCounts> {
  const body = new FormData()
  body.append("label", label)
  body.append("file", image, "example.jpg")
  return readCounts(await fetch(`${API_URL}/collect`, { method: "POST", body }))
}

export async function undoLastExample(): Promise<CollectCounts> {
  return readCounts(await fetch(`${API_URL}/collect/undo`, { method: "POST" }))
}

/** "12 conformes · 9 défectueuses", in French with plurals. */
export function countsFr({ good, defective }: CollectCounts) {
  return `${good} conforme${good > 1 ? "s" : ""} · ${defective} défectueuse${defective > 1 ? "s" : ""}`
}
