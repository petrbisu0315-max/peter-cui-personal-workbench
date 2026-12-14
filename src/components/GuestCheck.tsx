import { useEffect, useRef, useState } from 'react'

type Widget = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  remove: (id: string) => void
}
declare global { interface Window { turnstile?: Widget } }

async function loadWidget() {
  const config = await fetch('/api/guestbook', {signal: AbortSignal.timeout(10000)})
  if (!config.ok) throw Error()
  const {sitekey} = await config.json()
  if (!sitekey) throw Error()
  if (!window.turnstile) await new Promise<void>((resolve,reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => { script.remove(); reject() }
    document.head.append(script)
  })
  return sitekey
}

export function GuestCheck({onToken}: {onToken: (token: string) => void}) {
  const slot = useRef<HTMLDivElement>(null)
  const [failed,setFailed] = useState(false)
  const [attempt,setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let id: string | undefined
    const fail = () => {
      if (!active) return
      onToken('')
      setFailed(true)
    }
    const timer = window.setTimeout(fail, 20000)
    loadWidget().then(sitekey => {
      if (!active || !slot.current) return
      if (!window.turnstile) throw Error('Turnstile script did not load')
      // The initial timeout covers loading the widget. Visitors may take longer to solve it.
      window.clearTimeout(timer)
      id = window.turnstile?.render(slot.current, {
        sitekey, action:'guestbook', theme:'dark', size:'flexible', language:'auto',
        callback: (token:string) => {
          if (!active) return
          window.clearTimeout(timer)
          setFailed(false)
          onToken(token)
        },
        'expired-callback': fail, 'error-callback': fail, 'timeout-callback': fail,
      })
    }).catch(fail)
    return () => {
      active = false
      window.clearTimeout(timer)
      if (id) window.turnstile?.remove(id)
    }
  }, [attempt,onToken])
  return <>
    <div ref={slot} className="guest-check" />
    {failed && <small role="alert">安全验证暂未通过，草稿还在。 <button type="button" onClick={() => { setFailed(false); setAttempt(n => n+1) }}>重新验证</button> 或 <a href="mailto:184067090@qq.com">直接发邮件</a></small>}
  </>
}
