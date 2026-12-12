/**
 * The photo chosen on /verifier, handed to /resultat across a client-side navigation.
 * It lives in memory only: a reload of /resultat finds no photo and sends the user back to /verifier.
 */

export interface PendingPhoto {
  /** Grows with each photo, so a result always belongs to the photo it was computed for. */
  id: number
  file: File
  /** Object URL of the photo, released when the next photo replaces it. */
  url: string
}

let current: PendingPhoto | null = null
let lastId = 0
const listeners = new Set<() => void>()

export function setPendingPhoto(file: File) {
  if (current) URL.revokeObjectURL(current.url)
  current = { id: ++lastId, file, url: URL.createObjectURL(file) }
  listeners.forEach((listener) => listener())
}

/** For useSyncExternalStore: the current photo, the same object until the next one is set. */
export const getPendingPhoto = () => current

/** Server snapshot: there is never a photo on the server. */
export const getNoPhoto = (): PendingPhoto | null => null

export function subscribePendingPhoto(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
