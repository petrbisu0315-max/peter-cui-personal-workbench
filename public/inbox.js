(() => {
  let key = ''
  const form = document.querySelector('form')
  const status = document.querySelector('#status')
  const list = document.querySelector('main')
  const more = document.querySelector('main + button')
  let before = ''
  async function load() {
    more.hidden = true
    try {
      if (!key) throw Error()
      const res = await fetch('/api/guestbook?inbox&before=' + before, {headers:{Authorization:'Bearer '+key},cache:'no-store'})
      if (!res.ok) throw Error()
      const {notes} = await res.json()
      form.hidden = true
      form.reset()
      for (const note of notes) {
        const row = document.createElement('article')
        const meta = document.createElement('small')
        const time = new Date(note.created*1000).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})
        const label = {pending:'通知待确认',accepted:'邮件服务已接受',failed:'投递待确认',unconfirmed:'投递待确认'}
        meta.textContent = [time, note.id.slice(0,8), label[note.notification] || '投递待确认'].join(' · ')
        const text = document.createElement('p')
        text.textContent = note.message
        row.append(meta,text)
        if (note.drawing) {
          const image = new Image()
          image.src = 'data:image/png;base64,'+note.drawing
          image.alt = '访客的画作'
          row.append(image)
        }
        const reply = document.createElement('a')
        reply.href = 'mailto:'+encodeURIComponent(note.email).replace('%40','@')+'?subject='+encodeURIComponent('回复你的工作台留言')
        reply.textContent = '回复 '+note.email+' ↗'
        row.append(reply)
        if (note.notification !== 'accepted') {
          const retry = document.createElement('button')
          retry.type = 'button'
          retry.textContent = '重发邮件通知'
          retry.style.marginInlineStart = '12px'
          retry.disabled = note.notification === 'retrying'
          retry.onclick = async () => {
            retry.disabled = true
            retry.textContent = '正在重发…'
            try {
              const result = await fetch('/api/guestbook?resend', {
                method:'POST', headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
                body: JSON.stringify({id:note.id}),
              })
              if (!result.ok) throw Error()
              const {notification} = await result.json()
              if (notification === 'accepted') {
                meta.textContent = [time,note.id.slice(0,8),label.accepted].join(' · ')
                retry.remove()
                return
              }
              retry.textContent = '邮件服务未确认 · 重试'
            } catch {
              retry.textContent = '无法确认，请刷新'
            }
            retry.disabled = false
          }
          row.append(retry)
        }
        list.append(row)
        before = note.seq
      }
      status.textContent = list.children.length ? '已显示 '+list.children.length+' 条留言 · 北京时间' : '还没有留言'
      more.hidden = notes.length < 5
    } catch {
      status.textContent = '无法读取留言，请检查访问码和网络。'
      more.hidden = !form.hidden
    } finally { form.querySelector('button').disabled = false }
  }
  more.onclick = load
  form.onsubmit = event => {
    event.preventDefault()
    form.querySelector('button').disabled = true
    key = form.querySelector('input').value.trim()
    load()
  }
})()
