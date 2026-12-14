import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

const STORAGE_KEY = 'peter-workbench:whiteboard:v1'
const COLORS = ['#161616', '#bd6545', '#244c6a', '#6e7653', '#f0ede7']
const HANDWRITING = 'Caveat, "Bradley Hand", "Segoe Print", cursive'
const BOARD_MAIL_URL = 'https://formsubmit.co/184067090@qq.com'

export function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const attachmentRef = useRef<HTMLInputElement>(null)
  const drawing = useRef(false)
  const history = useRef<{ image: string; hasDrawing: boolean }[]>([])
  const [color, setColor] = useState(COLORS[0])
  const [message, setMessage] = useState('')
  const [canUndo, setCanUndo] = useState(false)
  const [hasDrawing, setHasDrawing] = useState(false)
  const [submissionStatus, setSubmissionStatus] = useState('')

  const getContext = () => canvasRef.current?.getContext('2d') ?? null

  useEffect(() => {
    void document.fonts?.load(`600 38px ${HANDWRITING}`)
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context) return
    context.fillStyle = '#f5f2eb'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.lineCap = 'round'
    context.lineJoin = 'round'
    let saved: string | null = null
    try { saved = localStorage.getItem(STORAGE_KEY) } catch { /* Drawing still works without storage. */ }
    if (saved) {
      const image = new Image()
      image.onload = () => {
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        setHasDrawing(true)
      }
      image.src = saved
    }
  }, [])

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) * (event.currentTarget.width / rect.width),
      y: (event.clientY - rect.top) * (event.currentTarget.height / rect.height),
    }
  }

  const save = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const data = canvas.toDataURL('image/png')
    try { localStorage.setItem(STORAGE_KEY, data) } catch { /* Keep the current drawing in memory. */ }
  }

  const remember = () => {
    const current = canvasRef.current?.toDataURL('image/png')
    if (!current) return
    history.current.push({ image: current, hasDrawing })
    if (history.current.length > 16) history.current.shift()
    setCanUndo(true)
  }

  const restore = (data?: string | null) => {
    const canvas = canvasRef.current
    const context = getContext()
    if (!canvas || !context) return
    context.fillStyle = '#f5f2eb'
    context.fillRect(0, 0, canvas.width, canvas.height)
    if (!data) return
    const image = new Image()
    image.onload = () => context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.src = data
  }

  const clear = () => {
    remember()
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* Storage may be blocked. */ }
    restore(null)
    setHasDrawing(false)
  }

  const undo = () => {
    const previous = history.current.pop()
    if (previous) {
      restore(previous.hasDrawing ? previous.image : null)
      setHasDrawing(previous.hasDrawing)
      try {
        if (previous.hasDrawing) localStorage.setItem(STORAGE_KEY, previous.image)
        else localStorage.removeItem(STORAGE_KEY)
      } catch { /* Still restore the canvas. */ }
    }
    setCanUndo(history.current.length > 0)
  }

  const stampMessage = () => {
    const context = getContext()
    if (!context || !message.trim()) return
    remember()
    context.fillStyle = color
    context.font = `600 38px ${HANDWRITING}`
    const words = message.trim().split(/\s+/)
    let line = ''
    let y = 74
    words.forEach((word) => {
      const test = `${line}${word} `
      if (context.measureText(test).width > 720 && line) {
        context.fillText(line, 56, y)
        line = `${word} `
        y += 48
      } else line = test
    })
    context.fillText(line, 56, y)
    setMessage('')
    setHasDrawing(true)
    save()
  }

  const send = (event: FormEvent<HTMLFormElement>) => {
    const attachment = attachmentRef.current
    if (!attachment || (!message.trim() && !hasDrawing)) {
      event.preventDefault()
      setSubmissionStatus('Write a message or add a drawing first.')
      return
    }
    attachment.value = ''
    if (hasDrawing) {
      try {
        const encoded = canvasRef.current?.toDataURL('image/png').split(',')[1]
        if (!encoded) throw new Error('Empty drawing')
        const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0))
        const files = new DataTransfer()
        files.items.add(new File([bytes], 'workbench-drawing.png', { type: 'image/png' }))
        attachment.files = files.files
      } catch {
        event.preventDefault()
        setSubmissionStatus('The drawing could not be attached. Your work is still on the board.')
        return
      }
    }
    setSubmissionStatus('Finish sending in the FormSubmit tab. Your draft is still here.')
  }

  return (
    <form className="whiteboard-tool" action={BOARD_MAIL_URL} method="post" encType="multipart/form-data" target="_blank" rel="noopener" onSubmit={send}>
      <div className="board-mail board-note">
        <label>
          Message
          <textarea name="message" value={message} maxLength={1800} rows={4} onChange={(event) => setMessage(event.target.value)} placeholder="Write a note, draw a picture, or send both…" />
        </label>
        <button type="button" onClick={stampMessage} disabled={!message.trim() || message.length > 120}>Move text to drawing</button>
      </div>
      <div className="board-sketch">
        <div className="board-caption">Drawing</div>
        <div className="whiteboard-controls">
          <div className="color-list" aria-label="Pen colour">
            {COLORS.map((item) => (
              <button
                key={item}
                type="button"
                aria-label={`Use colour ${item}`}
                className={color === item ? 'is-active' : ''}
                style={{ background: item }}
                onClick={() => setColor(item)}
              />
            ))}
          </div>
          <div className="board-actions">
            <button type="button" onClick={undo} disabled={!canUndo}>Undo</button>
            <button type="button" onClick={clear}>Clear</button>
          </div>
        </div>
        <canvas
          ref={canvasRef}
          width={900}
          height={540}
          aria-label="Drawing canvas"
          onPointerDown={(event) => {
            const context = getContext()
            if (!context || event.button !== 0 || !event.isPrimary) return
            remember()
            drawing.current = true
            event.currentTarget.setPointerCapture(event.pointerId)
            const p = point(event)
            context.beginPath()
            context.moveTo(p.x, p.y)
            context.lineTo(p.x + .01, p.y)
            context.strokeStyle = color
            context.lineWidth = 5
            context.stroke()
            setHasDrawing(true)
          }}
          onPointerMove={(event) => {
            if (!drawing.current) return
            const context = getContext()
            if (!context) return
            const p = point(event)
            context.strokeStyle = color
            context.lineWidth = 5
            context.lineTo(p.x, p.y)
            context.stroke()
          }}
          onPointerUp={() => { drawing.current = false; save() }}
          onPointerCancel={() => { drawing.current = false }}
        />
      </div>
      <div className="board-mail board-send">
        <input type="hidden" name="_subject" value="New message from the Peter Cui workbench" />
        <input ref={attachmentRef} type="file" name="attachment" accept="image/png" hidden />
        <label>
          Your email for a reply
          <input name="email" type="email" autoComplete="email" maxLength={254} required placeholder="you@example.com" />
        </label>
        <button type="submit" disabled={!message.trim() && !hasDrawing}>Send to Peter ↗</button>
        <small>FormSubmit delivers your message, reply address, and any drawing by email.</small>
        <small role="status">{submissionStatus}</small>
      </div>
    </form>
  )
}
