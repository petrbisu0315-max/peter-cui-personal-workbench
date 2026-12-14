const host = 'peter-cui-workbench.pages.dev'
const response = (body, status = 200) => Response.json(body, { status, headers: {'Cache-Control': 'no-store'} })
const fail = (status, error) => response({error}, status)

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

// No visitor data or provider response bodies in logs.
async function notify(db, id, email, message, drawing) {
  let state = 'unconfirmed'
  try {
    const data = new FormData()
    data.set('email', email)
    data.set('message', message || 'A drawing is saved in your guestbook.')
    data.set('receipt', id)
    data.set('_subject', 'Peter Cui 工作台留言 · ' + id.slice(0,8))
    data.set('_captcha', 'false')
    if (drawing) data.set('attachment', new Blob([Uint8Array.from(atob(drawing), c => c.charCodeAt(0))], {type:'image/png'}), 'drawing.png')
    data.set('inbox', 'https://' + host + '/inbox.html')
    // Use the multipart endpoint for both notes and file attachments.
    const result = await fetch('https://formsubmit.co/184067090@qq.com', {
      method: 'POST', body: data, redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: {Accept: 'text/html', Origin: 'https://' + host, Referer: 'https://' + host + '/'}
    })
    if (!result.ok) state = 'provider_http_' + result.status
    else {
      const text = await result.text()
      if (result.headers.get('content-type')?.includes('json')) {
        if (String(JSON.parse(text).success) === 'true') state = 'accepted'
        else state = 'provider_rejected'
      } else if (/the form was submitted successfully/i.test(text)) state = 'accepted'
      else state = 'provider_unexpected'
    }
  } catch (error) {
    state = error?.name === 'TimeoutError' ? 'provider_timeout' : 'provider_connection'
  }
  await db.prepare('UPDATE notes SET notification=? WHERE id=?').bind(state, id).run()
  return state
}

function validDrawing(data) {
  if (typeof data !== 'string' || data.length > 1400000 || !/^[a-zA-Z0-9+/]+=*$/.test(data)) return false
  try {
    const raw = atob(data)
    return raw.startsWith('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x03\x84\0\0\x02\x1c') &&
      raw.endsWith('IEND\xaeB\x60\x82')
  } catch { return false }
}

export async function onRequest({request, env, waitUntil}) {
  const db = env.GUESTBOOK
  const url = new URL(request.url)
  const authorized = async () => {
    const auth = request.headers.get('Authorization') || ''
    return Boolean(env.INBOX_HASH && /^Bearer [\w-]{43}$/.test(auth) && await digest(auth.slice(7)) === env.INBOX_HASH)
  }
  if (url.hostname !== host || !db) return fail(503,'unavailable')
  if (request.method === 'GET') {
    if (url.searchParams.has('inbox')) {
      if (!await authorized()) return fail(401, 'unauthorized')
      const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER
      const { results } = await db.prepare('SELECT rowid AS seq,id,created,email,message,drawing,notification FROM notes WHERE rowid < ? ORDER BY rowid DESC LIMIT 5').bind(before).all()
      return response({notes:results})
    }
    if (!env.TURNSTILE_SITEKEY || !env.TURNSTILE_SECRET) return fail(503,'unavailable')
    return response({sitekey:env.TURNSTILE_SITEKEY})
  }
  if (request.method !== 'POST') return fail(405,'method')
  if (request.headers.get('Origin') !== url.origin || request.headers.get('Content-Type') !== 'application/json') return fail(403,'origin')
  const size = Number(request.headers.get('Content-Length'))
  if (!size || size > 1450000) return fail(413,'size')
  const body = await request.json().catch(() => null)
  if (url.searchParams.has('resend')) {
    if (!await authorized()) return fail(401,'unauthorized')
    if (typeof body?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.id)) return fail(400,'input')
    const note = await db.prepare(`UPDATE notes SET notification='retrying'
      WHERE id=? AND notification NOT IN ('accepted','retrying') RETURNING id,email,message,drawing`).bind(body.id).first()
    if (!note) return fail(409,'already_sending_or_accepted')
    return response({ notification: await notify(db,note.id,note.email,note.message,note.drawing) })
  }
  if (!body || typeof body.email !== 'string' || typeof body.message !== 'string') return fail(400,'input')
  const {id, token, drawing} = body
  const email = body.email.trim()
  const message = body.message.trim()
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) ||
      !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email) || email.length > 254 ||
      message.length > 1800 || (!message && !drawing) ||
      (drawing !== null && !validDrawing(drawing))) return fail(400,'input')
  if (!token || typeof token !== 'string' || token.length > 2048 || !env.TURNSTILE_SECRET) return fail(403,'verify')
  const ip = request.headers.get('CF-Connecting-IP') || ''
  try {
    const check = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({secret:env.TURNSTILE_SECRET, response:token, remoteip:ip}),
      signal: AbortSignal.timeout(9000)
    })
    const proof = await check.json()
    if (!check.ok || proof.success !== true || proof.hostname !== host || proof.action !== 'guestbook') return fail(403,'verify')
    const source = await digest(env.TURNSTILE_SECRET + ip + new Date().toISOString().slice(0,10))
    const saved = await db.prepare(`INSERT INTO notes(id,email,message,drawing,source)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM notes WHERE source=? AND created > unixepoch()-600)<8
      ON CONFLICT(id) DO NOTHING`).bind(id,email,message,drawing,source,source).run()
    if (!saved.meta.changes) {
      const duplicate = await db.prepare('SELECT id FROM notes WHERE id=? AND email=? AND message=? AND drawing IS ?').bind(id,email,message,drawing).first()
      return duplicate ? response({id}) : fail(429,'limit')
    }
    waitUntil(notify(db,id,email,message,drawing).catch(() => {}))
    return response({id},201)
  } catch { return fail(503,'unavailable') }
}
