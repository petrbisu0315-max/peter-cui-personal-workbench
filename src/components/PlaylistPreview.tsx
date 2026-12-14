import { useEffect, useRef } from 'react'
import { LIKED_SONGS_EMBED, LIKED_SONGS_URL } from '../experience/playlistLink'

export function PlaylistPreview({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const panel = dialog.current
    panel?.showModal()
    return () => panel?.close()
  }, [])

  return (
    <dialog
      ref={dialog}
      className="playlist-preview"
      aria-labelledby="playlist-preview-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}
    >
      <header>
        <h2 id="playlist-preview-title">My liked songs</h2>
        <button type="button" aria-label="Close playlist preview" onClick={onClose}>×</button>
      </header>
      <iframe title="NetEase Cloud Music playlist player" src={LIKED_SONGS_EMBED} allow="autoplay" />
      <a href={LIKED_SONGS_URL} target="_blank" rel="noopener noreferrer">Open in NetEase Cloud Music ↗</a>
    </dialog>
  )
}
