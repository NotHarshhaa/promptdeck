import { useEffect } from "react"

let unsaved = false

export function hasUnsavedChanges() {
  return unsaved
}

/** Call from an editor. The workspace asks before leaving it, and so does the browser. */
export function useUnsavedChanges(isUnsaved: boolean) {
  useEffect(() => {
    if (!isUnsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    unsaved = true
    window.addEventListener("beforeunload", warn)
    return () => {
      unsaved = false
      window.removeEventListener("beforeunload", warn)
    }
  }, [isUnsaved])
}
