import { useEffect, useRef, useState } from 'react'
import { GuestCheck } from './GuestCheck'
import type { FormEvent } from 'react'

const STORAGE_KEY = 'peter-workbench:whiteboard:v1'
const COLORS = ['#161616', '#bd6545', '#244c6a', '#6e7653', '#f0ede7']
const HANDWRITING = 'Caveat, "Bradley Hand", "Segoe Print", cursive'


export function Whiteboard() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [token,setToken] = useState('')
  const [sending,setSending] = useState(false)
  const [receipt,setReceipt] = useState('')
  const [attempt,setAttempt] = useState(0)
  const previous = useRef({content:'',id:''})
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
    context.fillStyle = color
    context.font = `600 38px ${HANDWRITING}`
    const lines = ['']
    for (const char of message.trim()) {
      const index = lines.length - 1
      if (char === '\n') lines.push('')
      else if (context.measureText(lines[index] + char).width > 780) lines.push(char)
      else lines[index] += char
    }
    if (lines.length > 10) {
      setSubmissionStatus('换行较多，请减少换行或直接发送文字。')
      return
    }
    remember()
    lines.forEach((line, i) => context.fillText(line, 56, 74 + 48 * i))
    setSubmissionStatus('')
    setMessage('')
    setHasDrawing(true)
    save()
  }

  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending || !token || (!message.trim() && !hasDrawing)) return
    const email = String(new FormData(event.currentTarget).get('email') || '').trim()
    setSending(true)
    setSubmissionStatus('正在保存留言…')
    try {
      const drawing = hasDrawing ? canvasRef.current?.toDataURL('image/png').split(',')[1] : null
      if (hasDrawing && !drawing) throw Error()
      const content = JSON.stringify({message,email,drawing})
      if (content !== previous.current.content) previous.current = {content,id:crypto.randomUUID()}
      const id = previous.current.id
      const res = await fetch('/api/guestbook', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({message,email,drawing,token,id}), signal:AbortSignal.timeout(25000),
      })
      const result = await res.json()
      if (res.ok && result.id === id) {
        setReceipt(id.slice(0,8))
        try { localStorage.removeItem(STORAGE_KEY) } catch { /* Storage may be blocked. */ }
      } else if (res.status === 429) setSubmissionStatus('留言过于频繁，请十分钟后再试。')
      else if (res.status === 403) setSubmissionStatus('请重新完成验证后发送，草稿还在。')
      else if (res.status === 413) setSubmissionStatus('画作太大，请简化后重试。')
      else if (res.status === 400) setSubmissionStatus('请检查邮箱和留言内容后重试。')
      else throw Error()
    } catch {
      setSubmissionStatus('暂时无法确认保存。请保留此页面，稍后重试。')
    } finally {
      setToken('')
      setAttempt(n => n+1)
      setSending(false)
    }
  }

  if (receipt) return <div className="guest-receipt" role="status">
    <h3>谢谢，留言已保存。</h3>
    <p>Peter 可以在私人收件箱查看你的留言，并通过邮箱回复你。</p>
    <small>留言编号 · {receipt}</small>
  </div>

  return (
    <form className="whiteboard-tool" method="post" onSubmit={send}>
      <div className="board-mail board-note" inert={sending}>
        <label>
          文字留言
          <textarea name="message" value={message} maxLength={1800} rows={4} onChange={(event) => setMessage(event.target.value)} placeholder="写几句话，画一幅画，或者一起发送…" />
        </label>
        <button type="button" onClick={stampMessage} disabled={!message.trim() || message.length > 120}>将文字移到画布</button>
      </div>
      <div className="board-sketch" inert={sending}>
        <div className="board-caption">手绘留言</div>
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
            <button type="button" onClick={undo} disabled={!canUndo}>撤销</button>
            <button type="button" onClick={clear}>清空</button>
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
        <label>
          回信邮箱
          <input name="email" type="email" autoComplete="email" maxLength={254} required readOnly={sending} placeholder="you@example.com" />
        </label>
        <small>内容仅供 Peter 查看。留言、画作和邮箱将存入 Cloudflare，并经 FormSubmit 发送邮件通知。</small>
        <GuestCheck key={attempt} onToken={setToken} />
        <button type="submit" disabled={sending || !token || (!message.trim() && !hasDrawing)}>{sending ? '保存中…' : '发送给 Peter'}</button>
        {!token && !sending && <small>请完成上方安全验证，再点击发送。</small>}
        <small role="status">{submissionStatus}</small>
      </div>
    </form>
  )
}
