// Owners' Claude assistant panel (2026-12-17): a "✨ Ask Claude" button on every page for owners.
// Chats are saved on the server; "What it remembers" lists the shared remembered notes.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let chatId = null, busy = false, chats = [];

  const req = async (method, url, body) => {
    const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    return data;
  };

  // Light markdown: **bold**, *italic*, `code`, headings, - / 1. lists, paragraphs.
  function md(t) {
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
    const out = []; let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    for (const line of String(t).split('\n')) {
      let m;
      if ((m = /^\s*[-*•]\s+(.*)/.exec(line))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = /^\s*\d+[.)]\s+(.*)/.exec(line))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = /^#{1,4}\s+(.*)/.exec(line))) { close(); out.push(`<p><b>${inline(m[1])}</b></p>`); }
      else if (!line.trim()) { close(); out.push(''); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    }
    close();
    return out.join('\n');
  }

  function build() {
    if ($('aiBtn')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <button id="aiBtn" class="ai-btn admin-only" type="button" title="Ask Claude">✨ Ask Claude</button>
      <aside id="aiPanel" class="ai-panel hidden" aria-label="Ask Claude">
        <div class="ai-head">
          <b>✨ Ask Claude</b>
          <select id="aiChats" title="Your saved chats"></select>
          <button class="btn sm" id="aiNew" type="button" title="Start a new chat">New</button>
          <button class="btn sm" id="aiClose" type="button" title="Close">✕</button>
        </div>
        <div class="ai-sub"><a href="#" id="aiMem">What it remembers</a><span class="spacer"></span><a href="#" id="aiDel">Delete this chat</a></div>
        <div class="ai-msgs" id="aiMsgs"></div>
        <form class="ai-form" id="aiForm">
          <textarea id="aiText" rows="3" maxlength="20000" placeholder="Ask about staff, documents, time off… or ask me to write something"></textarea>
          <button class="btn primary" id="aiSend" type="submit">Send</button>
        </form>
      </aside>`);
    $('aiBtn').onclick = open;
    $('aiClose').onclick = () => $('aiPanel').classList.add('hidden');
    $('aiNew').onclick = () => { chatId = null; $('aiChats').value = ''; showMessages([]); $('aiText').focus(); };
    $('aiChats').onchange = () => (($('aiChats').value ? loadChat(Number($('aiChats').value)) : $('aiNew').onclick()));
    $('aiForm').onsubmit = (e) => { e.preventDefault(); ask(); };
    $('aiText').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); } });
    $('aiMem').onclick = (e) => { e.preventDefault(); memory(); };
    $('aiDel').onclick = async (e) => {
      e.preventDefault();
      if (!chatId || !confirm('Delete this chat? Things it saved to “What it remembers” stay.')) return;
      try { await req('DELETE', `/api/admin/assistant/chats/${chatId}`); chatId = null; await refresh(); showMessages([]); } catch (err) { alert(err.message); }
    };
    $('aiMsgs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-copy]'); if (!b) return;
      const text = b.closest('.ai-msg').querySelector('.ai-body').innerText;
      navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => {});
    });
  }

  async function refresh() {
    const r = await req('GET', '/api/admin/assistant');
    chats = r.chats;
    $('aiChats').innerHTML = `<option value="">New chat</option>${chats.map((c) => `<option value="${c.id}">${esc(c.title || 'Chat')} · ${new Date(c.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</option>`).join('')}`;
    $('aiChats').value = chatId || '';
    return r;
  }
  const msgHtml = (m) => `<div class="ai-msg ${m.role}">${m.role === 'assistant'
    ? `<div class="ai-body">${md(m.text)}</div><div class="ai-meta">${m.looked_at ? `Looked at ${esc(m.looked_at)} · ` : ''}<button type="button" class="linkbtn" data-copy>Copy</button></div>`
    : `<div class="ai-body">${esc(m.text).replace(/\n/g, '<br>')}</div>`}</div>`;
  function showMessages(list) {
    $('aiMsgs').innerHTML = list.length ? list.map(msgHtml).join('') : `<div class="ai-empty">
      <p>Hi! I can look up anything in the HR portal and read every uploaded document. Try:</p>
      <ul><li>Who still hasn’t signed the handbook?</li><li>Write a friendly notice about the new holiday schedule.</li><li>Draft a written warning for being late, using our attendance policy.</li><li>Summarize Megan’s record.</li></ul>
      <p class="ai-note">Your chats are saved. Things worth keeping go into “What it remembers”, shared by Darrell and Tammie. It never sees MW-4 or I-9 details.</p></div>`;
    $('aiMsgs').scrollTop = $('aiMsgs').scrollHeight;
  }
  async function loadChat(id) {
    try { const r = await req('GET', `/api/admin/assistant/chats/${id}`); chatId = id; showMessages(r.messages); } catch (err) { alert(err.message); }
  }
  async function open() {
    $('aiPanel').classList.remove('hidden');
    try {
      const r = await refresh();
      if (!r.ready) { $('aiMsgs').innerHTML = '<div class="ai-empty"><p>The assistant isn’t set up yet.</p></div>'; return; }
      if (chatId) await loadChat(chatId); else showMessages([]);
    } catch (err) { $('aiMsgs').innerHTML = `<div class="ai-empty"><p>${esc(err.message)}</p></div>`; }
    $('aiText').focus();
  }
  async function ask() {
    const text = $('aiText').value.trim();
    if (!text || busy) return;
    busy = true; $('aiSend').disabled = true;
    if ($('aiMsgs').querySelector('.ai-empty')) $('aiMsgs').innerHTML = '';
    $('aiMsgs').insertAdjacentHTML('beforeend', msgHtml({ role: 'user', text }) + '<div class="ai-msg assistant ai-wait" id="aiWait"><div class="ai-body">Thinking… (reading documents can take a minute)</div></div>');
    $('aiMsgs').scrollTop = $('aiMsgs').scrollHeight;
    $('aiText').value = '';
    try {
      const r = await req('POST', '/api/admin/assistant/ask', { chat_id: chatId, text });
      const isNew = !chatId; chatId = r.chat_id;
      $('aiWait').outerHTML = msgHtml({ role: 'assistant', text: r.reply, looked_at: r.looked_at });
      if (isNew) await refresh();
    } catch (err) {
      $('aiWait').outerHTML = `<div class="ai-msg assistant"><div class="ai-body ai-err">${esc(err.message)}</div></div>`;
      if (!chatId) await refresh().catch(() => {});
    } finally { busy = false; $('aiSend').disabled = false; $('aiMsgs').scrollTop = $('aiMsgs').scrollHeight; }
  }
  async function memory() {
    let r;
    try { r = await req('GET', '/api/admin/assistant'); } catch (err) { alert(err.message); return; }
    const d = $('dlg'), f = $('dlgForm');
    if (d.open) d.close();
    f.innerHTML = `<h2>What Claude remembers</h2>
      <p class="help">Shared by Darrell and Tammie and used in every chat. Claude adds these when you tell it something worth keeping; delete any that are wrong.</p>
      ${r.memory.length ? `<ul class="list">${r.memory.map((m) => `<li><div class="row"><div style="flex:1;min-width:0">${esc(m.text)}<div class="meta">${esc(m.by)} · ${new Date(m.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div></div><button type="button" class="btn sm danger" data-forget="${m.id}">Delete</button></div></li>`).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}
      <div class="row end"><button class="btn" value="cancel">Close</button></div>`;
    f.onsubmit = null;
    f.querySelectorAll('[data-forget]').forEach((b) => { b.onclick = async () => {
      try { await req('DELETE', `/api/admin/assistant/memory/${b.dataset.forget}`); b.closest('li').remove(); } catch (err) { alert(err.message); }
    }; });
    d.showModal();
  }

  window.hrAssistant = {
    start(me) { if (me && me.is_admin) build(); },
    // Signed out: take the panel away so the next person to sign in on this screen never sees it.
    stop() { chatId = null; busy = false; for (const id of ['aiBtn', 'aiPanel']) { const el = $(id); if (el) el.remove(); } },
  };
})();
