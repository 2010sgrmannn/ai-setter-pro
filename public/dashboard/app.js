/* AI Setter Pro — Command Center */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = $("#view");

const state = {
  clients: [],
  clientId: localStorage.getItem("dash_client") || null,
  page: "overview",
  convos: [],
  source: "files",
  selected: null,
  filter: "all",
  away: null,
  lastDebrief: null,
  timers: [],
  ruMode: localStorage.getItem("dash_ru") === "1",
};
let threadToken = 0;

/* ── Russian sub-lines: translate texts and patch them under the given nodes ── */
async function applyRuLines(scope, texts, selector, token) {
  if (!state.ruMode || !texts.length || !scope) return;
  try {
    const { translations } = await post(`/translate/${state.clientId}`, { texts, direction: "en2ru" });
    if (token !== undefined && token !== threadToken) return; // thread re-rendered meanwhile
    $$(selector, scope).forEach((node, i) => {
      if (translations[i] && !node.querySelector(".ru-line")) {
        node.insertAdjacentHTML("beforeend", `<div class="ru-line">${esc(translations[i])}</div>`);
      }
    });
  } catch { /* sub-lines are best-effort */ }
}

/* ── fetch layer ── */
async function api(path, opts = {}) {
  const headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  const key = localStorage.getItem("dash_key");
  if (key) headers["x-dashboard-key"] = key;
  const res = await fetch(path, { ...opts, headers });
  if (res.status === 401) {
    const k = prompt("Dashboard key required:");
    if (k) { localStorage.setItem("dash_key", k); return api(path, opts); }
    throw new Error("unauthorized");
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "")}`);
  const ct = res.headers.get("content-type") || "";
  return ct.includes("json") ? res.json() : res.text();
}
const get = (p) => api(p);
const post = (p, body) => api(p, { method: "POST", body: body ? JSON.stringify(body) : undefined });

/* ── helpers ── */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (name) => (name || "?").trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
function ago(ts) {
  if (!ts) return "";
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
function toast(msg, ok = true) {
  const el = document.createElement("div");
  el.className = `toast ${ok ? "ok" : "err"}`;
  el.innerHTML = `<svg><use href="#${ok ? "i-check" : "i-alert"}"/></svg>${esc(msg)}`;
  $("#toast-wrap").appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
const STAGES = ["opener", "nurture", "cta", "objection_handling", "follow_up", "booked"];
const STAGE_LABEL = { opener: "Opener", nurture: "Nurture", cta: "CTA", objection_handling: "Objection", follow_up: "Follow-up", booked: "Booked" };
const TAG_COLOR = { hot: "red", nurture: "green", time_waster: "amber" };

function norm(row) {
  return {
    id: row.subscriber_id || row.subscriberId,
    name: row.ig_name || row.ig_username || null,
    stage: row.stage || null,
    tags: row.tags || [],
    needsHuman: row.needs_human ?? row.needsHuman ?? false,
    aiPaused: row.ai_paused,
    suggestedReply: row.suggested_reply ?? row.suggestedReply ?? null,
    escalationReason: row.escalation_reason ?? row.escalationReason ?? null,
    outcome: row.outcome || null,
    leadScore: row.lead_score ?? null,
    msgCount: row.message_count ?? null,
    lastAt: row.last_message_at || row.updatedAt || null,
    assignment: row.ai_assignment || row.assignment || null,
    bookedAt: row.booked_at || row.bookedAt || null,
    lastMessage: row.last_message || null,
    summary: row.ai_summary ?? row.summary ?? null,
    insights: row.insights || null,
    contact: row.contact || null,
    context: row.context || null,
    dealValue: Number(row.deal_value ?? row.dealValue ?? 0) || 0,
    cashCollected: Number(row.cash_collected ?? row.cashCollected ?? 0) || 0,
    notes: row.notes || [],
  };
}
const isBooked = (c) => c.stage === "booked" || c.outcome === "booked" || !!c.bookedAt;
function displayName(c) { return c.name || `lead ${String(c.id).slice(-5)}`; }
function statusOf(c) {
  if (c.needsHuman) return { cls: "human", label: "needs human", chip: "red" };
  if (c.aiPaused === true) return { cls: "paused", label: "you have it", chip: "amber" };
  return { cls: "ai", label: "AI live", chip: "green" };
}
const GRADS = [
  ["#f5c6d0", "#d0b0f0", "#7a4060"], ["#c6def5", "#b0d6f0", "#2a5674"],
  ["#f5e6c6", "#f0d4b0", "#74542a"], ["#d2f5c6", "#b6f0b0", "#3a742a"],
  ["#e0c6f5", "#cdb0f0", "#5a2a74"], ["#c6f5ee", "#b0f0e2", "#2a7468"],
];
function gradFor(id) {
  let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [a, b, ink] = GRADS[h % GRADS.length];
  return `background:linear-gradient(135deg,${a},${b});color:${ink}`;
}
const VOICE_RE = /\[voice note\]\s*/;
const IMG_RE = /\[image\]\s*(https?:\/\/\S+)/g;
const MEDIA_RE = /\[(shared post|story mention|replied to story|video)\]\s*(https?:\/\/\S+)?/g;
const MEDIA_LABEL = { "shared post": "shared a post", "story mention": "mentioned you in a story", "replied to story": "replied to your story", "video": "video" };
function mediaCard(kind, url) {
  const label = MEDIA_LABEL[kind] || kind;
  if (!url) return `<div class="media-label">${esc(label)}</div>`;
  if (kind === "video") return `<div class="media-label">${esc(label)}</div><video class="msg-img" src="${esc(url)}" controls preload="metadata"></video>`;
  return `<div class="media-label">${esc(label)}</div><a href="${esc(url)}" target="_blank"><img class="msg-img" src="${esc(url)}" loading="lazy" onerror="this.parentElement.innerHTML='<span class=media-label>view &#8599;</span>'"/></a>`;
}
const WAVE_H = [8, 14, 10, 17, 7, 12, 16, 9, 13, 6, 11, 15];
function voiceBubble(text, fromLead) {
  const secs = Math.max(4, Math.round(text.split(/\s+/).length / 2.4));
  return `<div class="bubble voice-bubble-wrap">
    <div class="voice-bubble" style="padding:0 0 6px">
      <span class="play"><svg><use href="#i-play"/></svg></span>
      <span class="wave">${WAVE_H.map((h) => `<span style="height:${h}px"></span>`).join("")}</span>
      <span class="dur">0:${String(secs).padStart(2, "0")}</span>
      <span class="amb-tag">${fromLead ? "voice note" : "cloned voice"}</span>
    </div>
    ${text && text !== "(couldn't transcribe)" ? `<div class="vn-transcript">${esc(text)}</div>` : `<div class="vn-transcript" style="color:var(--faint)">couldn't transcribe</div>`}
  </div>`;
}
function renderBubbleContent(m) {
  const fromLead = m.role === "user";
  let text = m.content;
  const imgs = [...text.matchAll(IMG_RE)].map((x) => x[1]);
  text = text.replace(IMG_RE, "").trim();
  const media = [...text.matchAll(MEDIA_RE)].map((x) => ({ kind: x[1], url: x[2] }));
  text = text.replace(MEDIA_RE, "").trim();
  const isVoice = VOICE_RE.test(text);
  if (isVoice && !media.length && !imgs.length) return voiceBubble(text.replace(VOICE_RE, "").trim(), fromLead);
  return `<div class="bubble">${m.manual ? `<span class="manual-tag">you replied manually</span>` : ""}${media.map((x) => mediaCard(x.kind, x.url)).join("")}${imgs.map((u) => `<a href="${esc(u)}" target="_blank"><img class="msg-img" src="${esc(u)}" loading="lazy" onerror="this.replaceWith('📷 photo (link expired)')"/></a>`).join("")}${text ? esc(text.replace(VOICE_RE, "")) : ""}</div>`;
}
function clearTimers() { state.timers.forEach(clearInterval); state.timers = []; }
function every(ms, fn) { fn(); state.timers.push(setInterval(fn, ms)); }

/* ── boot ── */
async function boot() {
  try {
    const { clients } = await get("/clients");
    state.clients = clients;
    if (!state.clientId || !clients.find((c) => c.id === state.clientId)) {
      state.clientId = (clients.find((c) => c.hasInstagram) || clients[0] || {}).id || null;
    }
    $("#conn-dot").className = "dot ok";
    $("#conn-text").textContent = "live";
  } catch {
    $("#conn-dot").className = "dot bad";
    $("#conn-text").textContent = "offline";
  }
  const sel = $("#client-select");
  const setAvatar = () => {
    const c = state.clients.find((x) => x.id === state.clientId);
    $("#me-avatar").textContent = ((c?.brand || c?.name || "S")[0] || "S").toUpperCase();
  };
  sel.innerHTML = state.clients.map((c) => `<option value="${esc(c.id)}" ${c.id === state.clientId ? "selected" : ""}>${esc(c.brand || c.name || c.id)}</option>`).join("");
  setAvatar();
  sel.onchange = () => { state.clientId = sel.value; localStorage.setItem("dash_client", sel.value); state.selected = null; setAvatar(); refreshAway(); route(); };
  $("#away-toggle").onclick = toggleAway;
  setInterval(async () => {
    try { await get("/health"); $("#conn-dot").className = "dot ok"; $("#conn-text").textContent = "live"; }
    catch { $("#conn-dot").className = "dot bad"; $("#conn-text").textContent = "offline"; }
  }, 20000);
  setInterval(refreshBadges, 15000);
  refreshBadges();
  refreshAway();
  window.addEventListener("hashchange", route);
  route();
}

async function refreshBadges() {
  if (!state.clientId) return;
  try {
    const { escalations } = await get(`/escalations/${state.clientId}`);
    $("#badge-esc").textContent = escalations.length || "";
  } catch { /* ignore */ }
}

async function refreshAway() {
  if (!state.clientId) return;
  try {
    const [{ away }, obs] = await Promise.all([
      get(`/away/${state.clientId}`),
      get(`/observe/${state.clientId}`).catch(() => ({ observe: false })),
    ]);
    state.away = away;
    state.observe = obs.observe;
    const t = $("#away-toggle");
    t.classList.toggle("away", away || obs.observe);
    t.innerHTML = obs.observe ? "&#128065; Observing — AI silent" : away ? "&#9789; Away mode" : "&#9679; AI live";
  } catch { /* ignore */ }
}

async function toggleAway() {
  if (!state.clientId) return;
  try {
    if (state.away) {
      const debrief = await post(`/away/${state.clientId}/end`);
      state.lastDebrief = debrief;
      toast("Away mode off — debrief ready");
      await refreshAway();
      location.hash = "#/controls";
      if (state.page === "controls") route();
    } else {
      await post(`/away/${state.clientId}/start`);
      toast("Away mode on — AI covers everything");
      await refreshAway();
    }
  } catch (e) { toast("Away toggle failed", false); }
}

/* ── router ── */
const pages = {};
const PAGE_TITLES = {
  overview: "Overview", inbox: "Inbox", escalations: "Escalations", followups: "Follow-ups",
  voice: "Voice", experiments: "A/B testing", automations: "Automations",
  playground: "Playground", controls: "Controls", playbook: "Playbook", research: "Research",
};
function route() {
  clearTimers();
  const page = (location.hash.replace("#/", "") || "inbox").split("?")[0];
  state.page = pages[page] ? page : "inbox";
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.page === state.page));
  $("#topbar-title").textContent = PAGE_TITLES[state.page] || "";
  view.className = "view" + (state.page === "inbox" ? "" : " padded");
  view.innerHTML = "";
  pages[state.page]();
}

/* ══ OVERVIEW ══ */
pages.overview = () => {
  view.innerHTML = `<div class="page-sub">Everything your AI setter is doing right now.</div><div id="ov"></div>`;
  every(10000, renderOverview);
};

async function renderOverview() {
  const el = $("#ov"); if (!el) return;
  try {
    const [convRes, dist, escRes, awayRes, rate, linksBoard] = await Promise.all([
      get(`/conversations/${state.clientId}`),
      get(`/distribution/${state.clientId}`),
      get(`/escalations/${state.clientId}`),
      get(`/away/${state.clientId}`),
      get(`/rate/${state.clientId}`).catch(() => null),
      get(`/links/${state.clientId}`).catch(() => null),
    ]);
    const convos = convRes.conversations.map(norm);
    state.convos = convos; state.source = convRes.source;
    const total = convos.length;
    const booked = convos.filter(isBooked).length;
    const bookRate = total ? Math.round((booked / total) * 100) : 0;
    const revenue = convos.reduce((s, c) => s + (c.dealValue || 0), 0);
    const collected = convos.reduce((s, c) => s + (c.cashCollected || 0), 0);
    const stageCounts = Object.fromEntries(STAGES.map((s) => [s, convos.filter((c) => c.stage === s).length]));
    const max = Math.max(1, ...Object.values(stageCounts));
    const recent = [...convos].sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0)).slice(0, 6);

    el.innerHTML = `
      ${awayRes.away ? `<div class="away-banner"><span class="pulse"></span><b>Away mode active</b><span style="color:var(--text-2)">— AI is covering every conversation. ${awayRes.session?.dmsHandled ?? 0} DMs handled so far.</span></div>` : ""}
      <div class="grid stats">
        <div class="card stat"><div class="label">Leads</div><div class="value">${total}</div><div class="hint">${state.source === "supabase" ? "from Supabase" : "local store"}</div></div>
        <div class="card stat"><div class="label">Booked</div><div class="value grad">${booked}</div><div class="hint">calls on the calendar</div></div>
        <div class="card stat"><div class="label">Booking rate</div><div class="value">${bookRate}%</div><div class="hint">of all leads</div></div>
        <div class="card stat"><div class="label">Needs human</div><div class="value" style="${escRes.escalations.length ? "color:var(--amber)" : ""}">${escRes.escalations.length}</div><div class="hint">escalated to you</div></div>
        <div class="card stat"><div class="label">AI share</div><div class="value">${dist.percentage}%</div><div class="hint">of new leads routed to AI</div></div>
      </div>
      <div class="grid stats">
        <div class="card stat"><div class="label">Revenue won</div><div class="value grad">$${revenue.toLocaleString()}</div><div class="hint">$${collected.toLocaleString()} collected</div></div>
        <div class="card stat"><div class="label">Link click rate</div><div class="value">${linksBoard ? linksBoard.clickRate : 0}%</div><div class="hint">${linksBoard ? `${linksBoard.clicked}/${linksBoard.sent} links clicked` : "no links sent yet"}</div></div>
        <div class="card stat"><div class="label">Leaking leads</div><div class="value" style="${linksBoard?.leaking?.length ? "color:var(--red)" : ""}">${linksBoard?.leaking?.length || 0}</div><div class="hint">got a link, never clicked</div></div>
        <div class="card stat"><div class="label">DM budget</div><div class="value" style="color:${rate?.level === "green" ? "var(--green)" : rate?.level === "critical" ? "var(--red)" : "var(--amber)"}">${rate ? rate.messagesSentThisHour : 0}<span style="font-size:16px;color:var(--text-3)">/200</span></div><div class="hint">sent this hour (${rate?.level || "green"})</div></div>
      </div>
      <div class="grid two-col">
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:12px">Conversation funnel</h3>
          ${STAGES.map((s) => `
            <div class="funnel-row">
              <span class="funnel-name">${STAGE_LABEL[s]}</span>
              <div class="funnel-bar"><div class="funnel-fill" style="width:${(stageCounts[s] / max) * 100}%"></div></div>
              <span class="funnel-count"><b>${stageCounts[s]}</b> · ${total ? Math.round((stageCounts[s] / total) * 100) : 0}%</span>
            </div>`).join("")}
        </div>
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:12px">Latest activity</h3>
          ${recent.length ? recent.map((c) => {
            const st = statusOf(c);
            return `<div class="convo-item" style="border-radius:9px" onclick="openConvo('${esc(c.id)}')">
              <div class="avatar" style="${gradFor(c.id)}">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
              <div class="meta"><div class="top"><span class="name">${esc(displayName(c))}</span><span class="time">${ago(c.lastAt)}</span></div>
              <div class="chips">${c.stage ? `<span class="chip violet">${STAGE_LABEL[c.stage] || c.stage}</span>` : ""}${c.tags.slice(0, 2).map((t) => `<span class="chip ${TAG_COLOR[t] || "blue"}">${esc(t)}</span>`).join("")}</div></div>
            </div>`;
          }).join("") : `<div class="empty"><b>No conversations yet</b>They'll appear the moment a lead DMs.<div style="margin-top:14px"><a class="btn sm" href="#/playground">Try the bot in the Playground</a></div></div>`}
        </div>
      </div>
      <div class="card" style="margin-top:14px">
        <div class="vs">
          <div class="side"><div style="display:flex;justify-content:center;gap:6px;align-items:center;color:var(--violet-2);font-weight:700;font-size:12px"><svg><use href="#i-robot"/></svg>AI SETTER</div>
            <div class="big">${dist.ai.bookingRate}%</div><div style="color:var(--text-3);font-size:12px">${dist.ai.booked}/${dist.ai.leads} leads booked</div></div>
          <div class="mid">VS</div>
          <div class="side"><div style="display:flex;justify-content:center;gap:6px;align-items:center;color:var(--text-2);font-weight:700;font-size:12px"><svg><use href="#i-user"/></svg>HUMAN</div>
            <div class="big">${dist.human.bookingRate}%</div><div style="color:var(--text-3);font-size:12px">${dist.human.booked}/${dist.human.leads} leads booked</div></div>
        </div>
      </div>`;
  } catch (e) {
    el.innerHTML = `<div class="empty"><b>Couldn't load overview</b>${esc(e.message)}</div>`;
  }
}

window.openConvo = (id) => { state.selected = id; location.hash = "#/inbox"; if (state.page === "inbox") route(); };

/* ══ INBOX ══ */
pages.inbox = () => {
  view.innerHTML = `
    <div class="kpis" id="kpis">
      ${["Leads", "Calls booked", "Revenue won", "Needs human", "Link leak · 6h+"].map((l) => `<div class="kpi"><div class="k-label">${l}</div><div class="k-value" style="color:var(--faint)">—</div></div>`).join("")}
    </div>
    <div class="inbox">
      <div class="convo-list">
        <div class="filters" id="filters"></div>
        <div class="convo-scroll" id="clist"></div>
      </div>
      <div class="thread" id="thread"><div class="empty" style="margin:auto"><b>Select a conversation</b>Live DMs appear on the left.</div></div>
      <div class="lead-panel" id="lead-panel"></div>
    </div>`;
  renderFilters();
  every(8000, () => { renderList(); renderKpis(); });
  every(5000, () => {
    if (!state.selected) return;
    // Don't clobber whatever the setter is typing
    const typing = ["composer-text", "copilot-instr", "tag-input", "note-input"].some((i) => {
      const n = document.getElementById(i);
      return n && (n.value || document.activeElement === n);
    });
    if (!typing && !state.lastSuggestions) renderThread(state.selected, true);
  });
};

async function renderKpis() {
  const el = $("#kpis"); if (!el) return;
  try {
    const [links, escRes] = await Promise.all([
      get(`/links/${state.clientId}`).catch(() => null),
      get(`/escalations/${state.clientId}`).catch(() => ({ escalations: [] })),
    ]);
    const convos = state.convos;
    const booked = convos.filter(isBooked).length;
    const revenue = convos.reduce((s, c) => s + (c.dealValue || 0), 0);
    const cells = [
      { v: String(convos.length), c: "var(--ink)" },
      { v: booked ? `${booked} &#8593;` : "0", c: "var(--green)" },
      { v: `$${revenue.toLocaleString()}`, c: "var(--accent)" },
      { v: String(escRes.escalations.length), c: escRes.escalations.length ? "var(--red)" : "var(--ink)" },
      { v: String(links?.leaking?.length || 0), c: links?.leaking?.length ? "var(--amber)" : "var(--ink)" },
    ];
    $$(".kpi .k-value", el).forEach((n, i) => { n.innerHTML = cells[i].v; n.style.color = cells[i].c; });
  } catch { /* keep placeholders */ }
}

function renderFilters() {
  const filters = [["attention", "Attention"], ["all", "All"], ["needs_human", "Needs human"], ["hot", "Hot"], ["nurture", "Nurture"], ["time_waster", "Time waster"], ["booked", "Booked"]];
  $("#filters").innerHTML = filters.map(([k, l]) => `<span class="chip filter-chip ${state.filter === k ? "active" : ""}" data-f="${k}">${l}</span>`).join("");
  $$("#filters .filter-chip").forEach((ch) => ch.onclick = () => { state.filter = ch.dataset.f; renderFilters(); renderList(); });
}

async function renderList() {
  const el = $("#clist"); if (!el) return;
  try {
    const res = await get(`/conversations/${state.clientId}`);
    state.convos = res.conversations.map(norm); state.source = res.source;
  } catch { return; }
  let list = state.convos;
  if (state.filter === "attention") list = list.filter((c) => c.needsHuman || c.aiPaused === true);
  else if (state.filter === "needs_human") list = list.filter((c) => c.needsHuman);
  else if (state.filter === "booked") list = list.filter(isBooked);
  else if (state.filter !== "all") list = list.filter((c) => c.tags.includes(state.filter));
  list = [...list].sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0));
  el.innerHTML = list.length ? list.map((c) => {
    const st = statusOf(c);
    const lastText = c.lastMessage?.content
      ? `${c.lastMessage.role !== "user" ? "you: " : ""}${c.lastMessage.content.replace(VOICE_RE, "🎙 ").replace(/\[image\]\s*\S+/g, "📷 photo").replace(MEDIA_RE, (_, k) => `🔗 ${MEDIA_LABEL[k] || k}`)}`
      : null;
    const preview = lastText || c.summary || c.context || (c.stage ? `in ${STAGE_LABEL[c.stage] || c.stage}` : "new conversation");
    return `<div class="convo-item ${state.selected === c.id ? "sel" : ""} ${c.tags.includes("time_waster") ? "dim" : ""}" data-id="${esc(c.id)}">
      <div class="avatar" style="${gradFor(c.id)}">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
      <div class="meta">
        <div class="top"><span class="name">${esc(displayName(c))}</span><span class="time">${ago(c.lastAt)}</span></div>
        <div class="preview">${esc(preview)}</div>
        <div class="chips">
          ${c.needsHuman ? `<span class="chip red">NEEDS HUMAN</span>` : ""}
          ${c.stage ? `<span class="chip ${c.stage === "booked" ? "green" : c.stage === "cta" || c.stage === "objection_handling" ? "amber" : "violet"}">${(STAGE_LABEL[c.stage] || c.stage).toUpperCase()}</span>` : ""}
          ${c.tags.filter((t) => TAG_COLOR[t] && t !== "time_waster").map((t) => `<span class="chip ${TAG_COLOR[t]}">${esc(t).toUpperCase()}</span>`).join("")}
          ${c.tags.includes("time_waster") ? `<span class="chip">TIME WASTER</span>` : ""}
        </div>
      </div>
      ${c.needsHuman ? `<span class="unread"></span>` : ""}
    </div>`;
  }).join("") : `<div class="empty"><b>Nothing here</b>No conversations match this filter.</div>`;
  $$(".convo-item", el).forEach((item) => item.onclick = () => {
    if (state.selected !== item.dataset.id) state.lastSuggestions = null; // old drafts froze polling on the new thread
    state.selected = item.dataset.id;
    renderList(); renderThread(item.dataset.id);
  });
}

async function renderThread(id, silent = false) {
  const el = $("#thread"); if (!el) return;
  let data;
  try { data = await get(`/conversations/${state.clientId}/${id}`); } catch { return; }
  const meta = norm(data.meta);
  const listRow = state.convos.find((c) => c.id === id) || {};
  const c = { ...listRow, ...meta, id, aiPaused: listRow.aiPaused ?? meta.aiPaused };
  // Meta (file-store) can lag Supabase (e.g. backfilled stages) — prefer whichever knows
  c.stage = meta.stage || listRow.stage || null;
  c.summary = meta.summary || listRow.summary || null;
  c.insights = meta.insights || listRow.insights || null;
  if (!(c.tags || []).length && (listRow.tags || []).length) c.tags = listRow.tags;
  const st = statusOf(c);
  const msgsEl = $(".msgs", el);
  const atBottom = msgsEl ? msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 60 : true;
  const sugs = state.lastSuggestions?.id === id ? state.lastSuggestions.list : null;

  const grad = gradFor(id);
  const meInitial = $("#me-avatar").textContent || "S";
  const stageChipCls = c.stage === "booked" ? "green" : c.stage === "cta" || c.stage === "objection_handling" ? "amber" : "violet";

  el.innerHTML = `
    <div class="thread-head">
      <div class="avatar" style="width:38px;height:38px;${grad}">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
      <div style="min-width:0;flex:1">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="who">${esc(displayName(c))}</span>
          ${c.stage ? `<span class="chip ${stageChipCls}">${(STAGE_LABEL[c.stage] || c.stage)} stage</span>` : ""}
          ${c.tags.includes("hot") ? `<span class="chip red">HOT</span>` : ""}
          ${c.dealValue ? `<span class="chip green">$${c.dealValue.toLocaleString()} won</span>` : ""}
        </div>
        <div class="sub">${esc(c.summary || c.context || `${st.label} · ${c.msgCount || (data.messages || []).length} messages`)}</div>
      </div>
      <div class="actions">
        <button class="btn sm" id="t-remind">Remind</button>
        <button class="btn sm good" id="t-won">Mark won</button>
        ${c.aiPaused === true || c.needsHuman
          ? `<button class="btn sm primary" id="btn-deploy" title="Hand the conversation back to the AI">Handover to AI</button>`
          : `<button class="btn sm primary" id="btn-takeover" title="Pause the AI and take this conversation yourself">Take over</button>`}
      </div>
    </div>
    <div class="msgs">
      <div class="day-pill">${state.observe ? "&#128065; Observing — AI logs everything, never replies" : st.cls === "ai" ? "AI answering" : st.cls === "human" ? "Needs you" : "You have the conversation"}</div>
      ${(data.messages || []).map((m) => {
        const out = m.role !== "user";
        const av = out
          ? `<div class="msg-av ai">${esc(meInitial)}</div>`
          : `<div class="msg-av" style="${grad}">${initials(displayName(c))}</div>`;
        return `<div class="msg-row ${out ? "out" : ""}">${av}${renderBubbleContent(m)}</div>`;
      }).join("") || `<div class="empty">No message history on this server yet.</div>`}
    </div>
    ${c.needsHuman ? `
      <div class="esc-panel">
        <div class="t"><svg><use href="#i-alert"/></svg>AI confidence low — ${esc(c.escalationReason || "human required")}</div>
        ${c.suggestedReply ? `<div class="sug" id="sug-text">${esc(c.suggestedReply)}</div>` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn sm" id="btn-use-sug">Use in composer</button>
          <button class="btn sm good" id="btn-resolve">Resolved — resume AI</button>
          <button class="btn sm ghost" id="btn-resolve-only">Resolved — keep manual</button>
        </div>
      </div>` : ""}
    <div id="copilot-panel">${sugs ? renderSuggestions(sugs) : ""}</div>
    <div class="composer">
      <div class="copilot-row">
        <span class="copilot-label">Copilot</span>
        <button class="pill-btn" data-cop="handle the objection they just raised">Handle the objection</button>
        <button class="pill-btn" data-cop="drop relevant social proof naturally">Drop social proof</button>
        <button class="pill-btn filled" data-cop="push toward booking the call">Push for the call &#8594;</button>
        <input type="text" id="copilot-instr" placeholder="or steer it yourself + Enter" style="flex:1;min-width:150px;padding:6px 13px;border-radius:20px;font-size:12px" />
      </div>
      <div class="composer-row">
        <button class="icon-btn ru ${state.ruMode ? "on" : ""}" id="ru-toggle" title="Compose in Russian — sent in English, in the client's voice">РУ</button>
        <button class="icon-btn mic" id="voice-toggle" title="Send as a voice note in your cloned voice"><svg><use href="#i-mic"/></svg></button>
        <select class="input" id="ambience-sel" style="display:none;width:118px;flex:none;border-radius:12px">
          <option value="none">no ambience</option><option value="cafe">caf&eacute;</option><option value="gym">gym</option><option value="car">car</option><option value="street">street</option>
        </select>
        <input type="text" id="composer-text" placeholder="${state.ruMode ? "Пишите по-русски — отправится на английском в голосе клиента…" : "Type a reply — sending pauses the AI on this thread…"}" />
        <button class="icon-btn send" id="composer-send" title="Send"><svg><use href="#i-send"/></svg></button>
      </div>
      <div class="translate-preview" id="en-preview" style="display:none"></div>
      <div class="composer-hint" id="composer-hint">${state.ruMode ? "перевод + подгонка под голос клиента + проверка правил — всё автоматически при отправке" : "the mic sends your typed message as a voice note in your cloned voice"}</div>
    </div>`;

  renderLeadPanel(c);
  const newMsgs = $(".msgs", el);
  if (atBottom || !silent) newMsgs.scrollTop = newMsgs.scrollHeight;

  // Russian sub-lines under every bubble (cached — instant after first view)
  const token = ++threadToken;
  applyRuLines(el, (data.messages || []).map((m) => m.content.replace(VOICE_RE, "").replace(IMG_RE, "").replace(MEDIA_RE, "").trim()), ".msg-row .bubble", token);

  const takeover = $("#btn-takeover");
  if (takeover) takeover.onclick = async () => { await post(`/pause/${state.clientId}/${id}`); toast("You have the conversation — AI paused"); renderThread(id); renderList(); };
  const deploy = $("#btn-deploy");
  if (deploy) deploy.onclick = async () => { const r = await post(`/deploy-ai/${state.clientId}/${id}`); toast(r.message || "AI deployed"); renderThread(id); renderList(); };

  const resolveBtn = $("#btn-resolve");
  if (resolveBtn) resolveBtn.onclick = async () => { await post(`/escalations/${state.clientId}/${id}/resolve`, { resumeAI: true }); toast("Escalation resolved — AI resumed"); renderThread(id); renderList(); refreshBadges(); };
  const resolveOnly = $("#btn-resolve-only");
  if (resolveOnly) resolveOnly.onclick = async () => { await post(`/escalations/${state.clientId}/${id}/resolve`, {}); toast("Escalation resolved"); renderThread(id); renderList(); refreshBadges(); };
  const useSug = $("#btn-use-sug");
  if (useSug) useSug.onclick = () => { $("#composer-text").value = $("#sug-text")?.textContent || ""; $("#composer-text").focus(); };

  // ── Composer: text or voice note ──
  let voiceMode = false;
  $("#voice-toggle").onclick = () => {
    voiceMode = !voiceMode;
    $("#voice-toggle").classList.toggle("on", voiceMode);
    $("#ambience-sel").style.display = voiceMode ? "" : "none";
    $("#composer-text").placeholder = voiceMode ? "Type it — the lead hears it in your cloned voice…" : "Type a reply — sending pauses the AI on this thread…";
    $("#composer-hint").textContent = voiceMode ? "voice mode on — pick an ambience so it sounds like the real world, not a studio" : "the mic sends your typed message as a voice note in your cloned voice";
  };
  const doSend = async () => {
    const text = $("#composer-text").value.trim();
    if (!text) return;
    const btn = $("#composer-send"); btn.disabled = true;
    try {
      if (voiceMode) {
        const r = await post(`/voice/${state.clientId}/${id}/send`, { text, ambience: $("#ambience-sel").value, translate: state.ruMode });
        toast(state.ruMode && r.english ? `Voice note sent: "${r.english.slice(0, 60)}"` : "Voice note sent in your voice");
      } else {
        const r = await post(`/send/${state.clientId}/${id}`, { text, translate: state.ruMode });
        toast(state.ruMode && r.english ? `Sent: "${r.english.slice(0, 60)}"${r.adjusted ? " · подогнано под голос" : ""}` : "Sent — AI paused on this thread");
      }
      $("#composer-text").value = "";
      $("#en-preview").style.display = "none";
      renderThread(id); renderList();
    } catch (e) { toast(e.message.includes("Instagram") || e.message.includes("voice") ? e.message.replace(/^\d+\s*/, "") : "Send failed", false); btn.disabled = false; }
  };
  $("#composer-send").onclick = doSend;
  $("#composer-text").onkeydown = (e) => { if (e.key === "Enter") doSend(); };

  // ── RU mode: toggle + live English preview while typing ──
  $("#ru-toggle").onclick = () => {
    state.ruMode = !state.ruMode;
    localStorage.setItem("dash_ru", state.ruMode ? "1" : "0");
    renderThread(id);
  };
  let previewTimer = null;
  $("#composer-text").oninput = () => {
    if (!state.ruMode) return;
    clearTimeout(previewTimer);
    const text = $("#composer-text").value.trim();
    if (!text) { $("#en-preview").style.display = "none"; return; }
    previewTimer = setTimeout(async () => {
      try {
        const { english } = await post(`/compose-preview/${state.clientId}`, { text });
        const still = $("#composer-text");
        if (english && still && still.value.trim()) {
          $("#en-preview").textContent = `EN → ${english}`;
          $("#en-preview").style.display = "";
        }
      } catch { /* preview is best-effort */ }
    }, 700);
  };

  // ── Copilot: preset pills or free steering ──
  const draft = async (instruction) => {
    try {
      const { suggestions } = await post(`/suggestions/${state.clientId}/${id}`, { instruction: instruction || undefined });
      state.lastSuggestions = { id, list: suggestions };
      $("#copilot-panel").innerHTML = renderSuggestions(suggestions);
      bindSuggestions(id);
      applyRuLines($("#copilot-panel"), suggestions, ".sug-card .sug-body");
      $("#copilot-panel").scrollIntoView({ block: "nearest", behavior: "smooth" });
    } catch { toast("Couldn't draft suggestions", false); }
  };
  $$(".pill-btn", el).forEach((p) => p.onclick = () => { p.disabled = true; draft(p.dataset.cop).finally(() => { p.disabled = false; }); });
  $("#copilot-instr").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) draft(e.target.value.trim()); };
  if (sugs) { bindSuggestions(id); applyRuLines($("#copilot-panel"), sugs, ".sug-card .sug-body"); }

  $("#t-remind").onclick = async () => {
    const days = Number(prompt("Follow up with this lead in how many days?", "2"));
    if (!days) return;
    try { const r = await post(`/follow-ups/${state.clientId}/${id}/schedule`, { days }); toast(`Reminder set — "${r.message}" goes out in ${days}d`); }
    catch (e) { toast("Couldn't schedule (Supabase needed)", false); }
  };
  $("#t-won").onclick = async () => {
    const dealValue = Number(prompt("Deal value ($):", "1000"));
    if (!dealValue) return;
    const cashCollected = Number(prompt("Cash collected so far ($):", String(dealValue))) || 0;
    await post(`/revenue/${state.clientId}/${id}`, { dealValue, cashCollected });
    toast(`$${dealValue.toLocaleString()} marked won`);
    renderThread(id); renderList();
  };
}

/* ── Lead panel: stage timeline, AI summary, tracked link, notes, tags ── */
async function renderLeadPanel(c) {
  const el = $("#lead-panel"); if (!el) return;
  const id = c.id;
  const currentIdx = STAGES.indexOf(c.stage);

  let linkCard = `<div class="lp-text" style="color:var(--faint)">No tracked links sent yet.</div>`;
  try {
    // 30s cache — no need to refetch the whole link board on every render
    if (!state.linksCache || state.linksCache.clientId !== state.clientId || Date.now() - state.linksCache.at > 30000) {
      state.linksCache = { clientId: state.clientId, at: Date.now(), data: await get(`/links/${state.clientId}`) };
    }
    const { links } = state.linksCache.data;
    const last = links.find((l) => l.subscriberId === id);
    if (last) {
      linkCard = last.clickedAt
        ? `<div class="link-card clicked"><svg style="color:var(--green-text)"><use href="#i-link"/></svg><div><div class="lc-t">${esc(last.label)} clicked</div><div class="lc-s">${ago(last.clickedAt)} ago · ${last.clicks} click${last.clicks === 1 ? "" : "s"}</div></div></div>`
        : `<div class="link-card waiting"><svg style="color:var(--amber)"><use href="#i-link"/></svg><div><div class="lc-t">${esc(last.label)} not clicked yet</div><div class="lc-s">sent ${ago(last.createdAt)} ago${last.nudgedAt ? " · nudged" : ""}</div></div></div>`;
    }
  } catch { /* panel still renders */ }

  const ins = c.insights;
  el.innerHTML = `
    <div class="lp-section">
      <div class="lp-title">Stage</div>
      ${STAGES.map((s, i) => {
        const stateCls = currentIdx === -1 ? "todo" : i < currentIdx ? "done" : i === currentIdx ? "now" : "todo";
        return `${i > 0 ? `<div class="stage-link ${i <= currentIdx ? "done" : ""}"></div>` : ""}
        <div class="stage-row">
          <span class="stage-dot ${stateCls}"></span>
          <span class="stage-name ${stateCls}">${STAGE_LABEL[s]}</span>
          ${stateCls === "now" ? `<span class="now-pill">NOW</span>` : ""}
        </div>`;
      }).join("")}
    </div>
    <div class="lp-section">
      <div class="lp-title">AI summary<button class="btn sm ghost" id="lp-summarize"><svg><use href="#i-refresh"/></svg></button></div>
      ${ins ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px">
        ${ins.painPoint && ins.painPoint !== "-" ? `<span class="chip red">Pain · ${esc(ins.painPoint)}</span>` : ""}
        ${ins.budget && ins.budget !== "-" ? `<span class="chip blue">Budget · ${esc(ins.budget)}</span>` : ""}
        ${ins.goal && ins.goal !== "-" ? `<span class="chip green">Goal · ${esc(ins.goal)}</span>` : ""}
        ${ins.objection && ins.objection !== "-" ? `<span class="chip amber">Objection · ${esc(ins.objection)}</span>` : ""}
      </div>` : ""}
      <div class="lp-text">${esc(c.summary || "No summary yet — hit refresh and the AI reads the whole thread for you.")}</div>
      ${c.contact?.email || c.contact?.phone ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:10px">
        ${c.contact.email ? `<span class="chip violet">${esc(c.contact.email)}</span>` : ""}
        ${c.contact.phone ? `<span class="chip violet">${esc(c.contact.phone)}</span>` : ""}
      </div>` : ""}
    </div>
    <div class="lp-section">
      <div class="lp-title">Tracked link</div>
      ${linkCard}
    </div>
    <div class="lp-section">
      <div class="lp-title">Notes</div>
      ${(c.notes || []).slice(-3).reverse().map((n) => `<div class="note-card">${esc(n.text)}</div>`).join("")}
      <input type="text" id="note-input" placeholder="+ add a note for this lead" />
    </div>
    <div class="lp-section">
      <div class="lp-title">Tags</div>
      <div class="tag-editor">
        ${c.tags.map((t) => `<span class="chip ${TAG_COLOR[t] || "violet"}">${esc(t)}<button data-rm="${esc(t)}">×</button></span>`).join("")}
        <input type="text" id="tag-input" placeholder="+ tag" />
      </div>
    </div>
    <div class="lp-section">
      <div class="lp-title">History<button class="btn sm ghost" id="lp-history">show</button></div>
      <div id="lp-timeline"></div>
    </div>`;

  $("#lp-summarize").onclick = async () => {
    const b = $("#lp-summarize"); b.disabled = true;
    try { await post(`/summary/${state.clientId}/${id}`); toast("Summary updated"); renderThread(id); }
    catch { toast("Summary failed", false); b.disabled = false; }
  };
  $("#lp-history").onclick = async () => {
    const panel = $("#lp-timeline");
    if (panel.innerHTML) { panel.innerHTML = ""; $("#lp-history").textContent = "show"; return; }
    try {
      const { events } = await get(`/timeline/${state.clientId}/${id}`);
      panel.innerHTML = `<div class="timeline">${events.length ? events.map((e) => `
        <div class="tl-row"><span class="tl-dot ${e.type}"></span><span class="tl-label">${esc(e.label)}</span><span class="tl-time">${new Date(e.at).toLocaleDateString()} ${new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></div>`).join("") : `<div class="empty" style="padding:10px">No events yet.</div>`}</div>`;
      $("#lp-history").textContent = "hide";
    } catch { toast("Timeline failed", false); }
  };
  $("#note-input").onkeydown = async (e) => {
    if (e.key === "Enter" && e.target.value.trim()) { await post(`/notes/${state.clientId}/${id}`, { text: e.target.value.trim() }); toast("Note saved"); renderThread(id); }
  };
  $$("[data-rm]", el).forEach((b) => b.onclick = async () => { await post(`/tags/${state.clientId}/${id}`, { remove: [b.dataset.rm] }); renderThread(id); renderList(); });
  $("#tag-input").onkeydown = async (e) => {
    if (e.key === "Enter" && e.target.value.trim()) { await post(`/tags/${state.clientId}/${id}`, { add: [e.target.value.trim()] }); e.target.value = ""; renderThread(id); renderList(); }
  };
}

function renderSuggestions(list) {
  return `<div class="sug-cards">${list.map((s, i) => `
    <div class="sug-card">
      <div class="sug-body">${esc(s)}</div>
      <div class="sug-actions">
        <button class="btn sm ghost" data-use="${i}">Edit</button>
        <button class="btn primary sm" data-sendnow="${i}"><svg><use href="#i-send"/></svg>Send</button>
      </div>
    </div>`).join("")}</div>`;
}

function bindSuggestions(id) {
  const list = state.lastSuggestions?.list || [];
  $$("[data-use]").forEach((b) => b.onclick = () => { $("#composer-text").value = list[b.dataset.use] || ""; $("#composer-text").focus(); });
  $$("[data-sendnow]").forEach((b) => b.onclick = async () => {
    b.disabled = true;
    try {
      await post(`/send/${state.clientId}/${id}`, { text: list[b.dataset.sendnow] });
      toast("Sent — AI paused on this thread");
      state.lastSuggestions = null;
      renderThread(id); renderList();
    } catch { toast("Send failed", false); b.disabled = false; }
  });
}

/* ══ ESCALATIONS ══ */
pages.escalations = () => {
  view.innerHTML = `<div class="page-sub">Conversations the AI handed to you — with a drafted reply ready to send.</div><div class="grid" id="escs"></div>`;
  every(8000, renderEscalations);
};

async function renderEscalations() {
  const el = $("#escs"); if (!el) return;
  try {
    const { escalations } = await get(`/escalations/${state.clientId}`);
    $("#badge-esc").textContent = escalations.length || "";
    el.innerHTML = escalations.length ? escalations.map((raw) => {
      const c = norm(raw);
      return `<div class="card esc-card">
        <div class="head">
          <div class="avatar" style="${gradFor(c.id)}">${initials(displayName(c))}<span class="st human"></span></div>
          <div><b>${esc(displayName(c))}</b><div class="reason">${esc(c.escalationReason || "AI confidence low")}</div></div>
          <span class="time" style="margin-left:auto;color:var(--text-3);font-family:var(--mono);font-size:12px">${ago(raw.escalatedAt)} ago</span>
        </div>
        ${c.suggestedReply ? `<div class="sug">${esc(c.suggestedReply)}</div>` : `<div class="sug" style="color:var(--text-3)">No draft yet — hit regenerate.</div>`}
        <div class="foot">
          <button class="btn sm" data-act="copy" data-id="${esc(c.id)}"><svg><use href="#i-copy"/></svg>Copy reply</button>
          <button class="btn sm ghost" data-act="regen" data-id="${esc(c.id)}"><svg><use href="#i-refresh"/></svg>Regenerate</button>
          <button class="btn sm good" data-act="resume" data-id="${esc(c.id)}">Resolve + resume AI</button>
          <button class="btn sm ghost" data-act="resolve" data-id="${esc(c.id)}">Resolve</button>
          <button class="btn sm ghost" data-act="open" data-id="${esc(c.id)}">Open thread</button>
        </div>
      </div>`;
    }).join("") : `<div class="card"><div class="empty"><b>Queue clear</b>The AI is confident everywhere. You'll see a card here the second it needs you.</div></div>`;
    $$("[data-act]", el).forEach((b) => b.onclick = () => escAction(b.dataset.act, b.dataset.id, b));
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function escAction(act, id, btn) {
  const raw = (await get(`/escalations/${state.clientId}`)).escalations.find((r) => (r.subscriberId || r.subscriber_id) === id);
  if (act === "copy") { navigator.clipboard.writeText(raw?.suggestedReply || ""); toast("Reply copied — paste it in Instagram"); }
  if (act === "regen") { btn.disabled = true; try { await post(`/suggest/${state.clientId}/${id}`); toast("New suggestion drafted"); } catch { toast("Draft failed", false); } renderEscalations(); }
  if (act === "resume") { await post(`/escalations/${state.clientId}/${id}/resolve`, { resumeAI: true }); toast("Resolved — AI back in control"); renderEscalations(); }
  if (act === "resolve") { await post(`/escalations/${state.clientId}/${id}/resolve`, {}); toast("Resolved"); renderEscalations(); }
  if (act === "open") openConvo(id);
}

/* ══ EXPERIMENTS ══ */
pages.experiments = () => {
  view.innerHTML = `
    
    <div class="page-sub">Run experiments on openers, objection handling, and CTAs. Leads are split automatically — the winner shows itself.</div>
    <div class="grid two-col" style="align-items:start">
      <div class="card">
        <h3 style="font-size:14px;font-weight:700;margin-bottom:4px">New experiment</h3>
        <label class="f">Name</label><input type="text" id="exp-name" placeholder="Opener style test" />
        <label class="f">Target</label>
        <select class="input" id="exp-target"><option value="opener">Opener</option><option value="objection">Objection handling</option><option value="cta">CTA</option><option value="custom">Custom</option></select>
        <label class="f">Variants</label>
        <div id="exp-variants"></div>
        <div style="display:flex;gap:8px;margin-top:10px">
          <button class="btn sm ghost" id="exp-add">+ variant</button>
          <button class="btn primary sm" id="exp-create" style="margin-left:auto">Launch experiment</button>
        </div>
      </div>
      <div class="grid" id="exp-list"></div>
    </div>`;
  const wrap = $("#exp-variants");
  const addVariant = (n) => {
    const row = document.createElement("div");
    row.className = "variant-row";
    row.innerHTML = `<input type="text" placeholder="Variant ${n}" class="v-name" /><textarea placeholder="Instruction the AI follows for this variant, e.g. 'Open with a direct question about their business'" class="v-inst"></textarea><button class="btn sm ghost v-rm">×</button>`;
    row.querySelector(".v-rm").onclick = () => row.remove();
    wrap.appendChild(row);
  };
  addVariant("A"); addVariant("B");
  $("#exp-add").onclick = () => addVariant("");
  $("#exp-create").onclick = async () => {
    const variants = $$(".variant-row", wrap).map((r) => ({ name: r.querySelector(".v-name").value.trim() || undefined, instruction: r.querySelector(".v-inst").value.trim() })).filter((v) => v.instruction);
    const name = $("#exp-name").value.trim();
    if (!name || variants.length < 2) return toast("Name + at least 2 variants with instructions", false);
    try {
      await post(`/experiments/${state.clientId}`, { name, target: $("#exp-target").value, variants });
      toast("Experiment live — new leads are being split");
      renderExperiments();
    } catch (e) { toast("Launch failed", false); }
  };
  every(12000, renderExperiments);
};

async function renderExperiments() {
  const el = $("#exp-list"); if (!el) return;
  try {
    const { experiments } = await get(`/experiments/${state.clientId}`);
    el.innerHTML = experiments.length ? experiments.map(({ experiment: e, variants }) => {
      const maxRate = Math.max(1, ...variants.map((v) => v.bookingRate));
      return `<div class="card exp-card">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
          <b>${esc(e.name)}</b>
          <span class="chip ${e.status === "running" ? "green" : ""}">${e.status}</span>
          <span class="chip violet">${esc(e.target)}</span>
          ${e.status === "running" ? `<button class="btn sm ghost" style="margin-left:auto" data-stop="${esc(e.id)}">Stop</button>` : ""}
        </div>
        <div class="vh"><span>Variant</span><span>Leads</span><span>Booked</span><span>Rate</span></div>
        ${variants.map((v) => `<div class="exp-var">
          <div><div class="nm">${esc(v.variantName)}</div><div class="exp-bar"><i style="width:${(v.bookingRate / maxRate) * 100}%"></i></div></div>
          <span class="num">${v.leads}</span><span class="num">${v.booked}</span><span class="rate" style="color:${v.bookingRate >= maxRate && v.bookingRate > 0 ? "var(--green)" : "var(--text-2)"}">${v.bookingRate}%</span>
        </div>`).join("")}
      </div>`;
    }).join("") : `<div class="card"><div class="empty"><b>No experiments yet</b>Launch one — the AI applies each variant's instruction to its share of new leads and tracks which books more calls.</div></div>`;
    $$("[data-stop]", el).forEach((b) => b.onclick = async () => { await post(`/experiments/${state.clientId}/${b.dataset.stop}/stop`); toast("Experiment stopped"); renderExperiments(); });
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ══ CONTROLS ══ */
pages.controls = () => {
  view.innerHTML = `
    
    <div class="page-sub">Decide exactly how much of your pipeline the AI owns.</div>
    <div class="grid two-col" style="align-items:start">
      <div class="grid">
        <div class="card" id="dist-card"></div>
        <div class="card" id="rules-card"></div>
      </div>
      <div class="grid">
        <div class="card" id="away-card"></div>
        <div class="grid" id="debrief-card"></div>
      </div>
    </div>`;
  renderDistribution(); renderTagRules(); renderAwayCard();
};

async function renderDistribution() {
  const el = $("#dist-card"); if (!el) return;
  try {
    const d = await get(`/distribution/${state.clientId}`);
    el.innerHTML = `
      <h3 style="font-size:14px;font-weight:700">Lead distribution</h3>
      <p style="color:var(--text-2);font-size:12.5px;margin:4px 0 10px">Give the AI a slice of new leads. Compare performance. Scale up when it wins.</p>
      <div style="display:flex;align-items:baseline;gap:8px"><span class="dist-num" id="dist-val">${d.percentage}%</span><span style="color:var(--text-3);font-size:13px">of new DMs go to AI</span></div>
      <input type="range" min="0" max="100" step="5" value="${d.percentage}" id="dist-slider" />
      <div style="display:flex;justify-content:space-between;color:var(--text-3);font-size:11px;font-family:var(--mono)"><span>0% all human</span><span>100% all AI</span></div>
      <div class="vs">
        <div class="side"><div style="color:var(--violet-2);font-weight:700;font-size:12px">AI</div><div class="big">${d.ai.bookingRate}%</div><div style="color:var(--text-3);font-size:11.5px">${d.ai.booked}/${d.ai.leads} booked</div></div>
        <div class="mid">VS</div>
        <div class="side"><div style="color:var(--text-2);font-weight:700;font-size:12px">HUMAN</div><div class="big">${d.human.bookingRate}%</div><div style="color:var(--text-3);font-size:11.5px">${d.human.booked}/${d.human.leads} booked</div></div>
      </div>
      <button class="btn primary" id="dist-save" style="margin-top:14px;width:100%;justify-content:center">Apply distribution</button>`;
    const slider = $("#dist-slider");
    slider.oninput = () => { $("#dist-val").textContent = `${slider.value}%`; };
    $("#dist-save").onclick = async () => { await post(`/distribution/${state.clientId}`, { percentage: Number(slider.value) }); toast(`AI now handles ${slider.value}% of new leads`); };
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function renderTagRules() {
  const el = $("#rules-card"); if (!el) return;
  try {
    const rules = await get(`/tag-rules/${state.clientId}`);
    const chipRow = (list, key) => list.map((t) => `<span class="chip ${TAG_COLOR[t] || "blue"}">${esc(t)}<button data-key="${key}" data-t="${esc(t)}">×</button></span>`).join("") || `<span style="color:var(--text-3);font-size:12px">none — no restriction</span>`;
    el.innerHTML = `
      <h3 style="font-size:14px;font-weight:700">Tag routing</h3>
      <p style="color:var(--text-2);font-size:12.5px;margin:4px 0 10px">Decide which lead types the AI touches. Leads get auto-tagged hot / nurture / time_waster.</p>
      <label class="f">AI handles only these tags</label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center" id="rule-ai">${chipRow(rules.aiHandles, "ai")}</div>
      <input type="text" id="rule-ai-in" placeholder="add tag + enter (e.g. nurture)" style="margin-top:7px" />
      <label class="f">Humans always handle these tags</label>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center" id="rule-human">${chipRow(rules.humanHandles, "human")}</div>
      <input type="text" id="rule-human-in" placeholder="add tag + enter (e.g. hot)" style="margin-top:7px" />`;
    const save = async (r) => { await post(`/tag-rules/${state.clientId}`, r); toast("Tag routing updated"); renderTagRules(); };
    $$("#rules-card [data-key]").forEach((b) => b.onclick = () => {
      const next = { aiHandles: rules.aiHandles, humanHandles: rules.humanHandles };
      if (b.dataset.key === "ai") next.aiHandles = rules.aiHandles.filter((t) => t !== b.dataset.t);
      else next.humanHandles = rules.humanHandles.filter((t) => t !== b.dataset.t);
      save(next);
    });
    $("#rule-ai-in").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) save({ aiHandles: [...rules.aiHandles, e.target.value.trim()], humanHandles: rules.humanHandles }); };
    $("#rule-human-in").onkeydown = (e) => { if (e.key === "Enter" && e.target.value.trim()) save({ aiHandles: rules.aiHandles, humanHandles: [...rules.humanHandles, e.target.value.trim()] }); };
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function renderAwayCard() {
  const el = $("#away-card"); if (!el) return;
  try {
    const { away, session } = await get(`/away/${state.clientId}`);
    el.innerHTML = `
      <h3 style="font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px"><svg><use href="#i-moon"/></svg>Away mode</h3>
      <p style="color:var(--text-2);font-size:12.5px;margin:4px 0 12px">Traveling? Sleeping? Flip it on and the AI covers every conversation — then debriefs you when you're back.</p>
      ${away ? `
        <div class="away-banner" style="margin-bottom:12px"><span class="pulse"></span><b>Active</b><span style="color:var(--text-2)">since ${new Date(session.startedAt).toLocaleString()}</span></div>
        <div class="grid stats" style="grid-template-columns:repeat(3,1fr)">
          <div class="card stat" style="padding:12px"><div class="label">DMs</div><div class="value" style="font-size:22px">${session.dmsHandled}</div></div>
          <div class="card stat" style="padding:12px"><div class="label">Leads</div><div class="value" style="font-size:22px">${Object.keys(session.leads || {}).length}</div></div>
          <div class="card stat" style="padding:12px"><div class="label">Escalated</div><div class="value" style="font-size:22px">${Object.values(session.leads || {}).filter((l) => l.escalated).length}</div></div>
        </div>
        <button class="btn primary" id="away-end" style="margin-top:12px;width:100%;justify-content:center">I'm back — end away mode</button>`
      : `<button class="btn" id="away-start" style="width:100%;justify-content:center"><svg><use href="#i-moon"/></svg>Turn on away mode</button>`}`;
    const endBtn = $("#away-end");
    if (endBtn) endBtn.onclick = async () => { state.lastDebrief = await post(`/away/${state.clientId}/end`); toast("Welcome back — here's your debrief"); refreshAway(); renderAwayCard(); renderDebrief(); };
    const startBtn = $("#away-start");
    if (startBtn) startBtn.onclick = async () => { await post(`/away/${state.clientId}/start`); toast("Away mode on"); refreshAway(); renderAwayCard(); };
    renderDebrief();
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

function renderDebrief() {
  const el = $("#debrief-card"); if (!el) return;
  const d = state.lastDebrief;
  el.innerHTML = d ? `
    <div class="card debrief">
      <h3 style="font-size:14px;font-weight:700">Return summary</h3>
      <div style="display:flex;gap:14px;margin-top:10px;flex-wrap:wrap;font-family:var(--mono);font-size:12.5px;color:var(--text-2)">
        <span><b style="color:var(--text)">${d.dmsHandled}</b> DMs</span>
        <span><b style="color:var(--text)">${d.leadsTouched}</b> leads</span>
        <span><b style="color:var(--green)">${d.qualified}</b> qualified</span>
        <span><b style="color:var(--violet-2)">${d.booked}</b> booked</span>
        <span><b style="color:var(--amber)">${d.escalated}</b> need you</span>
      </div>
      <div class="summary">${esc(d.summary)}</div>
      ${(d.leads || []).map((l) => `<div class="lead-row">
        <span class="chip ${l.escalated ? "red" : l.booked ? "green" : "violet"}">${l.booked ? "booked" : l.escalated ? "needs you" : STAGE_LABEL[l.stage] || l.stage || "active"}</span>
        <b>${esc(l.name || `lead ${String(l.subscriberId).slice(-5)}`)}</b>
        <span style="color:var(--text-3)">${l.messagesHandled} msgs</span>
        <span style="color:var(--text-2);margin-left:auto">${esc(l.nextAction)}</span>
      </div>`).join("")}
    </div>` : "";
}

/* ══ FOLLOW-UPS ══ */
pages.followups = () => {
  view.innerHTML = `<div class="page-sub">Ghosted leads get a 3-step recovery sequence. Unclicked links get nudged. Nothing slips.</div><div id="fu"></div>`;
  every(15000, renderFollowUps);
};

async function renderFollowUps() {
  const el = $("#fu"); if (!el) return;
  try {
    const [board, links] = await Promise.all([get(`/follow-ups/${state.clientId}`), get(`/links/${state.clientId}`)]);
    el.innerHTML = `
      <div class="card" style="display:flex;align-items:center;gap:14px;margin-bottom:14px;flex-wrap:wrap">
        <div>
          <b>Auto follow-ups</b>
          <div style="color:var(--text-2);font-size:12.5px">24h ghosted check-in → 48h value drop → 72h final touch. Plus no-click link nudges.</div>
        </div>
        <button class="btn ${board.auto ? "good" : ""}" id="fu-toggle" style="margin-left:auto">${board.auto ? "ON — recovering leads" : "Turn on"}</button>
      </div>
      <div class="grid two-col" style="align-items:start">
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:10px">Ghosted leads (24h+ silent)</h3>
          ${!board.supabase ? `<div class="empty">Connect Supabase to track ghosted leads.</div>` :
            board.ghosted.length ? board.ghosted.map((g) => `
            <div class="lead-row">
              <b>${esc(g.igName || `lead ${String(g.subscriberId).slice(-5)}`)}</b>
              ${g.stage ? `<span class="chip violet">${STAGE_LABEL[g.stage] || g.stage}</span>` : ""}
              <span style="color:var(--text-3);font-size:12px">${g.messageCount} msgs · silent ${ago(g.lastMessageAt)}</span>
              <button class="btn sm" style="margin-left:auto" data-fu="${esc(g.subscriberId)}">Send follow-up now</button>
            </div>`).join("") : `<div class="empty"><b>Nobody's ghosting</b>Every active lead is responding.</div>`}
          <h3 style="font-size:14px;font-weight:700;margin:18px 0 10px">Recent follow-ups</h3>
          ${(board.followUps || []).length ? board.followUps.slice(0, 15).map((f) => `
            <div class="lead-row">
              <span class="chip ${f.status === "sent" ? "green" : f.status === "pending" ? "amber" : ""}">${esc(f.status)} #${f.follow_up_number}</span>
              <span style="color:var(--text-2);font-size:12.5px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">"${esc(f.message || "")}"</span>
              <span style="color:var(--text-3);font-size:11px;font-family:var(--mono)">${ago(f.sent_at || f.scheduled_at)}</span>
            </div>`).join("") : `<div class="empty">No follow-ups yet.</div>`}
        </div>
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:4px">The invisible leak</h3>
          <p style="color:var(--text-2);font-size:12.5px;margin-bottom:12px">Links sent vs actually clicked. Unclicked 6h+ leads get auto-nudged when follow-ups are on.</p>
          <div class="grid stats" style="grid-template-columns:repeat(3,1fr)">
            <div class="card stat" style="padding:12px"><div class="label">Sent</div><div class="value" style="font-size:22px">${links.sent}</div></div>
            <div class="card stat" style="padding:12px"><div class="label">Clicked</div><div class="value" style="font-size:22px;color:var(--green)">${links.clicked}</div></div>
            <div class="card stat" style="padding:12px"><div class="label">Rate</div><div class="value" style="font-size:22px">${links.clickRate}%</div></div>
          </div>
          <h3 style="font-size:13px;font-weight:700;margin:16px 0 8px;color:var(--red)">Leaking now (${links.leaking.length})</h3>
          ${links.leaking.length ? links.leaking.slice(0, 10).map((l) => `
            <div class="lead-row">
              <b>lead ${String(l.subscriberId).slice(-5)}</b>
              <span class="chip red">no click</span>
              <span style="color:var(--text-3);font-size:12px">${esc(l.label)} · sent ${ago(l.createdAt)} ago</span>
              ${l.nudgedAt ? `<span class="chip amber">nudged</span>` : ""}
            </div>`).join("") : `<div class="empty">No leaks — every link is getting clicked.</div>`}
          <h3 style="font-size:13px;font-weight:700;margin:16px 0 8px">Recent links</h3>
          ${links.links.slice(0, 8).map((l) => `
            <div class="lead-row">
              <span class="chip ${l.clickedAt ? "green" : "amber"}">${l.clickedAt ? "clicked" : "waiting"}</span>
              <span style="color:var(--text-2);font-size:12.5px">${esc(l.label)} → lead ${String(l.subscriberId).slice(-5)}</span>
              <span style="color:var(--text-3);font-size:11px;font-family:var(--mono);margin-left:auto">${ago(l.createdAt)}</span>
            </div>`).join("") || `<div class="empty">No tracked links yet — they're created automatically when the bot sends a booking link.</div>`}
        </div>
      </div>`;
    $("#fu-toggle").onclick = async () => { await post(`/follow-ups/${state.clientId}/auto`, { enabled: !board.auto }); toast(board.auto ? "Auto follow-ups off" : "Auto follow-ups on — the sequence is live"); renderFollowUps(); };
    $$("[data-fu]", el).forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { const r = await post(`/follow-ups/${state.clientId}/${b.dataset.fu}/send`); toast(`Sent: "${r.message}"`); renderFollowUps(); }
      catch (e) { toast("Send failed — check Instagram credentials", false); b.disabled = false; }
    });
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ══ VOICE STUDIO ══ */
pages.voice = () => {
  view.innerHTML = `<div class="page-sub">Type a message — the lead hears it in your voice. With real-world background sound if you want it.</div><div id="vs"></div>`;
  renderVoiceStudio();
};

async function renderVoiceStudio() {
  const el = $("#vs"); if (!el) return;
  try {
    const [cfg, prof] = await Promise.all([get(`/clients/${state.clientId}/config`), get(`/voice-profile/${state.clientId}`)]);
    const hasVoice = !!cfg.voice?.elevenLabsVoiceId;
    el.innerHTML = `
      <div class="grid two-col" style="align-items:start">
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;display:flex;align-items:center;gap:8px"><svg><use href="#i-mic"/></svg>Voice note studio</h3>
          ${hasVoice ? `
            <p style="color:var(--text-2);font-size:12.5px;margin:4px 0 10px">Cloned voice connected. Generate a preview here, or send voice notes straight from any inbox thread.</p>
            <label class="f">Message</label>
            <textarea id="vn-text" placeholder="hey just heard your last message and I had to send you this real quick...">hey I heard what you said about staying consistent and honestly that's exactly what I help people fix</textarea>
            <label class="f">Background ambience</label>
            <select class="input" id="vn-amb">
              <option value="none">Studio clean — no background</option>
              <option value="cafe">Café — chatter and espresso</option>
              <option value="gym">Gym — weights and music thump</option>
              <option value="car">Car — road noise</option>
              <option value="street">Street — city ambience</option>
            </select>
            <button class="btn primary" id="vn-gen" style="margin-top:14px;width:100%;justify-content:center"><svg><use href="#i-mic"/></svg>Generate voice note</button>
            <div id="vn-player" style="margin-top:12px"></div>`
          : `<div class="empty"><b>No cloned voice yet</b>Add an ElevenLabs voice id to this client's config (voice.elevenLabsVoiceId) and reload. 2-3 minutes of clean audio is enough to clone.</div>`}
        </div>
        <div class="card">
          <h3 style="font-size:14px;font-weight:700">Creator voice profile</h3>
          <p style="color:var(--text-2);font-size:12.5px;margin:4px 0 10px">The AI learns exactly how you type — signature phrases, slang, emoji style — and injects it into every reply.</p>
          ${prof.profile ? `
            <div class="chips" style="margin-bottom:8px"><span class="chip green">analyzed ${ago(prof.profile.analyzedAt)} ago</span><span class="chip">${prof.profile.sampleCount} samples</span><span class="chip violet">emoji: ${esc(prof.profile.emojiStyle)}</span></div>
            <div class="pb-item"><div class="k">Voice</div><div class="v">${esc(prof.profile.notes)}</div></div>
            ${prof.profile.phrases?.length ? `<div class="pb-item"><div class="k">Signature phrases</div><div class="v">${prof.profile.phrases.map((p) => `"${esc(p)}"`).join(" · ")}</div></div>` : ""}
            ${prof.profile.slang?.length ? `<div class="pb-item"><div class="k">Slang</div><div class="v">${prof.profile.slang.map(esc).join(", ")}</div></div>` : ""}`
          : `<div class="empty" style="padding:20px">Not analyzed yet.</div>`}
          <label class="f">Paste 10-30 real DMs you've sent (one per line) — or leave empty to use your manual replies from Supabase</label>
          <textarea id="vp-samples" placeholder="yo appreciate you bro 🙏\nnah that's not it. the real issue is consistency\nlet's get you locked in fr"></textarea>
          <button class="btn" id="vp-analyze" style="margin-top:10px">${prof.profile ? "Re-analyze" : "Analyze my style"}</button>
        </div>
      </div>`;
    const gen = $("#vn-gen");
    if (gen) gen.onclick = async () => {
      gen.disabled = true; gen.innerHTML = "generating…";
      try {
        const r = await post(`/voice/${state.clientId}/preview`, { text: $("#vn-text").value.trim(), ambience: $("#vn-amb").value });
        $("#vn-player").innerHTML = `<audio controls autoplay src="${esc(r.url)}" style="width:100%"></audio>`;
        toast("Voice note ready");
      } catch (e) { toast(e.message.replace(/^\d+\s*/, "") || "Generation failed", false); }
      gen.disabled = false; gen.innerHTML = `<svg><use href="#i-mic"/></svg>Generate voice note`;
    };
    $("#vp-analyze").onclick = async () => {
      const b = $("#vp-analyze"); b.disabled = true; b.textContent = "analyzing…";
      try { await post(`/voice-profile/${state.clientId}/analyze`, { samples: $("#vp-samples").value }); toast("Voice profile learned — every AI reply now sounds like you"); renderVoiceStudio(); }
      catch (e) { toast(e.message.replace(/^\d+\s*/, "").slice(0, 80) || "Analysis failed", false); b.disabled = false; b.textContent = "Analyze my style"; }
    };
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ══ AUTOMATIONS ══ */
pages.automations = () => {
  view.innerHTML = `<div class="page-sub">Comment a keyword on your post → instant DM. The first touchpoint, automated.</div><div id="auto"></div>`;
  renderAutomations();
};

async function renderAutomations() {
  const el = $("#auto"); if (!el) return;
  try {
    const { triggers } = await get(`/comment-triggers/${state.clientId}`);
    el.innerHTML = `
      <div class="card">
        <h3 style="font-size:14px;font-weight:700;margin-bottom:4px">Comment triggers</h3>
        <p style="color:var(--text-2);font-size:12.5px;margin-bottom:14px">When someone comments a keyword on any post or reel, they instantly get your DM. Requires the <b>comments</b> webhook field subscribed in your Meta app.</p>
        <div id="trig-rows">
          ${triggers.map((t, i) => trigRow(t, i)).join("")}
        </div>
        <div style="display:flex;gap:8px;margin-top:12px">
          <button class="btn sm ghost" id="trig-add">+ trigger</button>
          <button class="btn primary sm" id="trig-save" style="margin-left:auto">Save automations</button>
        </div>
      </div>
      <div class="card" style="margin-top:14px">
        <h3 style="font-size:14px;font-weight:700;margin-bottom:8px">Also always on</h3>
        <div class="pb-item"><div class="k">Story replies</div><div class="v">Tagged with "replied to your story" context automatically — the AI knows what triggered the DM.</div></div>
        <div class="pb-item"><div class="k">Trigger keywords in DMs</div><div class="v">${(await get(`/clients/${state.clientId}/config`)).triggerKeywords?.map((k) => `"${esc(k)}"`).join(", ") || "None set — AI engages every DM"}</div></div>
        <div class="pb-item"><div class="k">Contact capture</div><div class="v">Emails and phone numbers in messages get pinned to the lead automatically.</div></div>
        <div class="pb-item"><div class="k">Tracked booking links</div><div class="v">Every booking link is wrapped and click-tracked. Unclicked links feed the follow-up engine.</div></div>
      </div>`;
    const bindRow = () => $$(".trig-rm").forEach((b) => b.onclick = () => b.closest(".variant-row").remove());
    bindRow();
    $("#trig-add").onclick = () => { $("#trig-rows").insertAdjacentHTML("beforeend", trigRow({ keyword: "", reply: "" })); bindRow(); };
    $("#trig-save").onclick = async () => {
      const rows = $$("#trig-rows .variant-row").map((r) => ({ keyword: r.querySelector(".trig-kw").value, reply: r.querySelector(".trig-reply").value }));
      await post(`/comment-triggers/${state.clientId}`, { triggers: rows });
      toast("Automations saved and live");
      renderAutomations();
    };
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

function trigRow(t) {
  return `<div class="variant-row">
    <input type="text" class="trig-kw" placeholder='Keyword e.g. "PDF"' value="${esc(t.keyword || "")}" />
    <textarea class="trig-reply" placeholder="The DM they get instantly, e.g. 'yo here's that guide I mentioned: ...'" style="min-height:46px">${esc(t.reply || "")}</textarea>
    <button class="btn sm ghost trig-rm">×</button>
  </div>`;
}

/* ══ PLAYGROUND ══ */
pages.playground = () => {
  const sid = `dash_${Math.random().toString(36).slice(2, 10)}`;
  state.playSession = sid;
  view.innerHTML = `
    
    <div class="page-sub">Talk to your own AI setter as if you were a lead. Test the playbook before real leads do.</div>
    <div class="card thread" style="height:calc(100vh - 210px);min-height:420px">
      <div class="msgs" id="play-msgs"><div class="empty"><b>Say hi as a lead</b>The bot replies with the real playbook, real phases, real rules.</div></div>
      <div id="play-sugs" style="padding:0 18px"></div>
      <div class="composer">
        <div class="composer-row">
          <input type="text" id="play-text" placeholder="hey I saw your content and I need help with..." />
          <button class="btn primary sm" id="play-send"><svg><use href="#i-send"/></svg>Send</button>
          <button class="btn sm ghost" id="play-reset" title="Start over"><svg><use href="#i-refresh"/></svg></button>
        </div>
      </div>
    </div>`;
  const msgsEl = $("#play-msgs");
  const addMsg = (role, text) => {
    if (msgsEl.querySelector(".empty")) msgsEl.innerHTML = "";
    msgsEl.insertAdjacentHTML("beforeend", `<div class="msg ${role}">${esc(text)}</div>`);
    msgsEl.scrollTop = msgsEl.scrollHeight;
  };
  const sendPlay = async (text) => {
    if (!text.trim()) return;
    addMsg("user", text);
    $("#play-text").value = "";
    $("#play-sugs").innerHTML = "";
    msgsEl.insertAdjacentHTML("beforeend", `<div class="msg assistant" id="play-typing" style="opacity:.6">…</div>`);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    try {
      const r = await post(`/demo/${state.clientId}`, { session_id: state.playSession, message: text });
      $("#play-typing")?.remove();
      for (const part of r.messages || []) addMsg("assistant", part);
      if (r.booking_url) addMsg("assistant", `🔗 ${r.booking_url}`);
      if (r.suggestions?.length) {
        $("#play-sugs").innerHTML = r.suggestions.map((s) => `<span class="chip filter-chip" style="margin:0 6px 8px 0;cursor:pointer" data-qs="${esc(s)}">${esc(s)}</span>`).join("");
        $$("[data-qs]").forEach((c) => c.onclick = () => sendPlay(c.dataset.qs));
      }
    } catch { $("#play-typing")?.remove(); addMsg("assistant", "(something glitched — try again)"); }
  };
  $("#play-send").onclick = () => sendPlay($("#play-text").value);
  $("#play-text").onkeydown = (e) => { if (e.key === "Enter") sendPlay($("#play-text").value); };
  $("#play-reset").onclick = () => pages.playground();
};

/* ══ PLAYBOOK ══ */
pages.playbook = () => {
  view.innerHTML = `<div class="page-sub">Exactly how your AI sells — its DNA, rules, and offers.</div><div id="pb"></div>`;
  renderPlaybook();
};

async function renderPlaybook() {
  const el = $("#pb"); if (!el) return;
  // Toast after returning from the Instagram OAuth flow
  const connectedUser = new URLSearchParams(location.hash.split("?")[1] || "").get("connected");
  if (connectedUser) { toast(`@${connectedUser} connected — the AI is live on this account`); location.hash = "#/playbook"; }
  try {
    const [c, ig] = await Promise.all([
      get(`/clients/${state.clientId}/config`),
      get(`/instagram/status/${state.clientId}`).catch(() => null),
    ]);
    const key = localStorage.getItem("dash_key");
    const connectUrl = `/connect/${state.clientId}${key ? `?key=${encodeURIComponent(key)}` : ""}`;
    el.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:14px;align-items:center;flex-wrap:wrap">
        ${ig?.connected && ig.method === "oauth"
          ? `<span class="chip green">@${esc(ig.username || "instagram")} connected · token auto-renews</span><a class="btn sm ghost" href="${connectUrl}" target="_blank">Reconnect</a>`
          : ig?.connected
          ? `<span class="chip blue">Instagram connected (manual token)</span><a class="btn sm" href="${connectUrl}" target="_blank">Switch to 1-click login</a>`
          : `<a class="btn primary sm" href="${connectUrl}" target="_blank">Connect Instagram</a>${ig && !ig.configured ? `<span class="chip amber">needs META_APP_ID + META_APP_SECRET — the button explains</span>` : `<span class="chip">log in once — no token copy-pasting</span>`}`}
        ${(c.triggerKeywords || []).map((k) => `<span class="chip violet">trigger: ${esc(k)}</span>`).join("")}
        ${c.voice ? `<span class="chip pink">voice cloning on</span>` : ""}
        <button class="btn sm ghost" id="pb-reload" style="margin-left:auto"><svg><use href="#i-refresh"/></svg>Reload config</button>
      </div>
      <div class="grid two-col" style="align-items:start">
        <div class="grid">
          <div class="card pb-section">
            <h3>Voice profile</h3>
            <div style="font-size:13.5px;line-height:1.6">${esc(c.personality)}</div>
            ${c.audience ? `<div class="pb-item"><div class="k">Who they help</div><div class="v">${esc(c.audience)}</div></div>` : ""}
          </div>
          ${(c.hardRules || []).length ? `<div class="card pb-section"><h3>Hard rules — never broken</h3>${c.hardRules.map((r) => `<div class="hard-rule"><svg style="color:var(--red)"><use href="#i-alert"/></svg>${esc(r)}</div>`).join("")}</div>` : ""}
          ${(c.qualification || []).length ? `<div class="card pb-section"><h3>Qualification rules</h3>${c.qualification.map((q) => `<div class="pb-item">${esc(q)}</div>`).join("")}</div>` : ""}
          ${Object.keys(c.objections || {}).length ? `<div class="card pb-section"><h3>Objection scripts</h3>${Object.entries(c.objections).map(([k, v]) => `<div class="pb-item"><div class="k">"${esc(k)}"</div><div class="v">→ ${esc(v)}</div></div>`).join("")}</div>` : ""}
        </div>
        <div class="grid">
          ${(c.offers || []).map((o) => `<div class="card pb-section"><h3>Offer</h3>
            <div style="display:flex;align-items:center;gap:8px"><b style="font-size:15px">${esc(o.name)}</b>${o.price ? `<span class="chip violet">${esc(o.price)}</span>` : ""}</div>
            <div style="color:var(--text-2);font-size:13px;margin-top:6px">${esc(o.description)}</div>
            ${(o.sellingPoints || []).map((p) => `<div class="pb-item">✦ ${esc(p)}</div>`).join("")}
          </div>`).join("")}
          ${(c.socialProof || []).length ? `<div class="card pb-section"><h3>Social proof</h3>${c.socialProof.map((s) => `<div class="pb-item">"${esc(s)}"</div>`).join("")}</div>` : ""}
          ${c.links ? `<div class="card pb-section"><h3>Links the system sends</h3>${Object.entries(c.links).filter(([, v]) => v).map(([k, v]) => `<div class="pb-item"><div class="k">${esc(k)}</div><div class="v">${esc(v.url)} — ${esc(v.description)}</div></div>`).join("")}</div>` : ""}
        </div>
      </div>`;
    $("#pb-reload").onclick = async () => { await post(`/reload/${state.clientId}`); toast("Config reloaded from disk"); renderPlaybook(); };
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

/* ══ RESEARCH ══ */
pages.research = () => {
  view.innerHTML = `
    
    <div class="page-sub">The autoresearcher studies every conversation and feeds what works back into the AI's prompts.</div>
    <div style="display:flex;gap:8px;margin-bottom:14px">
      <button class="btn primary" id="res-run"><svg><use href="#i-bolt"/></svg>Run analysis now</button>
    </div>
    <div class="card"><pre class="report" id="res-report">loading…</pre></div>`;
  renderResearch();
  $("#res-run").onclick = async () => {
    const b = $("#res-run"); b.disabled = true; b.innerHTML = "analyzing…";
    try { await post("/research/run"); toast("Analysis complete — prompts updated"); } catch { toast("Analysis failed (needs conversation data)", false); }
    b.disabled = false; b.innerHTML = `<svg><use href="#i-bolt"/></svg>Run analysis now`;
    renderResearch();
  };
};

async function renderResearch() {
  const el = $("#res-report"); if (!el) return;
  try { el.textContent = await get("/research/report"); }
  catch (e) { el.textContent = "No research data yet — run an analysis once conversations start flowing."; }
}

boot();
