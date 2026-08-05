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
};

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
  };
}
const isBooked = (c) => c.stage === "booked" || c.outcome === "booked" || !!c.bookedAt;
function displayName(c) { return c.name || `lead ${String(c.id).slice(-5)}`; }
function statusOf(c) {
  if (c.needsHuman) return { cls: "human", label: "needs human", chip: "red" };
  if (c.aiPaused === true) return { cls: "paused", label: "AI paused", chip: "amber" };
  return { cls: "ai", label: "AI active", chip: "green" };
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
  sel.innerHTML = state.clients.map((c) => `<option value="${esc(c.id)}" ${c.id === state.clientId ? "selected" : ""}>${esc(c.brand || c.name || c.id)}</option>`).join("");
  sel.onchange = () => { state.clientId = sel.value; localStorage.setItem("dash_client", sel.value); state.selected = null; refreshAway(); route(); };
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
    const { away } = await get(`/away/${state.clientId}`);
    state.away = away;
    const t = $("#away-toggle");
    t.classList.toggle("on", away);
    t.querySelector("span").textContent = away ? "Away — AI covering" : "Away mode";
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
function route() {
  clearTimers();
  const page = (location.hash.replace("#/", "") || "overview").split("?")[0];
  state.page = pages[page] ? page : "overview";
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.page === state.page));
  view.innerHTML = "";
  pages[state.page]();
}

/* ══ OVERVIEW ══ */
pages.overview = () => {
  view.innerHTML = `<div class="page-title">Overview</div><div class="page-sub">Everything your AI setter is doing right now.</div><div id="ov"></div>`;
  every(10000, renderOverview);
};

async function renderOverview() {
  const el = $("#ov"); if (!el) return;
  try {
    const [convRes, dist, escRes, awayRes] = await Promise.all([
      get(`/conversations/${state.clientId}`),
      get(`/distribution/${state.clientId}`),
      get(`/escalations/${state.clientId}`),
      get(`/away/${state.clientId}`),
    ]);
    const convos = convRes.conversations.map(norm);
    state.convos = convos; state.source = convRes.source;
    const total = convos.length;
    const booked = convos.filter(isBooked).length;
    const rate = total ? Math.round((booked / total) * 100) : 0;
    const stageCounts = Object.fromEntries(STAGES.map((s) => [s, convos.filter((c) => c.stage === s).length]));
    const max = Math.max(1, ...Object.values(stageCounts));
    const recent = [...convos].sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0)).slice(0, 6);

    el.innerHTML = `
      ${awayRes.away ? `<div class="away-banner"><span class="pulse"></span><b>Away mode active</b><span style="color:var(--text-2)">— AI is covering every conversation. ${awayRes.session?.dmsHandled ?? 0} DMs handled so far.</span></div>` : ""}
      <div class="grid stats">
        <div class="card stat"><div class="label">Leads</div><div class="value">${total}</div><div class="hint">${state.source === "supabase" ? "from Supabase" : "local store"}</div></div>
        <div class="card stat"><div class="label">Booked</div><div class="value grad">${booked}</div><div class="hint">calls on the calendar</div></div>
        <div class="card stat"><div class="label">Booking rate</div><div class="value">${rate}%</div><div class="hint">of all leads</div></div>
        <div class="card stat"><div class="label">Needs human</div><div class="value" style="${escRes.escalations.length ? "color:var(--amber)" : ""}">${escRes.escalations.length}</div><div class="hint">escalated to you</div></div>
        <div class="card stat"><div class="label">AI share</div><div class="value">${dist.percentage}%</div><div class="hint">of new leads routed to AI</div></div>
      </div>
      <div class="grid two-col">
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:12px">Conversation funnel</h3>
          ${STAGES.map((s) => `
            <div class="funnel-row">
              <span class="funnel-name">${STAGE_LABEL[s]}</span>
              <div class="funnel-bar"><div class="funnel-fill" style="width:${(stageCounts[s] / max) * 100}%"></div></div>
              <span class="funnel-count">${stageCounts[s]}</span>
            </div>`).join("")}
        </div>
        <div class="card">
          <h3 style="font-size:14px;font-weight:700;margin-bottom:12px">Latest activity</h3>
          ${recent.length ? recent.map((c) => {
            const st = statusOf(c);
            return `<div class="convo-item" style="border-radius:9px" onclick="openConvo('${esc(c.id)}')">
              <div class="avatar">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
              <div class="meta"><div class="top"><span class="name">${esc(displayName(c))}</span><span class="time">${ago(c.lastAt)}</span></div>
              <div class="chips">${c.stage ? `<span class="chip violet">${STAGE_LABEL[c.stage] || c.stage}</span>` : ""}${c.tags.slice(0, 2).map((t) => `<span class="chip ${TAG_COLOR[t] || "blue"}">${esc(t)}</span>`).join("")}</div></div>
            </div>`;
          }).join("") : `<div class="empty"><b>No conversations yet</b>They'll appear here the moment a lead DMs.</div>`}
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
    <div class="inbox">
      <div class="card convo-list">
        <div class="filters" id="filters"></div>
        <div class="convo-scroll" id="clist"></div>
      </div>
      <div class="card thread" id="thread"><div class="empty" style="margin:auto"><b>Select a conversation</b>Live DMs appear on the left.</div></div>
    </div>`;
  renderFilters();
  every(8000, renderList);
  every(5000, () => { if (state.selected) renderThread(state.selected, true); });
};

function renderFilters() {
  const filters = [["all", "All"], ["needs_human", "Needs human"], ["hot", "Hot"], ["nurture", "Nurture"], ["time_waster", "Time waster"], ["booked", "Booked"]];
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
  if (state.filter === "needs_human") list = list.filter((c) => c.needsHuman);
  else if (state.filter === "booked") list = list.filter(isBooked);
  else if (state.filter !== "all") list = list.filter((c) => c.tags.includes(state.filter));
  list = [...list].sort((a, b) => new Date(b.lastAt || 0) - new Date(a.lastAt || 0));
  el.innerHTML = list.length ? list.map((c) => {
    const st = statusOf(c);
    return `<div class="convo-item ${state.selected === c.id ? "sel" : ""}" data-id="${esc(c.id)}">
      <div class="avatar">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
      <div class="meta">
        <div class="top"><span class="name">${esc(displayName(c))}</span><span class="time">${ago(c.lastAt)}</span></div>
        <div class="chips">
          ${c.needsHuman ? `<span class="chip red">needs you</span>` : ""}
          ${c.stage ? `<span class="chip violet">${STAGE_LABEL[c.stage] || c.stage}</span>` : ""}
          ${c.tags.filter((t) => TAG_COLOR[t]).map((t) => `<span class="chip ${TAG_COLOR[t]}">${esc(t)}</span>`).join("")}
        </div>
      </div>
    </div>`;
  }).join("") : `<div class="empty"><b>Nothing here</b>No conversations match this filter.</div>`;
  $$(".convo-item", el).forEach((item) => item.onclick = () => { state.selected = item.dataset.id; renderList(); renderThread(item.dataset.id); });
}

async function renderThread(id, silent = false) {
  const el = $("#thread"); if (!el) return;
  let data;
  try { data = await get(`/conversations/${state.clientId}/${id}`); } catch { return; }
  const meta = norm(data.meta);
  const listRow = state.convos.find((c) => c.id === id) || {};
  const c = { ...listRow, ...meta, id, aiPaused: listRow.aiPaused ?? meta.aiPaused };
  const st = statusOf(c);
  const msgsEl = $(".msgs", el);
  const atBottom = msgsEl ? msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 60 : true;

  el.innerHTML = `
    <div class="thread-head">
      <div class="avatar">${initials(displayName(c))}<span class="st ${st.cls}"></span></div>
      <div>
        <div class="who">${esc(displayName(c))}</div>
        <div class="chips" style="margin-top:3px">
          <span class="chip ${st.chip}">${st.label}</span>
          ${c.stage ? `<span class="chip violet">${STAGE_LABEL[c.stage] || c.stage}</span>` : ""}
          ${c.assignment ? `<span class="chip blue">${c.assignment === "ai" ? "AI lane" : "human lane"}</span>` : ""}
          ${c.leadScore != null ? `<span class="chip">score ${c.leadScore}</span>` : ""}
        </div>
      </div>
      <div class="actions">
        <button class="btn sm danger" id="btn-takeover" title="Pause the AI and take this conversation yourself">Takeover</button>
        <button class="btn sm good" id="btn-deploy" title="Hand this conversation to the AI — it replies to any unanswered message immediately">Handover to AI</button>
      </div>
    </div>
    <div class="msgs">
      ${(data.messages || []).map((m) => `<div class="msg ${m.role === "user" ? "user" : "assistant"}">${m.manual ? `<span class="manual-tag">you replied manually</span>` : ""}${esc(m.content)}</div>`).join("") || `<div class="empty">No message history on this server yet.</div>`}
    </div>
    ${c.needsHuman ? `
      <div class="esc-panel">
        <div class="t"><svg><use href="#i-alert"/></svg>AI confidence low — ${esc(c.escalationReason || "human required")}</div>
        ${c.suggestedReply ? `<div class="sug" id="sug-text">${esc(c.suggestedReply)}</div>` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn sm" id="btn-copy"><svg><use href="#i-copy"/></svg>Copy suggestion</button>
          <button class="btn sm ghost" id="btn-regen"><svg><use href="#i-refresh"/></svg>Regenerate</button>
          <button class="btn sm good" id="btn-resolve">Resolved — resume AI</button>
          <button class="btn sm ghost" id="btn-resolve-only">Resolved — keep manual</button>
        </div>
      </div>` : ""}
    <div class="tag-editor">
      ${c.tags.map((t) => `<span class="chip ${TAG_COLOR[t] || "blue"}">${esc(t)}<button data-rm="${esc(t)}">×</button></span>`).join("")}
      <input type="text" id="tag-input" placeholder="+ add tag" />
    </div>`;

  const newMsgs = $(".msgs", el);
  if (atBottom || !silent) newMsgs.scrollTop = newMsgs.scrollHeight;

  $("#btn-takeover").onclick = async () => { await post(`/pause/${state.clientId}/${id}`); toast("You have the conversation — AI paused"); renderThread(id); renderList(); };
  $("#btn-deploy").onclick = async () => { const r = await post(`/deploy-ai/${state.clientId}/${id}`); toast(r.message || "AI deployed"); renderThread(id); renderList(); };
  const copyBtn = $("#btn-copy");
  if (copyBtn) copyBtn.onclick = () => { navigator.clipboard.writeText($("#sug-text")?.textContent || ""); toast("Suggestion copied — paste it in Instagram"); };
  const regenBtn = $("#btn-regen");
  if (regenBtn) regenBtn.onclick = async () => { regenBtn.disabled = true; try { await post(`/suggest/${state.clientId}/${id}`); toast("New suggestion drafted"); renderThread(id); } catch { toast("Couldn't draft a suggestion", false); regenBtn.disabled = false; } };
  const resolveBtn = $("#btn-resolve");
  if (resolveBtn) resolveBtn.onclick = async () => { await post(`/escalations/${state.clientId}/${id}/resolve`, { resumeAI: true }); toast("Escalation resolved — AI resumed"); renderThread(id); renderList(); refreshBadges(); };
  const resolveOnly = $("#btn-resolve-only");
  if (resolveOnly) resolveOnly.onclick = async () => { await post(`/escalations/${state.clientId}/${id}/resolve`, {}); toast("Escalation resolved"); renderThread(id); renderList(); refreshBadges(); };
  $$("[data-rm]", el).forEach((b) => b.onclick = async () => { await post(`/tags/${state.clientId}/${id}`, { remove: [b.dataset.rm] }); renderThread(id); renderList(); });
  $("#tag-input").onkeydown = async (e) => {
    if (e.key === "Enter" && e.target.value.trim()) { await post(`/tags/${state.clientId}/${id}`, { add: [e.target.value.trim()] }); e.target.value = ""; renderThread(id); renderList(); }
  };
}

/* ══ ESCALATIONS ══ */
pages.escalations = () => {
  view.innerHTML = `<div class="page-title">Escalations</div><div class="page-sub">Conversations the AI handed to you — with a drafted reply ready to send.</div><div class="grid" id="escs"></div>`;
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
          <div class="avatar">${initials(displayName(c))}<span class="st human"></span></div>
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
    <div class="page-title">A/B testing</div>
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
    <div class="page-title">Controls</div>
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

/* ══ PLAYBOOK ══ */
pages.playbook = () => {
  view.innerHTML = `<div class="page-title">Playbook</div><div class="page-sub">Exactly how your AI sells — its DNA, rules, and offers.</div><div id="pb"></div>`;
  renderPlaybook();
};

async function renderPlaybook() {
  const el = $("#pb"); if (!el) return;
  try {
    const c = await get(`/clients/${state.clientId}/config`);
    el.innerHTML = `
      <div style="display:flex;gap:8px;margin-bottom:14px;align-items:center">
        ${c.instagram?.connected ? `<span class="chip green">Instagram connected</span>` : `<span class="chip amber">Instagram not connected</span>`}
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
    <div class="page-title">Research</div>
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
