const TIMEZONE = 'Australia/Melbourne';
const STORAGE_KEY = 'core-performance-sessions';
const IMPORT_FLAG = 'core-performance-imported-v1';
const SETTINGS_KEY = 'core-performance-settings';
const PLAN_KEY = 'core-performance-plan';
const GOALS_KEY = 'core-performance-goals';
const DEFAULT_START_DATE = '2026-03-18';

let sessions = [];
let goals = [];
let settings = { startDate: DEFAULT_START_DATE, activeTemplateId: null, reminderEnabled: false, reminderTime: '19:00', completeAcknowledged: false, adaptiveDeloadStart: null, autoReportEnabled: false, lastBackupAt: null, deloadStartOverrides: {}, daySwaps: {}, daySwapLog: [] };
let PLAN = {};
let editingProgram = false;
let editorMode = 'live'; // 'live' or 'template'
let editingTemplateId = null;
function currentEditorPlan(){
  if(editorMode === 'template'){
    const t = templates.find(x=>x.id===editingTemplateId);
    if(t) return t.plan;
  }
  return PLAN;
}
// One-version link: the program on the Program tab can be tied to a template.
// While linked, editing either one updates the other.
function activeTemplate(){
  return settings.activeTemplateId ? (templates.find(x=>x.id===settings.activeTemplateId) || null) : null;
}
function setActiveTemplate(id){ settings.activeTemplateId = id || null; saveSettings(); }
function applyTemplateToPlan(t){
  PLAN = JSON.parse(JSON.stringify(t.plan));
  savePlan();
  setActiveTemplate(t.id);
  if(!editingId) resetLogForDay(plannedDayName(logState.date));
}
function syncPlanToActiveTemplate(){
  const t = activeTemplate();
  if(!t) return false;
  t.plan = JSON.parse(JSON.stringify(PLAN));
  saveTemplates();
  return true;
}
function finishEditingPlan(main){
  if(editorMode === 'template'){
    saveTemplates();
    const t = templates.find(x=>x.id===editingTemplateId);
    editorMode = 'live'; editingTemplateId = null;
    if(t && t.id === settings.activeTemplateId){
      applyTemplateToPlan(t);
      showToast('Template saved — your program matches it');
      renderProgram(main);
      return;
    }
    // Templates are separate copies, so editing one never touched the active
    // program on the Program tab. Offer to push the edit across.
    if(t && confirm(`Template "${t.name}" saved.\n\nAlso apply it to your current program (the Program tab)? This replaces your active program's days and exercises. Logged history isn't affected.`)){
      applyTemplateToPlan(t);
      showToast('Template saved and applied to your program');
      renderProgram(main);
      return;
    }
    showToast('Template updated');
    renderTemplatesScreen(main);
  } else {
    savePlan();
    editingProgram = false;
    showToast(syncPlanToActiveTemplate() ? `Program saved — template "${activeTemplate().name}" updated too` : 'Program saved');
    renderProgram(main);
  }
}
let view = 'log';
let expandedHistory = {};
let editingId = null;
let progressExercise = null;
let progressGroupKey = null;

const CANON_STOP_WORDS = new Set([
  'bb','barbell','db','dumbbell','banded','band','weighted','bw','bodyweight',
  'the','a','an','with','using','plate','loaded','machine','smith','cable',
  'conventional','rope','ez','wide','underhand','overhand','neutral','close',
  'narrow','grip','kb','kettlebell','alternating','straight','flat','bar','cuff','cuffed'
]);
function canonicalKey(name){
  const words = (name||'').toLowerCase()
    .replace(/[^a-z0-9\s]/g,' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter(w=>!CANON_STOP_WORDS.has(w))
    .map(w=>(w.length>2 && w.endsWith('s')) ? w.slice(0,-1) : w);
  return [...new Set(words)].sort().join(' ');
}
const CARDIO_EXCLUDE_KEYWORDS = [
  'treadmill','cross trainer','crosstrainer','elliptical','stair master','stairmaster',
  'stairmill','bike','spin bike','warm up','warmup','cardio','jog','cycle','cycling','stepper','spin'
];
function isCardioLikeName(name){
  const low = (name||'').toLowerCase();
  return CARDIO_EXCLUDE_KEYWORDS.some(k=>low.includes(k));
}
function groupedExerciseOptions(){
  const groupNameCounts = {};
  function addName(name){
    if(isCardioLikeName(name)) return;
    const key = canonicalKey(name);
    if(!key) return;
    groupNameCounts[key] = groupNameCounts[key] || {};
    groupNameCounts[key][name] = (groupNameCounts[key][name]||0) + 1;
  }
  Object.values(PLAN).forEach(d=>{ (d.exercises||[]).forEach(e=>addName(e.name)); });
  sessions.forEach(s=>(s.exercises||[]).forEach(e=>addName(e.name)));
  const options = Object.keys(groupNameCounts).map(key=>{
    const counts = groupNameCounts[key];
    const bestName = Object.keys(counts).sort((a,b)=>counts[b]-counts[a])[0];
    const total = Object.values(counts).reduce((a,c)=>a+c,0);
    return { key, label: bestName, count: total };
  });
  options.sort((a,b)=>a.label.localeCompare(b.label));
  return options;
}

function loadPlan(){
  try{
    const raw = localStorage.getItem(PLAN_KEY);
    if(raw){ PLAN = JSON.parse(raw); return; }
  }catch(e){}
  PLAN = JSON.parse(JSON.stringify(DEFAULT_PLAN));
}
function savePlan(){
  try{ localStorage.setItem(PLAN_KEY, JSON.stringify(PLAN)); }catch(e){ showToast("Couldn't save program"); }
}

function loadGoals(){
  try{
    const raw = localStorage.getItem(GOALS_KEY);
    if(raw) goals = JSON.parse(raw);
  }catch(e){ goals = []; }
}
function saveGoals(){
  try{ localStorage.setItem(GOALS_KEY, JSON.stringify(goals)); }catch(e){ showToast("Couldn't save goal"); }
}

function loadSettings(){
  try{
    const raw = localStorage.getItem(SETTINGS_KEY);
    if(raw) settings = { ...settings, ...JSON.parse(raw) };
    else saveSettings();
  }catch(e){}
}
function saveSettings(){
  try{ localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }catch(e){}
}
function isDateInAdaptiveDeloadWeek(dateISO){
  if(!settings.adaptiveDeloadStart) return false;
  const end = addDaysISO(settings.adaptiveDeloadStart, 6);
  return dateISO >= settings.adaptiveDeloadStart && dateISO <= end;
}
function getWeekAndPhase(){
  return getPhaseForDate(todayISO());
}
function renderHeader(){
  const { week, phase } = getWeekAndPhase();
  const phaseline = document.getElementById('phaseline');
  const isComplete = phase === 'Complete';
  phaseline.innerHTML = `
    <div><div class="eyebrow">Week</div><div class="week">${isComplete ? `${week} · Done` : `${Math.min(week,12)} / 12`}</div></div>
    ${isComplete
      ? `<button id="phaseBadgeBtn" class="phase complete" style="border:none;cursor:pointer;">${phase} &#9998;</button>`
      : `<div class="phase ${phase.toLowerCase()}">${phase}</div>`}
  `;
  const plates = document.getElementById('plates');
  plates.innerHTML = '';
  const deloadWeeks = [4,8];
  for(let i=1;i<=12;i++){
    let cls = 'plate';
    if(i <= week) cls += ' done';
    if(deloadWeeks.includes(i)) cls += ' deload-mark';
    if(i === Math.min(week,12) && phase !== 'Complete') cls += ' current';
    plates.innerHTML += `<div class="${cls}"></div>`;
  }
  const badgeBtn = document.getElementById('phaseBadgeBtn');
  if(badgeBtn) badgeBtn.onclick = ()=>openCompleteOverlay(week);

  if(isComplete && !settings.completeAcknowledged){
    if(settings.autoReportEnabled){
      showBlockReportPopup(()=>openCompleteOverlay(week));
    } else {
      openCompleteOverlay(week);
    }
  }
}

function ensureBlockReportOverlay(){
  let ov = document.getElementById('blockReportOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'blockReportOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);display:none;align-items:flex-end;justify-content:center;z-index:210;';
  document.body.appendChild(ov);
  return ov;
}
function showBlockReportPopup(onAcknowledge){
  const ov = ensureBlockReportOverlay();
  const range = { from: settings.startDate, to: todayISO() };
  const r = computeReport(range.from, range.to);
  ov.innerHTML = `<div style="background:var(--surface);border-radius:16px 16px 0 0;padding:20px 18px 24px;width:100%;max-width:520px;max-height:88vh;overflow-y:auto;">
    <div style="font-family:var(--font-display);font-weight:700;font-size:17px;margin-bottom:4px;">🏁 Block complete</div>
    <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">${formatAU(range.from)} → ${formatAU(range.to)} — here's how it went.</div>
    <div style="display:flex;gap:10px;margin-bottom:14px;">
      <button id="blockReportEmailBtn" class="pill" style="flex:1;padding:11px;">&#128231; Email</button>
      <button id="blockReportPdfBtn" class="pill" style="flex:1;padding:11px;">&#128196; Export PDF</button>
    </div>
    ${buildReportSectionsHtml(r)}
    <button id="blockReportAckBtn" style="width:100%;padding:13px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:14px;margin-top:16px;">Got it, continue</button>
  </div>`;
  document.getElementById('blockReportEmailBtn').onclick = ()=>emailReport(r);
  document.getElementById('blockReportPdfBtn').onclick = async ()=>{
    const btn = document.getElementById('blockReportPdfBtn');
    btn.textContent = 'Generating…'; btn.disabled = true;
    await exportReportPDF(r);
    btn.textContent = '📄 Export PDF'; btn.disabled = false;
  };
  document.getElementById('blockReportAckBtn').onclick = ()=>{
    ov.style.display = 'none';
    onAcknowledge();
  };
  ov.style.display = 'flex';
}
function openCompleteOverlay(week){
  document.getElementById('completeOverlaySubtext').textContent =
    `You're on week ${week} — past the end of your 12-week block. Worth reviewing your program before starting the next one.`;
  document.getElementById('newBlockDateInput').value = todayISO();
  const tsel = document.getElementById('newBlockTemplateSelect');
  tsel.innerHTML = `<option value="">Keep current program</option>` +
    [...templates].sort((a,b)=>b.createdDate.localeCompare(a.createdDate))
      .map(t=>`<option value="${escapeAttr(t.id)}">Template: ${escapeHtml(t.name)}</option>`).join('');
  document.getElementById('completeOverlay').classList.add('show');
}

function todayISO(){
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
  const y = parts.find(p=>p.type==='year').value, m = parts.find(p=>p.type==='month').value, d = parts.find(p=>p.type==='day').value;
  return `${y}-${m}-${d}`;
}
function todayDayName(){ return new Intl.DateTimeFormat('en-AU', { timeZone: TIMEZONE, weekday:'long' }).format(new Date()); }
function formatAU(iso){ if(!iso) return ''; const [y,m,d]=iso.split('-'); return `${d}/${m}/${y}`; }
function uid(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36); }

function loadData(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(raw) sessions = JSON.parse(raw);
  }catch(e){ sessions = []; }
  const existingDates = new Set(sessions.map(s=>s.date));
  const toAdd = (window.HISTORICAL_SESSIONS||[]).filter(s=>!existingDates.has(s.date));
  if(toAdd.length > 0){
    sessions = [...sessions, ...toAdd];
    saveData();
    showToast(`Restored ${toAdd.length} past session${toAdd.length!==1?'s':''}`);
  }
  try{ localStorage.setItem(IMPORT_FLAG, 'true'); }catch(e){}
}
function saveData(){
  try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions)); }catch(e){ showToast("Couldn't save — storage full?"); }
}

function showToast(msg, durationMs){
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), durationMs || 1800);
}

// Reads the leading set count off a target string like '3x8-10' or
// '3-4x4-6' (lower bound for a range) so the Log view can start with that
// many empty set rows already there, instead of an empty list every time.
function initialSetCountForTarget(target){
  if(!target) return 0;
  const m = /^(\d+)(?:[–-]\d+)?\s*x/i.exec(target.trim());
  if(!m) return 0;
  return parseInt(m[1], 10);
}
function emptyExercisesFor(dayKey){
  const day = PLAN[dayKey];
  if(!day || day.type !== 'lift') return [];
  return (day.exercises||[]).map(e => {
    const setCount = initialSetCountForTarget(e.target);
    const sets = [];
    for(let i=0; i<setCount; i++) sets.push({ id: uid(), weight:'', reps:'', rir:'', note:'' });
    return { id: uid(), name: e.name, originalName: e.name, target: e.target, hero: !!e.hero, custom:false, sets };
  });
}

// ---------- Log state ----------
let logState = {
  date: todayISO(),
  dayKey: todayDayName(),
  exercises: [],
  cardio: { active:false, type:'Run', distance:'', time:'', note:'' },
  warmup: '',
  note: '',
  duration: '',
};
function resetLogForDay(dayKey){
  const day = PLAN[dayKey];
  logState.dayKey = dayKey;
  logState.dayOverride = false; // set true only when the Day dropdown is changed by hand
  if(day && day.type === 'lift'){
    logState.exercises = emptyExercisesFor(dayKey);
    logState.cardio = { active:false, type:'Run', distance:'', time:'', note:'' };
  } else if(day && day.type === 'cardio'){
    logState.exercises = [];
    logState.cardio = { active:true, type:'Run', distance:'', time:'', note:'' };
  } else {
    logState.exercises = [];
    logState.cardio = { active:true, type:'Walk', distance:'', time:'', note:'' };
  }
}
// NOTE: not called here — PLAN is still {} at this point in script load
// (loadPlan() hasn't run yet), so this used to always fall through to the
// rest/cardio branch and leave logState.exercises empty. It's called once
// PLAN is actually loaded, near the bottom of this file.
let dismissedLoggedNotice = {};

const DRAFT_KEY = 'core-performance-draft';
// Copies whatever is actually showing in the set inputs back into logState.
// Normally each keystroke's `input` event does this, but iOS autocorrect /
// QuickType suggestions / keyboard-dismiss can change a field's value without
// a (usable) input event, leaving logState with a blank — which then saved as
// "–" reps. Reading the DOM directly at save time makes that impossible.
function flushSetInputsToState(){
  const main = document.getElementById('mainContent');
  if(!main || view !== 'log') return;
  main.querySelectorAll('.setrow').forEach(row=>{
    const ex = logState.exercises.find(x=>x.id===row.dataset.exId);
    const st = ex && ex.sets.find(x=>x.id===row.dataset.setId);
    if(!st) return;
    row.querySelectorAll('.set-field').forEach(f=>{
      if(f.dataset.field && st[f.dataset.field] !== f.value) st[f.dataset.field] = f.value;
    });
  });
}
function saveDraft(){
  flushSetInputsToState();
  try{ localStorage.setItem(DRAFT_KEY, JSON.stringify({ logState, editingId })); }catch(e){}
}
let draftSaveDebounceTimer = null;
function debouncedSaveDraft(){
  if(view !== 'log') return;
  clearTimeout(draftSaveDebounceTimer);
  draftSaveDebounceTimer = setTimeout(saveDraft, 400);
}
function loadDraft(){
  try{
    const raw = localStorage.getItem(DRAFT_KEY);
    if(!raw) return;
    const parsed = JSON.parse(raw);
    if(!parsed || !parsed.logState || !parsed.logState.date) return;
    const ls = parsed.logState;
    const draftHasData = (ls.exercises||[]).some(ex=>(ex.sets||[]).some(s=>s.weight||s.reps||s.note))
      || !!ls.warmup || !!ls.note
      || (ls.cardio && ls.cardio.active && (ls.cardio.distance||ls.cardio.time||ls.cardio.note));
    const isToday = ls.date === todayISO();
    // A draft from today always restores (even empty — could just be an
    // in-progress reload). A draft from a past day only restores if it has
    // genuine unfinished data worth keeping; an empty stale draft would
    // otherwise silently override today's correct default date.
    if(isToday || draftHasData){
      logState = ls;
      editingId = parsed.editingId || null;
    }
  }catch(e){}
}
function clearDraft(){
  try{ localStorage.removeItem(DRAFT_KEY); }catch(e){}
}
setInterval(()=>{ if(view === 'log') saveDraft(); }, 3000);
window.addEventListener('pagehide', ()=>{ if(view === 'log') saveDraft(); });
window.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'hidden' && view === 'log') saveDraft(); });

// If the app is left open/backgrounded across midnight, several "today"
// defaults were only ever set once at load and would otherwise stay stuck on
// the old day. On resume, refresh anything still sitting on the stale date —
// but never touch a date the user deliberately navigated to, or a session
// they're mid-edit on.
let lastKnownToday = todayISO();
function refreshForNewDayIfNeeded(silent){
  const now = todayISO();
  if(now === lastKnownToday) return false;
  const oldToday = lastKnownToday;
  lastKnownToday = now;
  if(!editingId && logState.date === oldToday){
    logState.date = now;
    resetLogForDay(plannedDayName(now));
  }
  if(checkinDate === oldToday) checkinDate = now;
  if(cycleState.date === oldToday) cycleState.date = now;
  if(measureDraft && measureDraft.date === oldToday) measureDraft.date = now;
  if(calendarCursor === ymOf(oldToday)) calendarCursor = ymOf(now);
  if(!silent) renderAll();
  return true;
}
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') refreshForNewDayIfNeeded(); });
window.addEventListener('focus', refreshForNewDayIfNeeded);
window.addEventListener('pageshow', refreshForNewDayIfNeeded);

function renderNav(){
  const tabs = [
    {id:'log', label:'Log', ic:'&#9998;'},
    {id:'checkin', label:'Check-in', ic:'&#128077;'},
    {id:'schedule', label:'Schedule', ic:'&#128197;'},
    {id:'history', label:'History', ic:'&#128337;'},
    {id:'progress', label:'Progress', ic:'&#128200;'},
    {id:'biglifts', label:'Big lifts', ic:'&#127942;'},
    {id:'measure', label:'Measure', ic:'&#128207;'},
    {id:'library', label:'Library', ic:'&#128218;'},
    {id:'cycle', label:'Cycle', ic:'&#128167;'},
    {id:'program', label:'Program', ic:'&#128203;'},
  ];
  document.getElementById('navbar').innerHTML = `<div style="display:flex;overflow-x:auto;width:100%;">` + tabs.map(t=>
    `<button class="navbtn ${view===t.id?'active':''}" data-view="${t.id}" style="flex:0 0 auto;min-width:60px;"><span class="ic">${t.ic}</span>${t.label}</button>`
  ).join('') + `</div>`;
  document.querySelectorAll('.navbtn').forEach(b=>{
    b.onclick = ()=>{
      saveDraft(); // immediate, synchronous save the instant you switch tabs —
                    // don't rely on the debounce timer catching up in time
      view = b.dataset.view;
      renderAll();
    };
  });
}

function renderAll(){
  renderHeader();
  renderNav();
  const main = document.getElementById('mainContent');
  // The Log view has a fixed Save bar sitting above the fixed nav bar — give
  // it enough bottom padding to actually clear both, or the last exercises
  // in the list get stuck hidden underneath them when scrolled to the end.
  main.style.paddingBottom = (view === 'log') ? 'calc(150px + env(safe-area-inset-bottom))' : '';
  if(view === 'log') renderLog(main);
  else if(view === 'checkin') renderCheckin(main);
  else if(view === 'schedule') renderSchedule(main);
  else if(view === 'history') renderHistory(main);
  else if(view === 'progress') renderProgress(main);
  else if(view === 'biglifts') renderBigLifts(main);
  else if(view === 'measure') renderMeasure(main);
  else if(view === 'library') renderLibraryTab(main);
  else if(view === 'cycle') renderCycle(main);
  else if(view === 'program') renderProgram(main);
}

// ---------- SCHEDULE VIEW ----------
function addDaysISO(iso, n){
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function dateToISO(d){
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}
function weekdayForISO(iso){
  return new Intl.DateTimeFormat('en-AU', { timeZone: TIMEZONE, weekday:'long' }).format(new Date(iso + 'T12:00:00'));
}
// Which program day is PLANNED for a date. Normally its weekday, but a
// whole-day swap on the Schedule tab (settings.daySwaps) can move another
// day's workout onto it. What was actually logged is never touched by this.
function plannedDayName(iso){
  const o = settings.daySwaps && settings.daySwaps[iso];
  return (o && PLAN[o]) ? o : weekdayForISO(iso);
}
// Computes the actual calendar start date of each of the 12 weeks. Normally
// each week is exactly 7 days after the last, but if a deload's start date
// has been explicitly overridden (settings.deloadStartOverrides[4 or 8]),
// the cursor jumps to that date instead — deferring or moving that deload,
// and cascading every week after it by the same amount, without touching
// anything before it.
function computeWeekBoundaries(){
  const overrides = settings.deloadStartOverrides || {};
  const start = new Date(settings.startDate + 'T00:00:00');
  const boundaries = [];
  let cursor = new Date(start.getTime());
  for(let w=1; w<=12; w++){
    if((w===4 || w===8) && overrides[w]){
      cursor = new Date(overrides[w] + 'T00:00:00');
    }
    boundaries.push(new Date(cursor.getTime()));
    cursor = new Date(cursor.getTime() + 7*86400000);
  }
  return boundaries; // boundaries[i] = start date of week i+1
}
function getPhaseForDate(dateISO){
  const boundaries = computeWeekBoundaries();
  const now = new Date(dateISO + 'T00:00:00');
  let week = 1;
  for(let i=0; i<12; i++){
    if(now >= boundaries[i]) week = i+1;
  }
  const blockEnd = new Date(boundaries[11].getTime() + 7*86400000);
  const complete = now >= blockEnd;
  const capped = Math.min(week, 12);
  let phase, deload = false;
  if(complete) phase = 'Complete';
  else if(capped <= 3) phase = 'Build';
  else if(capped === 4){ phase = 'Deload'; deload = true; }
  else if(capped <= 7) phase = 'Build';
  else if(capped === 8){ phase = 'Deload'; deload = true; }
  else if(capped <= 11) phase = 'Peak';
  else phase = 'Consolidate';
  if(!deload && phase !== 'Complete' && isDateInAdaptiveDeloadWeek(dateISO)){ phase = 'Deload'; deload = true; }
  return { week: complete ? week : capped, phase, deload };
}
let scheduleViewMode = 'list';
let calendarCursor = null;
function ymOf(iso){ return iso.slice(0,7); }
function daysInMonth(ym){
  const [y,m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
function shiftMonth(ym, delta){
  let [y,m] = ym.split('-').map(Number);
  m += delta;
  while(m<1){ m+=12; y--; }
  while(m>12){ m-=12; y++; }
  return `${y}-${String(m).padStart(2,'0')}`;
}
function weekdayIndexMonToSun(iso){
  const d = new Date(iso+'T12:00:00').getDay();
  return (d+6)%7;
}
// ---------- CHECK-IN (readiness + habits) ----------
let checkinDate = todayISO();
function renderCheckin(main){
  refreshForNewDayIfNeeded(true);
  const main2 = main;
  let html = `<div class="field" style="margin-bottom:14px;"><label>Date</label>
    <div style="overflow:hidden;border-radius:7px;"><input type="date" id="checkinDateInput" value="${checkinDate}" style="border-radius:7px;"></div></div>`;
  html += renderReadinessCard(checkinDate);
  html += renderHabitsCard(checkinDate);
  main.innerHTML = html;
  document.getElementById('checkinDateInput').onchange = e=>{ checkinDate = e.target.value; renderCheckin(main2); };
  wireReadiness(main, checkinDate, ()=>renderCheckin(main2));
  wireHabits(main, checkinDate, ()=>renderCheckin(main2));
}

let swapMode = false, swapFirst = null;
let scheduleMainRef = null;
// Swaps are stored as a log of pairs and replayed to get each date's planned
// day, so chained swaps (A<->B, then A<->C) and undos always stay a clean
// permutation — no day ever ends up doubled or missing.
function recomputeDaySwaps(){
  const map = {};
  (settings.daySwapLog || []).forEach(([a,b])=>{
    const pa = map[a] || weekdayForISO(a), pb = map[b] || weekdayForISO(b);
    map[a] = pb; map[b] = pa;
  });
  Object.keys(map).forEach(d=>{ if(map[d] === weekdayForISO(d)) delete map[d]; });
  settings.daySwaps = map;
  saveSettings();
}
function followSwapOnLog(){
  if(editingId) return;
  const untouched = logState.exercises.every(ex=>ex.sets.every(x=>!x.weight && !x.reps && !x.note && !x.rir))
    && !(logState.cardio && (logState.cardio.distance || logState.cardio.time || logState.cardio.note));
  if(untouched) resetLogForDay(plannedDayName(logState.date));
}
function swapDays(a, b){
  settings.daySwapLog = (settings.daySwapLog || []).concat([[a,b]]);
  recomputeDaySwaps();
  followSwapOnLog();
}
function undoSwap(iso){
  const log = settings.daySwapLog || [];
  for(let k=log.length-1; k>=0; k--){
    if(log[k][0] === iso || log[k][1] === iso){ log.splice(k,1); break; }
  }
  settings.daySwapLog = log;
  recomputeDaySwaps();
  followSwapOnLog();
}
function handleScheduleTap(iso, dayName){
  if(!swapMode){ goToLogForDate(iso, dayName); return; }
  if(sessions.some(x=>x.date===iso && !x.partial)){ showToast("That day is already logged — can't swap it", 3000); return; }
  if(swapFirst === null){ swapFirst = iso; }
  else if(swapFirst === iso){ swapFirst = null; }
  else {
    const a = swapFirst, b = iso;
    swapDays(a, b);
    swapMode = false; swapFirst = null;
    showToast(`Swapped ${weekdayForISO(a)} and ${weekdayForISO(b)}`, 2600);
  }
  renderSchedule(scheduleMainRef);
}
function renderSchedule(main){
  scheduleMainRef = main;
  const swapBar = swapMode
    ? `<div class="card" style="border-color:var(--brass);margin-bottom:14px;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <span>${swapFirst ? `Now tap the day to swap with <b>${weekdayForISO(swapFirst)} ${formatAU(swapFirst)}</b>.` : 'Tap the <b>first</b> day you want to swap.'}</span>
        <button id="swapCancelBtn" style="background:none;border:1px solid var(--border);color:var(--text-faint);border-radius:6px;padding:6px 10px;font-family:var(--font-mono);font-size:11px;flex-shrink:0;">Cancel</button>
      </div>` : '';
  main.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:14px;align-items:center;">
    <button id="scheduleListBtn" class="pill ${scheduleViewMode==='list'?'active':''}" style="padding:6px 14px;">List</button>
    <button id="scheduleCalBtn" class="pill ${scheduleViewMode==='calendar'?'active':''}" style="padding:6px 14px;">Calendar</button>
    <button id="swapDaysBtn" class="pill ${swapMode?'active':''}" style="padding:6px 14px;margin-left:auto;">&#8646; Swap days</button>
  </div>${swapBar}<div id="scheduleBody"></div>`;
  document.getElementById('scheduleListBtn').onclick = ()=>{ scheduleViewMode='list'; renderSchedule(main); };
  document.getElementById('scheduleCalBtn').onclick = ()=>{ scheduleViewMode='calendar'; renderSchedule(main); };
  document.getElementById('swapDaysBtn').onclick = ()=>{ swapMode = !swapMode; swapFirst = null; renderSchedule(main); };
  const sc = document.getElementById('swapCancelBtn');
  if(sc) sc.onclick = ()=>{ swapMode = false; swapFirst = null; renderSchedule(main); };
  const body = document.getElementById('scheduleBody');
  if(scheduleViewMode === 'calendar') renderScheduleCalendarBody(body);
  else renderScheduleListBody(body);
}
function goToLogForDate(iso, dayName){
  const existing = sessions.find(s=>s.date===iso);
  if(existing){
    loadSessionForEditing(existing, dayName);
  } else {
    editingId = null;
    logState.date = iso;
    resetLogForDay(dayName);
  }
  view = 'log';
  renderAll();
}
function renderScheduleListBody(body){
  const today = todayISO();
  let html = `<div class="section-label">Next 14 days</div>`;
  for(let i=0; i<14; i++){
    const iso = addDaysISO(today, i);
    const dayName = plannedDayName(iso);
    const day = PLAN[dayName];
    const { phase, deload } = getPhaseForDate(iso);
    const isToday = i === 0;
    const logged = sessions.some(s=>s.date===iso);
    const swapped = !!(settings.daySwaps && settings.daySwaps[iso]);
    const picked = swapMode && swapFirst === iso;
    const typeColor = day.type === 'lift' ? 'var(--brass)' : day.type === 'cardio' ? 'var(--steel)' : 'var(--text-faint)';
    let exList = '';
    if(day.type === 'lift'){
      exList = day.exercises.map(e=>`${e.name}${e.hero?' <span style="color:var(--rust);">·</span>':''}`).join(', ');
    } else {
      exList = day.desc;
    }
    html += `<div class="card" data-schedule-date="${iso}" data-schedule-day="${dayName}" style="${isToday?'border-color:var(--brass);':''}${logged?'box-shadow:inset 0 0 0 1px var(--sage);':''}${picked?'border-color:var(--rust);box-shadow:inset 0 0 0 2px var(--rust);':''}${swapMode&&!logged?'cursor:pointer;':''}">      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;">
        <div>
          <div class="eyebrow" style="color:${isToday?'var(--brass)':'var(--text-faint)'};">${isToday?'TODAY · ':''}${weekdayForISO(iso).toUpperCase()} · ${formatAU(iso)}</div>
          <div style="font-family:var(--font-display);font-weight:600;font-size:15px;color:${typeColor};">${day.label}</div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
          ${logged ? '<span class="pill" style="background:var(--sage);border-color:var(--sage);color:#0A1F1A;">&#10003; LOGGED</span>' : ''}
          ${deload ? '<span class="pill" style="background:var(--sage-dim);border-color:var(--sage-dim);color:var(--sage);">DELOAD</span>' : ''}
          ${swapped ? `<span class="pill" style="border-color:var(--rust);color:var(--rust);">&#8646; SWAPPED</span>` : ''}
        </div>
      </div>
      <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:8px;">${exList}</div>
      <button class="scheduleLogBtn" data-date="${iso}" data-day="${dayName}" style="background:none;border:none;color:${logged?'var(--sage)':'var(--brass)'};font-family:var(--font-mono);font-size:11px;letter-spacing:0.04em;padding:0;">${logged?'✓ LOGGED — TAP TO EDIT':'LOG THIS SESSION →'}</button>
      ${swapped && !swapMode ? `<button class="undoSwapBtn" data-date="${iso}" style="background:none;border:none;color:var(--text-faint);font-family:var(--font-mono);font-size:11px;padding:0;margin-left:14px;text-decoration:underline;">Undo swap</button>` : ''}
    </div>`;
  }
  body.innerHTML = html;
  body.querySelectorAll('.scheduleLogBtn').forEach(btn=>{
    btn.onclick = e=>{ e.stopPropagation(); handleScheduleTap(btn.dataset.date, btn.dataset.day); };
  });
  body.querySelectorAll('.undoSwapBtn').forEach(btn=>{
    btn.onclick = e=>{ e.stopPropagation(); undoSwap(btn.dataset.date); showToast('Swap undone'); renderSchedule(scheduleMainRef); };
  });
  if(swapMode){
    body.querySelectorAll('[data-schedule-date]').forEach(card=>{
      card.onclick = ()=>handleScheduleTap(card.dataset.scheduleDate, card.dataset.scheduleDay);
    });
  }
}
function renderScheduleCalendarBody(body){
  const today = todayISO();
  if(!calendarCursor) calendarCursor = ymOf(today);
  const ym = calendarCursor;
  const [y,m] = ym.split('-').map(Number);
  const totalDays = daysInMonth(ym);
  const leadBlanks = weekdayIndexMonToSun(`${ym}-01`);
  const monthLabel = `${MONTH_NAMES[m-1]} ${y}`;

  let cells = '';
  for(let i=0;i<leadBlanks;i++) cells += `<div class="calcell calblank"></div>`;
  for(let d=1; d<=totalDays; d++){
    const iso = `${ym}-${String(d).padStart(2,'0')}`;
    const dayName = plannedDayName(iso);
    const dayPlan = PLAN[dayName];
    const { deload } = getPhaseForDate(iso);
    const logged = sessions.some(s=>s.date===iso);
    const isToday = iso === today;
    const isPast = iso < today;
    const swappedCal = !!(settings.daySwaps && settings.daySwaps[iso]);
    const pickedCal = swapMode && swapFirst === iso;
    const typeColor = dayPlan.type === 'lift' ? 'var(--brass)' : dayPlan.type === 'cardio' ? 'var(--steel)' : 'var(--text-faint)';
    let dotHtml;
    if(logged){
      dotHtml = `<div class="caldot" style="background:var(--sage);"></div>`;
    } else if(isPast && dayPlan.type !== 'rest'){
      dotHtml = `<div class="caldot calmissed"></div>`;
    } else if(dayPlan.type !== 'rest'){
      dotHtml = `<div class="caldot" style="background:${typeColor};opacity:0.5;"></div>`;
    } else {
      dotHtml = `<div class="caldot" style="background:none;"></div>`;
    }
    cells += `<button class="calcell${isToday?' caltoday':''}" data-date="${iso}" data-day="${dayName}" style="${deload?'box-shadow:inset 0 0 0 1px var(--sage);':''}${swappedCal?'outline:1px dashed var(--rust);':''}${pickedCal?'outline:2px solid var(--rust);':''}">
      <div class="dnum">${d}</div>${dotHtml}
    </button>`;
  }

  body.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <button id="calPrevBtn" style="background:none;border:none;color:var(--text-dim);font-size:18px;padding:4px 10px;">&#8249;</button>
      <div style="font-family:var(--font-display);font-weight:600;font-size:14px;">${monthLabel}</div>
      <button id="calNextBtn" style="background:none;border:none;color:var(--text-dim);font-size:18px;padding:4px 10px;">&#8250;</button>
    </div>
    <div class="calweekrow">${['M','T','W','T','F','S','S'].map(d=>`<div class="calweekday">${d}</div>`).join('')}</div>
    <div class="calgrid">${cells}</div>
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:12px;font-size:11px;color:var(--text-faint);">
      <span><span class="legdot" style="background:var(--sage);"></span>Logged</span>
      <span><span class="legdot calmissed"></span>Missed</span>
      <span><span class="legdot" style="background:var(--brass);opacity:0.5;"></span>Lift day</span>
      <span><span class="legdot" style="background:var(--steel);opacity:0.5;"></span>Cardio day</span>
      <span><span class="legdot" style="box-shadow:inset 0 0 0 1px var(--sage);"></span>Deload week</span>
    </div>
    ${ym!==ymOf(today) ? `<button id="calTodayBtn" class="pill" style="margin-top:12px;padding:6px 14px;">Jump to today</button>` : ''}
  `;
  document.getElementById('calPrevBtn').onclick = ()=>{ calendarCursor = shiftMonth(ym,-1); renderScheduleCalendarBody(body); };
  document.getElementById('calNextBtn').onclick = ()=>{ calendarCursor = shiftMonth(ym,1); renderScheduleCalendarBody(body); };
  const todayBtn = document.getElementById('calTodayBtn');
  if(todayBtn) todayBtn.onclick = ()=>{ calendarCursor = ymOf(today); renderScheduleCalendarBody(body); };
  body.querySelectorAll('.calcell:not(.calblank)').forEach(btn=>{
    btn.onclick = ()=>handleScheduleTap(btn.dataset.date, btn.dataset.day);
  });
}

// ---------- inject extra styles for Cycle/Correlate views ----------
(function injectCycleStyles(){
  const style = document.createElement('style');
  style.textContent = `
    .chiprow2{display:flex;flex-wrap:wrap;gap:6px;}
    .chip2{font-family:var(--font-body);font-size:12px;padding:6px 12px;border-radius:20px;
      background:var(--surface-2);color:var(--text-dim);border:1px solid var(--border);}
    .chip2.active{color:#1B1600;}
    .nrsgrid{display:flex;flex-wrap:wrap;gap:5px;}
    .nrsbtn{width:26px;height:26px;border-radius:6px;font-family:var(--font-mono);font-size:11px;
      background:var(--surface-2);color:var(--text-dim);border:1px solid var(--border);}
    .domainblock{margin-bottom:16px;}
    .domainlabel{font-family:var(--font-mono);font-size:11px;letter-spacing:0.08em;text-transform:uppercase;margin-bottom:8px;}
    .checkline{display:flex;align-items:center;gap:8px;font-size:13px;background:none;border:none;padding:0;}
    .checkbox{width:16px;height:16px;border-radius:4px;border:1px solid var(--border);display:inline-flex;
      align-items:center;justify-content:center;flex-shrink:0;font-size:10px;}
    .promrow{display:flex;align-items:center;gap:10px;margin-bottom:6px;}
    .promrow span.nm{font-family:var(--font-mono);font-size:12px;width:90px;}
    .promrow input{width:64px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);
      border-radius:6px;padding:6px 8px;font-family:var(--font-mono);font-size:12px;}  `;
  document.head.appendChild(style);
})();

(function injectCalendarStyles(){
  const style = document.createElement('style');
  style.textContent = `
    .calweekrow{display:grid;grid-template-columns:repeat(7,1fr);margin-bottom:4px;}
    .calweekday{text-align:center;font-family:var(--font-mono);font-size:10px;color:var(--text-faint);text-transform:uppercase;}
    .calgrid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;}
    .calcell{position:relative;aspect-ratio:1;background:var(--surface-2);border:1px solid var(--border);
      border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
      color:var(--text);font-family:var(--font-mono);font-size:11px;cursor:pointer;padding:0;}
    .calcell.calblank{background:none;border:none;cursor:default;}
    .calcell.caltoday{border-color:var(--brass);}
    .caldot{width:6px;height:6px;border-radius:50%;}
    .caldot.calmissed{background:none;border:1px solid var(--rust);}
    .legdot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:middle;background:var(--surface-2);}
    .legdot.calmissed{background:none;border:1px solid var(--rust);}
  `;
  document.head.appendChild(style);
})();

// ---------- Cycle tracking data ----------
const CYCLE_STORAGE_KEY = 'core-performance-cycle';
const FLOW_LEVELS = ['None','Spotting','Light','Medium','Heavy'];
const MENSTRUAL_SYMPTOMS = ['Dysmenorrhoea','Menorrhagia','Bloating','Fatigue','Headache/migraine','Breast tenderness','Mood lability','Nausea','Lumbopelvic pain','Sleep disruption','Cravings','Joint laxity (subjective)'];
const URINARY_SYMPTOMS = ['SUI','UUI','MUI','Urgency','Frequency (>8/day)','Nocturia','Hesitancy','Slow/intermittent stream','Incomplete emptying','Post-void dribble','Dysuria'];
const PROLAPSE_SYMPTOMS = ['Vaginal heaviness/dragging','Visible/palpable bulge','Anterior compartment','Apical/uterine','Posterior compartment','Worse end of day','Worse with load','Splinting required'];
const BOWEL_SYMPTOMS = ['Obstructed defecation','Straining','Digital splinting','Faecal urgency','Flatal incontinence','Faecal incontinence','Incomplete evacuation'];
const SEXUAL_SYMPTOMS = ['Superficial dyspareunia','Deep dyspareunia','Reduced sensation','Coital incontinence'];
const ABDOMINAL_WALL_SYMPTOMS = ['Coning/doming','IRD widening (subjective)','Loss of linea alba tension','LSCS scar pain','LSCS scar tethering','Scar numbness/hypersensitivity'];
const MSK_SYMPTOMS = ['Pelvic girdle pain','SIJ pain','Pubic symphysis pain','Lumbar pain','Levator tenderness','Levator overactivity','Hamstring origin pain'];
const SYMPTOM_DOMAINS = [
  { key:'urinary', label:'URINARY', items:URINARY_SYMPTOMS, color:'#5B8AA6' },
  { key:'prolapse', label:'PROLAPSE / POP', items:PROLAPSE_SYMPTOMS, color:'#9B7EDE' },
  { key:'bowel', label:'BOWEL / ANORECTAL', items:BOWEL_SYMPTOMS, color:'#6E9B6E' },
  { key:'sexual', label:'SEXUAL FUNCTION', items:SEXUAL_SYMPTOMS, color:'#C97F9A' },
  { key:'abdominal', label:'ABDOMINAL WALL / DRA / SCAR', items:ABDOMINAL_WALL_SYMPTOMS, color:'#C99A3D' },
  { key:'msk', label:'LUMBOPELVIC MSK', items:MSK_SYMPTOMS, color:'#B4574B' },
];
const CYCLE_PHASES = ['Auto','Menstrual','Follicular','Ovulatory','Early luteal','Late luteal'];
const ONSET_TIMING = ['Nil','During session','Immediate post (<1h)','Same day (1–12h)','24h post','48h post'];
const SETTLING = ['Settled within session','Settled <24h','Settled 24–48h','Ongoing >48h'];
const LOAD_TOLERANCE = ['Better than usual','As expected','Worse than usual'];
const BREATH_STRATEGIES = ['Exhale on exertion','Breath-hold / Valsalva','Continuous breathing','360 brace','Belt used','Band used'];
const PROM_INSTRUMENTS = [
  { name:'ICIQ-UI SF', max:21 }, { name:'PFDI-20', max:300 }, { name:'POPDI-6', max:100 },
  { name:'CRADI-8', max:100 }, { name:'UDI-6', max:100 }, { name:'PFIQ-7', max:300 }, { name:'APFQ', max:40 },
];

let cycleEntries = [];
let cycleState = {
  date: todayISO(), flow:'None', periodStart:false, phaseOverride:'Auto',
  bladderNotes:'', bowelNotes:'', cycleNotes:'', sexualNotes:'',
  provocation:'', breath:[], settling:'', tolerance:'',
  followUp24h:false, proms:{}, note:'',
};
let expandedCycle = {};
let showProms = false;

function loadCycleData(){
  try{
    const raw = localStorage.getItem(CYCLE_STORAGE_KEY);
    if(raw) cycleEntries = JSON.parse(raw);
  }catch(e){ cycleEntries = []; }
}
function saveCycleData(){
  try{ localStorage.setItem(CYCLE_STORAGE_KEY, JSON.stringify(cycleEntries)); }catch(e){ showToast("Couldn't save entry"); }
}

// ---------- READINESS & ADAPTIVE DELOAD ----------
const READINESS_KEY = 'core-performance-readiness';
let readinessEntries = [];
function loadReadinessData(){
  try{
    const raw = localStorage.getItem(READINESS_KEY);
    if(raw) readinessEntries = JSON.parse(raw);
  }catch(e){ readinessEntries = []; }
}
function saveReadinessData(){
  try{ localStorage.setItem(READINESS_KEY, JSON.stringify(readinessEntries)); }catch(e){ showToast("Couldn't save readiness"); }
}
function readinessScore(e){
  // sleep/energy/calm/mood are each 1-5, higher = better, so this averages
  // cleanly to a single 0-100 score without any inversion.
  return Math.round(((e.sleep+e.energy+e.calm+e.mood)/4) * 20);
}
function getReadinessForDate(dateISO){
  return readinessEntries.find(e=>e.date===dateISO) || null;
}
function saveReadinessEntry(entry){
  readinessEntries = [...readinessEntries.filter(e=>e.date!==entry.date), entry];
  saveReadinessData();
}
function computeRecentReadinessAvg(days){
  const today = todayISO();
  const scores = [];
  for(let i=0;i<days;i++){
    const iso = addDaysISO(today, -i);
    const e = getReadinessForDate(iso);
    if(e) scores.push(readinessScore(e));
  }
  if(scores.length === 0) return null;
  return { avg: Math.round(scores.reduce((a,b)=>a+b,0)/scores.length), daysLogged: scores.length };
}
const ADAPTIVE_DELOAD_THRESHOLD = 50; // out of 100 — roughly "2.5/5 average" or lower

function setReadinessRating(dateISO, field, value){
  const existing = getReadinessForDate(dateISO) || {date:dateISO, sleep:0, energy:0, calm:0, mood:0};
  existing[field] = (existing[field] === value) ? 0 : value; // tap the selected value again to clear it
  saveReadinessEntry(existing);
  showToast(existing[field] ? `${field.charAt(0).toUpperCase()+field.slice(1)} saved` : `${field.charAt(0).toUpperCase()+field.slice(1)} cleared`);
}
function renderReadinessCard(dateISO){
  const entry = getReadinessForDate(dateISO);
  const FIELDS = [
    {key:'sleep', label:'Sleep', lo:'Poor', hi:'Great'},
    {key:'energy', label:'Energy', lo:'Drained', hi:'Energised'},
    {key:'calm', label:'Calm', lo:'Stressed', hi:'Calm'},
    {key:'mood', label:'Mood', lo:'Low', hi:'Great'},
  ];
  const rows = FIELDS.map(f=>{
    const chips = [1,2,3,4,5].map(r=>{
      const on = entry && entry[f.key]===r;
      return `<button class="readinessChip" data-field="${f.key}" data-val="${r}" style="flex:1;padding:7px 0;border-radius:6px;border:1px solid ${on?'var(--brass)':'var(--border)'};background:${on?'var(--brass)':'var(--surface-2)'};color:${on?'#0A1F1A':'var(--text-dim)'};font-family:var(--font-mono);font-size:12px;">${r}</button>`;
    }).join('');
    return `<div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:10px;">
      <span style="font-size:11px;color:var(--text-faint);font-family:var(--font-mono);width:52px;flex-shrink:0;padding-top:7px;">${f.label.toUpperCase()}</span>
      <div style="flex:1;">
        <div style="display:flex;gap:4px;">${chips}</div>
        <div style="display:flex;justify-content:space-between;margin-top:3px;">
          <span style="font-size:9px;color:var(--text-faint);font-family:var(--font-mono);">${f.lo}</span>
          <span style="font-size:9px;color:var(--text-faint);font-family:var(--font-mono);">${f.hi}</span>
        </div>
      </div>
    </div>`;
  }).join('');
  const complete = entry && entry.sleep>0 && entry.energy>0 && entry.calm>0 && entry.mood>0;
  const score = complete ? readinessScore(entry) : null;
  return `<div class="card" style="margin-bottom:14px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
      <span class="section-label" style="margin:0;">How are you feeling today?</span>
      ${score!==null?`<span style="font-family:var(--font-display);font-weight:700;font-size:15px;color:${score>=70?'#4CA893':score>=50?'var(--brass)':'var(--rust)'};">${score}/100</span>`:''}
    </div>
    ${rows}
  </div>`;
}
function renderDeloadBanner(dateISO){
  if(isDateInAdaptiveDeloadWeek(dateISO)){
    const endDate = addDaysISO(settings.adaptiveDeloadStart, 6);
    return `<div class="card" style="border-color:var(--sage);margin-bottom:14px;">
      <div style="font-size:13px;color:var(--sage);margin-bottom:8px;">&#127793; Adaptive deload active through ${formatAU(endDate)} — go lighter, higher RIR, based on your recent readiness.</div>
      <button id="cancelAdaptiveDeloadBtn" style="background:none;border:none;color:var(--text-faint);font-family:var(--font-mono);font-size:11px;padding:0;">Cancel adaptive deload</button>
    </div>`;
  }
  const recent = computeRecentReadinessAvg(3);
  const { week, deload: programmedDeload } = getPhaseForDate(dateISO);
  if(programmedDeload){
    const deloadWeekNum = week===4 ? 4 : week===8 ? 8 : null;
    return `<div class="card" style="border-color:var(--steel);margin-bottom:14px;">
      <div style="font-size:13px;color:var(--steel);margin-bottom:8px;">&#128197; Wk ${Math.min(week,12)} is a programmed deload — that's why your targets and last-time weights are lower right now. Halve sets, ~65% load, finish 4–5 RIR.</div>
      ${deloadWeekNum ? `<button id="deferDeloadBtn" data-week="${deloadWeekNum}" style="background:none;border:none;color:var(--steel);font-family:var(--font-mono);font-size:11px;padding:0;">&#8594; Defer this deload by a week</button>` : ''}
    </div>`;
  }
  if(recent && recent.daysLogged>=2 && recent.avg < ADAPTIVE_DELOAD_THRESHOLD){
    return `<div class="card" style="border-color:var(--rust);margin-bottom:14px;">
      <div style="font-size:13px;margin-bottom:8px;">&#9888;&#65039; Your readiness has averaged ${recent.avg}/100 over the last ${recent.daysLogged} day${recent.daysLogged!==1?'s':''} — worth considering a lighter week.</div>
      <button id="startAdaptiveDeloadBtn" style="background:var(--rust);border:none;color:#fff;border-radius:8px;padding:9px 14px;font-family:var(--font-mono);font-size:12px;">Mark this week as adaptive deload</button>
    </div>`;
  }
  return '';
}
function wireReadiness(main, dateISO, rerender){
  main.querySelectorAll('.readinessChip').forEach(btn=>{
    btn.onclick = ()=>{
      setReadinessRating(dateISO, btn.dataset.field, parseInt(btn.dataset.val,10));
      rerender();
    };
  });
}
function wireDeloadBanner(){
  const cancelBtn = document.getElementById('cancelAdaptiveDeloadBtn');
  if(cancelBtn) cancelBtn.onclick = ()=>{ settings.adaptiveDeloadStart = null; saveSettings(); renderAll(); };
  const startBtn = document.getElementById('startAdaptiveDeloadBtn');
  if(startBtn) startBtn.onclick = ()=>{
    const monday = addDaysISO(logState.date, -weekdayIndexMonToSun(logState.date));
    settings.adaptiveDeloadStart = monday;
    saveSettings();
    showToast('This week marked as adaptive deload');
    renderAll();
  };
  const deferBtn = document.getElementById('deferDeloadBtn');
  if(deferBtn) deferBtn.onclick = ()=>{
    const weekNum = parseInt(deferBtn.dataset.week, 10);
    const boundaries = computeWeekBoundaries();
    const currentStart = dateToISO(boundaries[weekNum-1]);
    const deferredStart = addDaysISO(currentStart, 7);
    if(!settings.deloadStartOverrides) settings.deloadStartOverrides = {};
    settings.deloadStartOverrides[weekNum] = deferredStart;
    saveSettings();
    showToast(`Deload pushed back a week, to ${formatAU(deferredStart)}`);
    renderAll();
  };
}

// ---------- CUSTOM HABIT TRACKING ----------
const HABITS_KEY = 'core-performance-habits';
let habits = [];
let habitsExpanded = false;
function loadHabits(){
  try{
    const raw = localStorage.getItem(HABITS_KEY);
    if(raw) habits = JSON.parse(raw);
  }catch(e){ habits = []; }
}
function saveHabits(){
  try{ localStorage.setItem(HABITS_KEY, JSON.stringify(habits)); }
  catch(e){ showToast("Couldn't save habit"); }
}
function isHabitDoneOn(habit, dateISO){ return (habit.completions||[]).includes(dateISO); }
function toggleHabitDone(habit, dateISO){
  if(!habit.completions) habit.completions = [];
  if(habit.completions.includes(dateISO)) habit.completions = habit.completions.filter(d=>d!==dateISO);
  else habit.completions.push(dateISO);
  saveHabits();
}
function computeHabitStreak(habit){
  let streak = 0, d = todayISO();
  while((habit.completions||[]).includes(d)){ streak++; d = addDaysISO(d,-1); }
  return streak;
}
function renderHabitsCard(dateISO){
  if(habits.length === 0){
    return `<div class="card" style="margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span class="section-label" style="margin:0;">Habits</span>
        <button id="manageHabitsBtn" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;padding:0;">+ Add a habit</button>
      </div>
    </div>`;
  }
  const doneCount = habits.filter(h=>isHabitDoneOn(h,dateISO)).length;
  let inner = `<div style="display:flex;justify-content:space-between;align-items:center;${habitsExpanded?'margin-bottom:10px;':''}">
    <span class="section-label" style="margin:0;">Habits — ${doneCount}/${habits.length} today</span>
    <button id="habitsToggleBtn" style="background:none;border:none;color:var(--steel);font-family:var(--font-mono);font-size:11px;padding:0;">${habitsExpanded?'Hide':'Show'}</button>
  </div>`;
  if(habitsExpanded){
    inner += `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">` + habits.map(h=>{
      const done = isHabitDoneOn(h,dateISO);
      return `<button class="habitChip" data-id="${h.id}" style="background:${done?'var(--brass)':'var(--surface-2)'};border:1px solid ${done?'var(--brass)':'var(--border)'};color:${done?'#0A1F1A':'var(--text-dim)'};border-radius:20px;padding:6px 12px;font-size:12px;">${done?'✓ ':''}${escapeHtml(h.name)}</button>`;
    }).join('') + `</div>
    <button id="manageHabitsBtn" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;padding:0;">Manage habits</button>`;
  }
  return `<div class="card" style="margin-bottom:14px;">${inner}</div>`;
}
function ensureHabitManageOverlay(){
  let ov = document.getElementById('habitManageOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'habitManageOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:flex-end;justify-content:center;z-index:200;';
  document.body.appendChild(ov);
  return ov;
}
function renderHabitManageOverlay(main, rerender){
  const ov = ensureHabitManageOverlay();
  ov.innerHTML = `<div style="background:var(--surface);border-radius:16px 16px 0 0;padding:20px 18px 24px;width:100%;max-width:480px;max-height:82vh;overflow-y:auto;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
      <div style="font-family:var(--font-display);font-weight:600;font-size:16px;">Manage habits</div>
      <button id="closeHabitManageBtn" style="background:none;border:none;color:var(--text-faint);font-family:var(--font-mono);font-size:11px;">Close</button>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:16px;">
      <input type="text" id="newHabitInput" autocomplete="off" placeholder="e.g. 10k steps" style="flex:1;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;">
      <button id="addHabitBtn" style="background:var(--brass);border:none;color:#0A1F1A;border-radius:8px;padding:9px 16px;font-family:var(--font-mono);font-weight:600;font-size:12px;flex-shrink:0;">Add</button>
    </div>
    ${habits.length===0 ? '<div class="emptystate">No habits yet — add one above.</div>' : habits.map(h=>{
      const streak = computeHabitStreak(h);
      return `<div class="progrow" style="margin-bottom:6px;">
        <div><div class="ph" style="font-size:13px;">${escapeHtml(h.name)}</div><div style="font-size:10px;color:var(--text-faint);font-family:var(--font-mono);">${streak>0?`&#128293; ${streak} day streak`:'No current streak'}</div></div>
        <button class="deleteHabitBtn" data-id="${h.id}" style="background:none;border:none;color:var(--rust);font-family:var(--font-mono);font-size:11px;">DELETE</button>
      </div>`;
    }).join('')}
  </div>`;
  document.getElementById('closeHabitManageBtn').onclick = ()=>{ ov.style.display='none'; rerender(); };
  document.getElementById('addHabitBtn').onclick = ()=>{
    const input = document.getElementById('newHabitInput');
    const name = input.value.trim();
    if(!name){ showToast('Name the habit first'); return; }
    habits.push({ id: uid(), name, createdDate: todayISO(), completions: [] });
    saveHabits();
    habitsExpanded = true;
    renderHabitManageOverlay(main, rerender);
  };
  ov.querySelectorAll('.deleteHabitBtn').forEach(btn=>{
    btn.onclick = ()=>{
      if(!confirm('Delete this habit? Its history goes with it.')) return;
      habits = habits.filter(h=>h.id!==btn.dataset.id);
      saveHabits();
      renderHabitManageOverlay(main, rerender);
    };
  });
}
function openHabitManage(main, rerender){
  const ov = ensureHabitManageOverlay();
  renderHabitManageOverlay(main, rerender);
  ov.style.display = 'flex';
}
function wireHabits(main, dateISO, rerender){
  main.querySelectorAll('.habitChip').forEach(btn=>{
    btn.onclick = ()=>{
      const h = habits.find(x=>x.id===btn.dataset.id);
      if(h){ toggleHabitDone(h, dateISO); rerender(); }
    };
  });
  const toggleBtn = document.getElementById('habitsToggleBtn');
  if(toggleBtn) toggleBtn.onclick = ()=>{ habitsExpanded = !habitsExpanded; rerender(); };
  const manageBtn = document.getElementById('manageHabitsBtn');
  if(manageBtn) manageBtn.onclick = ()=>openHabitManage(main, rerender);
}
// ---------- BODY MEASUREMENTS & PHOTOS ----------
const MEASURE_KEY = 'core-performance-measurements';
let measureEntries = [];
let expandedMeasure = {};
function loadMeasureData(){
  try{
    const raw = localStorage.getItem(MEASURE_KEY);
    if(raw) measureEntries = JSON.parse(raw);
  }catch(e){ measureEntries = []; }
}
function saveMeasureData(){
  try{ localStorage.setItem(MEASURE_KEY, JSON.stringify(measureEntries)); }
  catch(e){ showToast("Couldn't save — you may be low on device storage. Try removing an old photo."); }
}
function measureStorageBytes(){
  try{ return new Blob([JSON.stringify(measureEntries)]).size; }
  catch(e){ return JSON.stringify(measureEntries).length; }
}
function fmtBytes(n){
  if(n < 1024) return n + ' B';
  if(n < 1024*1024) return (n/1024).toFixed(0) + ' KB';
  return (n/(1024*1024)).toFixed(1) + ' MB';
}
// Compresses/resizes a picked image client-side before it ever gets near
// localStorage — a few full-res phone photos would blow the storage quota.
function resizeImageFile(file, maxDim, quality){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onload = e=>{
      const img = new Image();
      img.onload = ()=>{
        let w = img.width, h = img.height;
        if(w >= h && w > maxDim){ h = Math.round(h * maxDim/w); w = maxDim; }
        else if(h > w && h > maxDim){ w = Math.round(w * maxDim/h); h = maxDim; }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = ()=>reject(new Error('Could not read image'));
      img.src = e.target.result;
    };
    reader.onerror = ()=>reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

let measureDraft = null;
let measureShowMore = false;
function ensureMeasureDraft(){
  if(!measureDraft) measureDraft = { date: todayISO(), weight:'', waist:'', hips:'', chest:'', thigh:'', arm:'', note:'', photo:null };
  return measureDraft;
}
function renderMeasure(main){
  const d = ensureMeasureDraft();
  const totalBytes = measureStorageBytes();
  const sorted = [...measureEntries].sort((a,b)=>b.date.localeCompare(a.date));
  const weightData = sorted.filter(e=>e.weight).map(e=>({date:e.date, weight:parseFloat(e.weight)})).sort((a,b)=>a.date.localeCompare(b.date));

  let html = `<div class="section-label" style="display:flex;justify-content:space-between;align-items:center;">
    <span>Body measurements</span>
    <span style="font-family:var(--font-mono);font-size:10px;color:${totalBytes>3*1024*1024?'var(--rust)':'var(--text-faint)'};">${fmtBytes(totalBytes)} stored on device</span>
  </div>`;

  if(weightData.length >= 2){
    html += `<div class="chartwrap" id="weightChart" style="margin-bottom:14px;"></div>`;
  }

  html += `<div class="card" style="margin-bottom:14px;">
    <div class="section-label">Log today</div>
    <div class="field" style="margin-bottom:10px;"><label>Date</label><div style="overflow:hidden;border-radius:7px;"><input type="date" id="measureDate" value="${d.date}" style="border-radius:7px;"></div></div>
    <div class="field" style="margin-bottom:10px;"><label>Weight (kg)</label><input type="text" inputmode="decimal" id="measureWeight" autocomplete="off" value="${escapeAttr(d.weight)}"></div>
    <div class="field" style="margin-bottom:10px;">
      <label>Progress photo</label>
      ${d.photo ? `<img src="${d.photo}" style="width:100%;border-radius:8px;border:1px solid var(--border);margin-bottom:8px;">` : ''}
      <input type="file" accept="image/*" id="measurePhotoInput" style="display:none;">
      <button id="measurePhotoBtn" class="pill" style="width:100%;padding:11px;border-style:dashed;">${d.photo?'Replace photo':'+ Add photo'}</button>
      ${d.photo ? `<button id="measurePhotoRemoveBtn" style="background:none;border:none;color:var(--rust);font-family:var(--font-mono);font-size:11px;padding:6px 0 0;">Remove photo</button>` : ''}
    </div>
    <button id="measureMoreToggleBtn" style="background:none;border:none;color:var(--steel);font-family:var(--font-mono);font-size:11px;padding:0;margin-bottom:${measureShowMore?'10px':'0'};">${measureShowMore?'− Hide other measurements':'+ Add other measurements (waist, hips, etc.)'}</button>
    ${measureShowMore ? `
    <div class="row2" style="margin-top:10px;margin-bottom:10px;">
      <div class="field"><label>Waist (cm)</label><input type="text" inputmode="decimal" id="measureWaist" autocomplete="off" value="${escapeAttr(d.waist)}"></div>
      <div class="field"><label>Hips (cm)</label><input type="text" inputmode="decimal" id="measureHips" autocomplete="off" value="${escapeAttr(d.hips)}"></div>
    </div>
    <div class="row2" style="margin-bottom:10px;">
      <div class="field"><label>Chest (cm)</label><input type="text" inputmode="decimal" id="measureChest" autocomplete="off" value="${escapeAttr(d.chest)}"></div>
      <div class="field"><label>Thigh (cm)</label><input type="text" inputmode="decimal" id="measureThigh" autocomplete="off" value="${escapeAttr(d.thigh)}"></div>
    </div>
    <div class="field" style="margin-bottom:10px;"><label>Arm (cm)</label><input type="text" inputmode="decimal" id="measureArm" autocomplete="off" value="${escapeAttr(d.arm)}"></div>
    ` : ''}
    <div class="field" style="margin-bottom:10px;"><label>Note</label><input type="text" id="measureNote" autocomplete="off" placeholder="Optional" value="${escapeAttr(d.note)}"></div>
    <div style="font-size:10px;color:var(--text-faint);margin-bottom:12px;line-height:1.4;">Photos are compressed and stored only on this device — they're not automatically backed up anywhere else. Include them in your JSON backup (Settings) if you want a copy off-device, though that file will grow with each photo.</div>
    <button id="measureSaveBtn" style="width:100%;padding:12px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:14px;">Save entry</button>
  </div>`;

  html += `<div class="section-label">History</div>`;
  if(sorted.length === 0){
    html += `<div class="emptystate">No measurements logged yet.</div>`;
  } else {
    sorted.forEach(e=>{
      const open = !!expandedMeasure[e.id];
      const fields = [['weight','kg'],['waist','cm'],['hips','cm'],['chest','cm'],['thigh','cm'],['arm','cm']];
      const filled = fields.filter(([k])=>e[k]);
      html += `<div class="card">
        <button class="histhead measureEntryHead" data-id="${e.id}">
          <div>
            <div class="histdate">${formatAU(e.date)}</div>
            <div class="histlabel" style="font-size:14px;">${filled.length ? filled.map(([k,u])=>`${k}: ${e[k]}${u}`).join(' · ') : (e.photo?'Photo only':'—')}</div>
          </div>
          <span style="color:var(--text-faint);">${open?'&#9650;':'&#9660;'}</span>
        </button>`;
      if(open){
        html += `<div class="histbody show">`;
        if(e.photo) html += `<img src="${e.photo}" style="width:100%;border-radius:8px;border:1px solid var(--border);margin-bottom:10px;">`;
        if(filled.length) html += `<div style="font-size:13px;margin-bottom:8px;">${filled.map(([k,u])=>`${k.charAt(0).toUpperCase()+k.slice(1)}: ${e[k]}${u}`).join('<br>')}</div>`;
        if(e.note) html += `<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">${escapeHtml(e.note)}</div>`;
        html += `<button class="deleteMeasureBtn" data-id="${e.id}" style="background:none;border:none;color:var(--rust);font-family:var(--font-mono);font-size:11px;">DELETE ENTRY</button>`;
        html += `</div>`;
      }
      html += `</div>`;
    });
  }

  main.innerHTML = html;
  if(weightData.length >= 2){
    renderLineChart(document.getElementById('weightChart'), weightData, 'var(--brass)', '#4CA893');
  }

  document.getElementById('measureDate').onchange = e=>{ d.date = e.target.value; };
  document.getElementById('measureMoreToggleBtn').onclick = ()=>{ measureShowMore = !measureShowMore; renderMeasure(main); };
  document.getElementById('measureWeight').oninput = e=>{ d.weight = e.target.value; };
  const mWaist = document.getElementById('measureWaist'); if(mWaist) mWaist.oninput = e=>{ d.waist = e.target.value; };
  const mHips = document.getElementById('measureHips'); if(mHips) mHips.oninput = e=>{ d.hips = e.target.value; };
  const mChest = document.getElementById('measureChest'); if(mChest) mChest.oninput = e=>{ d.chest = e.target.value; };
  const mThigh = document.getElementById('measureThigh'); if(mThigh) mThigh.oninput = e=>{ d.thigh = e.target.value; };
  const mArm = document.getElementById('measureArm'); if(mArm) mArm.oninput = e=>{ d.arm = e.target.value; };
  document.getElementById('measureNote').oninput = e=>{ d.note = e.target.value; };
  document.getElementById('measurePhotoBtn').onclick = ()=>document.getElementById('measurePhotoInput').click();
  document.getElementById('measurePhotoInput').onchange = async e=>{
    const file = e.target.files[0];
    if(!file) return;
    try{
      d.photo = await resizeImageFile(file, 800, 0.6);
      renderMeasure(main);
    }catch(err){
      showToast("Couldn't process that photo");
    }
  };
  const removeBtn = document.getElementById('measurePhotoRemoveBtn');
  if(removeBtn) removeBtn.onclick = ()=>{ d.photo = null; renderMeasure(main); };
  document.getElementById('measureSaveBtn').onclick = ()=>{
    if(!d.weight && !d.waist && !d.hips && !d.chest && !d.thigh && !d.arm && !d.photo){
      showToast('Log at least one measurement or a photo');
      return;
    }
    const entry = { id: uid(), date:d.date, weight:d.weight, waist:d.waist, hips:d.hips, chest:d.chest, thigh:d.thigh, arm:d.arm, note:d.note, photo:d.photo };
    measureEntries = [...measureEntries.filter(x=>x.date!==entry.date), entry];
    saveMeasureData();
    showToast('Measurement saved');
    measureDraft = null;
    renderMeasure(main);
  };
  main.querySelectorAll('.measureEntryHead').forEach(b=>{
    b.onclick = ()=>{ expandedMeasure[b.dataset.id] = !expandedMeasure[b.dataset.id]; renderMeasure(main); };
  });
  main.querySelectorAll('.deleteMeasureBtn').forEach(b=>{
    b.onclick = ()=>{ measureEntries = measureEntries.filter(x=>x.id!==b.dataset.id); saveMeasureData(); renderMeasure(main); };
  });
}

function loadCycleStateForDate(dateStr){
  const found = cycleEntries.find(e=>e.date===dateStr);
  if(found){
    cycleState = {
      date: dateStr, flow: found.flow||'None', periodStart: !!found.periodStart,
      phaseOverride: found.phaseOverride||'Auto',
      bladderNotes: found.bladderNotes||'', bowelNotes: found.bowelNotes||'',
      cycleNotes: found.cycleNotes||'', sexualNotes: found.sexualNotes||'',
      settling: found.settling||'', tolerance: found.tolerance||'', followUp24h: !!found.followUp24h,
      provocation: found.provocation||'', breath: [...(found.breath||[])], proms: {...(found.proms||{})}, note: found.note||'',
    };
  } else {
    cycleState = { date: dateStr, flow:'None', periodStart:false, phaseOverride:'Auto', bladderNotes:'', bowelNotes:'', cycleNotes:'', sexualNotes:'', settling:'', tolerance:'', followUp24h:false, provocation:'', breath:[], proms:{}, note:'' };
  }
}
function derivePhase(cycleDay){
  if(cycleDay===null) return null;
  if(cycleDay<=5) return 'Menstrual';
  if(cycleDay<=12) return 'Follicular';
  if(cycleDay<=15) return 'Ovulatory';
  if(cycleDay<=22) return 'Early luteal';
  return 'Late luteal';
}
function getCycleDayFor(dateStr, entriesOverride){
  const entries = entriesOverride || cycleEntries;
  const starts = entries.filter(e=>e.periodStart && e.date<=dateStr).map(e=>e.date).sort();
  if(!starts.length) return null;
  const last = starts[starts.length-1];
  const ms = new Date(dateStr+'T00:00:00') - new Date(last+'T00:00:00');
  return Math.round(ms/86400000) + 1;
}

function chipHtml(cls, label, active, color, extra){
  const bg = active ? (color||'var(--brass)') : 'var(--surface-2)';
  const bd = active ? (color||'var(--brass)') : 'var(--border)';
  return `<button class="${cls}" style="background:${bg};border-color:${bd};" ${extra||''}>${escapeHtml(label)}</button>`;
}

function renderCycle(main){
  const liveEntries = cycleState.periodStart
    ? [...cycleEntries.filter(e=>e.date!==cycleState.date), {date:cycleState.date, periodStart:true}]
    : cycleEntries.map(e=> e.date===cycleState.date ? {...e, periodStart:false} : e);
  const cycleDay = getCycleDayFor(cycleState.date, liveEntries);
  const autoPhase = derivePhase(cycleDay);
  const effectivePhase = cycleState.phaseOverride === 'Auto' ? autoPhase : cycleState.phaseOverride;
  const sameDaySession = sessions.find(s=>s.date===cycleState.date) || null;

  let html = `<div class="field" style="margin-bottom:8px;"><label>Date</label><div style="overflow:hidden;border-radius:7px;"><input type="date" id="cycleDateInput" value="${cycleState.date}" style="border-radius:7px;"></div></div>
  <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px;font-family:var(--font-mono);font-size:11px;">
    ${cycleDay!==null?`<span style="color:var(--brass);">CYCLE DAY ${cycleDay}</span>`:''}
    ${effectivePhase?`<span style="color:var(--steel);">· ${effectivePhase.toUpperCase()}</span>`:''}
    ${sameDaySession?`<span style="color:var(--text-faint);">· TRAINING: ${escapeHtml(sameDaySession.dayLabel).toUpperCase()}</span>`:''}
  </div>

  <div class="card">
    <div class="section-label">Quick log</div>
    <button id="nilSymptomsBtn" style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--sage);background:none;color:var(--sage);font-size:13px;">&#10003; Nil symptoms today</button>
    <div style="font-size:11px;color:var(--text-faint);margin-top:8px;line-height:1.4;">Logs an asymptomatic day in one tap. Worth doing on good days — without them there's no denominator, and every session looks provocative.</div>
  </div>

  <div class="section-label">Flow</div>
  <div class="chiprow2" id="flowChips" style="margin-bottom:10px;">
    ${FLOW_LEVELS.map(f=>chipHtml('chip2 flowchip', f, cycleState.flow===f, 'var(--rust)', `data-val="${f}"`)).join('')}
  </div>
  <button id="periodStartBtn" class="checkline" style="margin-bottom:14px;color:${cycleState.periodStart?'var(--brass)':'var(--text-dim)'};">
    <span class="checkbox" style="background:${cycleState.periodStart?'var(--brass)':'none'};">${cycleState.periodStart?'&#10003;':''}</span> Day 1 of cycle
  </button>
  <div class="domainlabel" style="color:var(--text-faint);">PHASE ${autoPhase?`(auto: ${autoPhase})`:'(log a day 1 to auto-derive)'}</div>
  <div class="chiprow2" id="phaseChips" style="margin-bottom:16px;">
    ${CYCLE_PHASES.map(p=>chipHtml('chip2 phasechip', p, cycleState.phaseOverride===p, 'var(--steel)', `data-val="${p}"`)).join('')}
  </div>

  <div class="field" style="margin-bottom:14px;"><label>Bladder symptoms</label><textarea id="bladderNotesInput" rows="2" autocomplete="off" placeholder="Any bladder symptoms today…">${escapeHtml(cycleState.bladderNotes)}</textarea></div>
  <div class="field" style="margin-bottom:14px;"><label>Bowel symptoms</label><textarea id="bowelNotesInput" rows="2" autocomplete="off" placeholder="Any bowel symptoms today…">${escapeHtml(cycleState.bowelNotes)}</textarea></div>
  <div class="field" style="margin-bottom:14px;"><label>Cycle symptoms</label><textarea id="cycleNotesInput" rows="2" autocomplete="off" placeholder="Any cycle-related symptoms today…">${escapeHtml(cycleState.cycleNotes)}</textarea></div>
  <div class="field" style="margin-bottom:14px;"><label>Sexual symptoms</label><textarea id="sexualNotesInput" rows="2" autocomplete="off" placeholder="Any sexual function symptoms today…">${escapeHtml(cycleState.sexualNotes)}</textarea></div>`;

  if(sameDaySession){
    html += `<div class="card" style="margin-bottom:14px;"><div class="domainlabel" style="color:var(--text-faint);">LOGGED THIS DAY</div>`;
    (sameDaySession.exercises||[]).forEach(ex=>{
      html += `<div style="font-size:12px;margin-bottom:2px;">${escapeHtml(ex.name)} <span style="color:var(--text-faint);font-family:var(--font-mono);font-size:11px;">${(ex.sets||[]).map(st=>`${fmtWeight(st.weight)}×${st.reps||'–'}`).join(', ')}</span></div>`;
    });
    html += `</div>`;
  }

  html += `<div class="field" style="margin:16px 0;"><label>Clinical notes</label><textarea id="cycleNoteInput" rows="3" placeholder="Objective findings, response to modification, plan…">${escapeHtml(cycleState.note)}</textarea></div>
  <button id="saveCycleBtn" class="savebtn" style="position:static;width:100%;margin-bottom:24px;">Save entry</button>
  <div class="section-label">Logged entries</div>`;

  const sorted = [...cycleEntries].sort((a,b)=>b.date.localeCompare(a.date));
  if(sorted.length===0){
    html += `<div class="emptystate" style="padding:16px 0;">Nothing logged yet.</div>`;
  } else {
    sorted.forEach(e=>{
      const open = !!expandedCycle[e.id];
      const filledCategories = ['bladderNotes','bowelNotes','cycleNotes','sexualNotes'].filter(k=>e[k] && e[k].trim()).length;
      html += `<div class="card">
        <button class="histhead cycleEntryHead" data-id="${e.id}">
          <div>
            <div class="histdate">${formatAU(e.date)}${e.cycleDay?` · CD${e.cycleDay}`:''}${e.resolvedPhase?` · ${e.resolvedPhase.toUpperCase()}`:''}</div>
            <div class="histlabel" style="color:${e.nilSymptoms?'var(--sage)':'var(--text)'};font-size:14px;">${e.nilSymptoms?'Nil symptoms':`${e.flow&&e.flow!=='None'?'Flow: '+e.flow:'No flow'}${filledCategories?` · ${filledCategories} note${filledCategories>1?'s':''}`:''}`}</div>
          </div>
          <span style="color:var(--text-faint);">${open?'&#9650;':'&#9660;'}</span>
        </button>`;
      if(open){
        html += `<div class="histbody show">`;
        if(e.bladderNotes) html += `<div style="margin-bottom:8px;"><div class="domainlabel" style="font-size:10px;">BLADDER</div><div style="font-size:13px;">${escapeHtml(e.bladderNotes)}</div></div>`;
        if(e.bowelNotes) html += `<div style="margin-bottom:8px;"><div class="domainlabel" style="font-size:10px;">BOWEL</div><div style="font-size:13px;">${escapeHtml(e.bowelNotes)}</div></div>`;
        if(e.cycleNotes) html += `<div style="margin-bottom:8px;"><div class="domainlabel" style="font-size:10px;">CYCLE</div><div style="font-size:13px;">${escapeHtml(e.cycleNotes)}</div></div>`;
        if(e.sexualNotes) html += `<div style="margin-bottom:8px;"><div class="domainlabel" style="font-size:10px;">SEXUAL</div><div style="font-size:13px;">${escapeHtml(e.sexualNotes)}</div></div>`;
        if(e.provocation) html += `<div style="font-size:12px;margin-bottom:6px;">⚑ ${escapeHtml(e.provocation)}</div>`;
        const histSession = sessions.find(s=>s.date===e.date) || null;
        const histLoads = heroLoadsForSession(histSession);
        html += `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:8px;">
          <div class="domainlabel" style="font-size:10px;margin-bottom:2px;">TRAINING THAT DAY</div>
          ${histSession ? `<div style="font-size:12px;">${escapeHtml(histSession.dayLabel)}</div>${histLoads?`<div style="font-family:var(--font-mono);font-size:11px;color:var(--brass);margin-top:2px;">${escapeHtml(histLoads)}</div>`:''}` : `<div style="font-size:12px;color:var(--text-faint);">No session logged</div>`}
        </div>`;
        if(e.settling||e.tolerance||e.followUp24h) html += `<div style="font-family:var(--font-mono);font-size:10px;margin-bottom:8px;color:${e.tolerance==='Worse than usual'?'var(--rust)':'var(--text-faint)'};">${[e.settling,e.tolerance].filter(Boolean).join(' · ').toUpperCase()}${e.followUp24h?'  ⚑ 24H REVIEW':''}</div>`;
        if(e.breath && e.breath.length) html += `<div style="font-family:var(--font-mono);font-size:10px;color:var(--sage);margin-bottom:8px;">${e.breath.join(' · ').toUpperCase()}</div>`;
        if(e.note) html += `<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">Notes: ${escapeHtml(e.note)}</div>`;
        html += `<div style="display:flex;gap:16px;margin-top:4px;">
          <button class="editCycleBtn" data-id="${e.id}" data-date="${e.date}" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;">EDIT ENTRY</button>
          <button class="deleteCycleBtn" data-id="${e.id}" style="background:none;border:none;color:var(--rust);font-family:var(--font-mono);font-size:11px;">DELETE ENTRY</button>
        </div></div>`;
      }
      html += `</div>`;
    });
  }

  main.innerHTML = html;
  wireCycleView(main);
}

function wireCycleView(main){
  document.getElementById('cycleDateInput').onchange = e=>{ loadCycleStateForDate(e.target.value); renderCycle(main); };
  document.getElementById('nilSymptomsBtn').onclick = ()=>{
    const sameDaySession = sessions.find(s=>s.date===cycleState.date) || null;
    const cycleDay = getCycleDayFor(cycleState.date);
    saveCycleEntry({
      id:`cycle-${cycleState.date}`, date:cycleState.date, flow:cycleState.flow, periodStart:cycleState.periodStart,
      phaseOverride:cycleState.phaseOverride, resolvedPhase: cycleState.phaseOverride==='Auto'?derivePhase(cycleDay):cycleState.phaseOverride,
      cycleDay, bladderNotes:'', bowelNotes:'', cycleNotes:'', sexualNotes:'', settling:'', tolerance:'As expected',
      followUp24h:false, provocation:'', breath: cycleState.breath, proms:{}, note:'', nilSymptoms:true,
      linkedSessionLabel: sameDaySession?sameDaySession.dayLabel:null,
    });
    renderCycle(main);
  };
  main.querySelectorAll('.flowchip').forEach(b=>b.onclick=()=>{ cycleState.flow=b.dataset.val; renderCycle(main); });
  document.getElementById('periodStartBtn').onclick = ()=>{ cycleState.periodStart = !cycleState.periodStart; renderCycle(main); };
  main.querySelectorAll('.phasechip').forEach(b=>b.onclick=()=>{ cycleState.phaseOverride=b.dataset.val; renderCycle(main); });
  const bladderInput = document.getElementById('bladderNotesInput');
  if(bladderInput) bladderInput.oninput = e=>cycleState.bladderNotes = e.target.value;
  const bowelInput = document.getElementById('bowelNotesInput');
  if(bowelInput) bowelInput.oninput = e=>cycleState.bowelNotes = e.target.value;
  const cycleNotesEl = document.getElementById('cycleNotesInput');
  if(cycleNotesEl) cycleNotesEl.oninput = e=>cycleState.cycleNotes = e.target.value;
  const sexualInput = document.getElementById('sexualNotesInput');
  if(sexualInput) sexualInput.oninput = e=>cycleState.sexualNotes = e.target.value;
  document.getElementById('togglePromsBtn') && (document.getElementById('togglePromsBtn').onclick = ()=>{ showProms = !showProms; renderCycle(main); });
  main.querySelectorAll('.promInput').forEach(inp=>{ inp.oninput = e=>{ cycleState.proms[inp.dataset.name] = e.target.value; }; });
  const noteInput = document.getElementById('cycleNoteInput');
  if(noteInput) noteInput.oninput = e=>cycleState.note = e.target.value;
  document.getElementById('saveCycleBtn').onclick = ()=>{
    const sameDaySession = sessions.find(s=>s.date===cycleState.date) || null;
    const cycleDay = getCycleDayFor(cycleState.date);
    const effectivePhase = cycleState.phaseOverride==='Auto' ? derivePhase(cycleDay) : cycleState.phaseOverride;
    saveCycleEntry({
      id:`cycle-${cycleState.date}`, date:cycleState.date, flow:cycleState.flow, periodStart:cycleState.periodStart,
      phaseOverride:cycleState.phaseOverride, resolvedPhase: effectivePhase, cycleDay,
      bladderNotes: cycleState.bladderNotes.trim(), bowelNotes: cycleState.bowelNotes.trim(),
      cycleNotes: cycleState.cycleNotes.trim(), sexualNotes: cycleState.sexualNotes.trim(),
      provocation: cycleState.provocation.trim(), proms: cycleState.proms, note: cycleState.note.trim(),
      linkedSessionLabel: sameDaySession?sameDaySession.dayLabel:null,
    });
    renderCycle(main);
  };
  main.querySelectorAll('.cycleEntryHead').forEach(b=>{
    b.onclick = ()=>{ expandedCycle[b.dataset.id] = !expandedCycle[b.dataset.id]; renderCycle(main); };
  });
  main.querySelectorAll('.editCycleBtn').forEach(b=>{
    b.onclick = ()=>{
      loadCycleStateForDate(b.dataset.date);
      renderCycle(main);
      window.scrollTo({top:0, behavior:'smooth'});
      showToast('Loaded — edit above and Save entry');
    };
  });
  main.querySelectorAll('.deleteCycleBtn').forEach(b=>{
    b.onclick = ()=>{ cycleEntries = cycleEntries.filter(e=>e.id!==b.dataset.id); saveCycleData(); renderCycle(main); };
  });
}
function saveCycleEntry(entry){
  cycleEntries = [...cycleEntries.filter(e=>e.date!==entry.date), entry];
  saveCycleData();
  showToast('Cycle entry saved');
}

// ---------- Correlate view ----------
function heroLoadsForSession(session){
  if(!session) return null;
  const heroes = (session.exercises||[]).filter(ex=>ex.tier==='hero');
  if(!heroes.length) return null;
  return heroes.map(ex=>{
    const nums = (ex.sets||[]).map(s=>parseFloat(s.weight)).filter(n=>!isNaN(n));
    const top = nums.length ? Math.max(...nums) : null;
    return top!==null ? `${ex.name} ${top}kg` : ex.name;
  }).join(' · ');
}
function renderLog(main){
  refreshForNewDayIfNeeded(true);
  // Self-heal a stale/mismatched day: if we're looking at today's date but
  // logState.dayKey doesn't match today's actual weekday, and nothing has
  // been entered yet (so there's genuinely nothing to lose), correct it
  // automatically instead of silently showing the wrong Program day.
  if(!editingId && !logState.dayOverride && logState.date === todayISO() && logState.dayKey !== plannedDayName(todayISO())){
    const nothingEntered = logState.exercises.every(ex => ex.sets.every(s => !s.weight && !s.reps && !s.note));
    if(nothingEntered){
      resetLogForDay(plannedDayName(todayISO()));
    }
  }
  const day = PLAN[logState.dayKey];
  let html = `<div id="restTimerBar" style="margin-bottom:14px;"></div>`;
  if(editingId){
    html += `<div class="card" style="border-color:var(--brass);display:flex;justify-content:space-between;align-items:center;">
      <span class="eyebrow" style="color:var(--brass);">Editing session</span>
      <button id="cancelEditBtn" style="background:none;border:none;color:var(--text-faint);font-family:var(--font-mono);font-size:11px;">Cancel</button>
    </div>`;
  }
  html += `<div class="field" style="margin-bottom:10px;"><label>Date</label><div style="overflow:hidden;border-radius:7px;"><input type="date" id="logDate" value="${logState.date}" style="border-radius:7px;"></div></div>
  <div class="field" style="margin-bottom:14px;"><label>Day</label>
    <select id="logDay">${DAY_ORDER.map(d=>`<option value="${d}" ${d===logState.dayKey?'selected':''}>${d} — ${PLAN[d].label}</option>`).join('')}</select>
  </div>`;
  html += renderDeloadBanner(logState.date);
  html += renderPartialBanner();
  html += renderReminderBanner();

  const existingForDate = editingId ? [] : sessions.filter(s=>s.date===logState.date);
  const showLoggedNotice = existingForDate.length > 0 && !dismissedLoggedNotice[logState.date];
  if(showLoggedNotice){
    main.innerHTML = html + `
      <div class="card" style="border-color:var(--sage);">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
          <span style="color:var(--sage);font-size:16px;">&#10003;</span>
          <span style="font-family:var(--font-display);font-weight:600;font-size:14px;">Workout logged for ${formatAU(logState.date)}</span>
        </div>
        ${existingForDate.map(s=>`
          <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--border);">
            <div>
              <div style="font-size:13px;">${escapeHtml(s.dayLabel)}${s.partial?' <span style="font-family:var(--font-mono);font-size:10px;color:var(--rust);">(partial)</span>':''}</div>
              <div style="font-size:11px;color:var(--text-faint);">${(s.exercises||[]).map(e=>e.name).join(', ') || (s.cardio ? s.cardio.type+' '+(s.cardio.distance||'')+'km' : '')}</div>
            </div>
            <button class="viewLoggedBtn" data-id="${s.id}" style="background:none;border:1px solid var(--border);color:var(--brass);border-radius:6px;padding:6px 10px;font-size:11px;font-family:var(--font-mono);flex-shrink:0;">EDIT</button>
          </div>
        `).join('')}
        <button id="logAnotherBtn" class="pill" style="width:100%;padding:11px;margin-top:12px;border-style:dashed;">+ Log another session for this day</button>
      </div>
    `;
    main.querySelectorAll('.viewLoggedBtn').forEach(b=>{
      b.onclick = ()=>{
        const s = sessions.find(x=>x.id===b.dataset.id);
        if(s) loadSessionForEditing(s);
        renderLog(main);
      };
    });
    document.getElementById('logAnotherBtn').onclick = ()=>{
      dismissedLoggedNotice[logState.date] = true;
      renderLog(main);
    };
    document.getElementById('logDate').onchange = e=>{
      logState.date = e.target.value;
      resetLogForDay(plannedDayName(e.target.value));
      renderLog(main);
    };
    document.getElementById('logDay').onchange = e=>{
    // A manual choice (e.g. doing tomorrow's weights today, or a run on a lift
    // day) must stick — the stale-day self-heal was snapping it back.
    resetLogForDay(e.target.value);
    logState.dayOverride = e.target.value !== plannedDayName(logState.date);
    renderLog(main);
  };
    wireDeloadBanner();
    wirePartialBanner(main);
    renderRestTimerBar();
    return;
  }

  if(day.type !== 'lift'){
    html += `<div class="card"><div class="section-label">${day.type==='cardio'?'Run':'Recovery'}</div><div style="font-size:13px;color:var(--text-dim);">${day.desc}</div></div>`;
  }

  html += `<div class="row2" style="margin-bottom:14px;">
    <div class="field"><label>Warm-up</label><input type="text" id="logWarmup" autocomplete="off" placeholder="Optional" value="${escapeAttr(logState.warmup)}"></div>
    <div class="field"><label>Duration (min)</label><input type="text" inputmode="numeric" id="logDuration" autocomplete="off" placeholder="Optional" value="${escapeAttr(logState.duration||'')}"></div>
  </div>`;

  if(day.type === 'lift'){
    html += `<div class="section-label">Exercises</div>`;
    logState.exercises.forEach(ex=>{ html += renderExerciseCard(ex); });
    html += `<button class="pill" id="addExerciseBtn" style="width:100%;padding:12px;margin-bottom:10px;border-style:dashed;">+ Add exercise</button>`;
    if(editingId){
      html += `<button class="pill" id="addRemainingBtn" style="width:100%;padding:12px;margin-bottom:14px;border-style:dashed;">+ Add remaining exercises from today's plan</button>`;
    } else {
      html += `<button class="pill" id="copyLastWorkoutBtn" style="width:100%;padding:12px;margin-bottom:14px;border-style:dashed;">&#128203; Copy last ${escapeHtml(logState.dayKey)}'s workout</button>`;
    }
  }

  html += `<div class="section-label" style="display:flex;justify-content:space-between;align-items:center;">
    <span>Run / walk</span>
    <button id="toggleCardioBtn" style="background:none;border:none;color:${logState.cardio.active?'var(--brass)':'var(--text-faint)'};font-family:var(--font-mono);font-size:11px;">${logState.cardio.active?'REMOVE':'+ ADD'}</button>
  </div>`;
  if(logState.cardio.active){
    html += `<div class="card">
      <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
        <button class="pill ${logState.cardio.type==='Run'?'active':''}" data-cardio-type="Run">RUN</button>
        <button class="pill ${logState.cardio.type==='Walk'?'active':''}" data-cardio-type="Walk">WALK</button>
        <button class="pill ${logState.cardio.type==='Bike'?'active':''}" data-cardio-type="Bike">BIKE</button>
      </div>
      <div class="row2">
        <div class="field"><label>Distance (km)</label><input type="text" inputmode="decimal" id="cardioDist" autocomplete="off" value="${escapeAttr(logState.cardio.distance)}" placeholder="km"></div>
        <div class="field"><label>Time (mm:ss)</label><input type="text" id="cardioTime" autocomplete="off" value="${escapeAttr(logState.cardio.time)}" placeholder="mm:ss"></div>
      </div>
      <div class="field" style="margin-top:10px;"><label>Notes</label><input type="text" id="cardioNote" autocomplete="off" value="${escapeAttr(logState.cardio.note)}" placeholder="Effort, how it felt…"></div>
    </div>`;
  }

  html += `<div class="field" style="margin:14px 0;"><label>Session notes</label><textarea id="logNote" rows="2" placeholder="Niggles, form notes…">${escapeHtml(logState.note)}</textarea></div>`;

  main.innerHTML = html;
  const dateInput = document.getElementById('logDate');
  const syncDateToDay = e=>{
    const v = e.target.value;
    if(!v || v === logState.date) return;
    logState.date = v;
    const matchingDay = plannedDayName(v);
    resetLogForDay(matchingDay);
    renderLog(main);
  };
  dateInput.onchange = syncDateToDay;
  dateInput.oninput = syncDateToDay;
  document.getElementById('logDay').onchange = e=>{
    // A manual choice (e.g. doing tomorrow's weights today, or a run on a lift
    // day) must stick — the stale-day self-heal was snapping it back.
    resetLogForDay(e.target.value);
    logState.dayOverride = e.target.value !== plannedDayName(logState.date);
    renderLog(main);
  };
  document.getElementById('logWarmup').oninput = e=>{ logState.warmup = e.target.value; debouncedSaveDraft(); };
  document.getElementById('logDuration').oninput = e=>{ logState.duration = e.target.value; debouncedSaveDraft(); };
  const noteEl = document.getElementById('logNote'); if(noteEl) noteEl.oninput = e=>{ logState.note = e.target.value; debouncedSaveDraft(); };
  const addExBtn = document.getElementById('addExerciseBtn');
  if(addExBtn) addExBtn.onclick = ()=>{ logState.exercises.push({id:uid(), name:'', originalName:'', target:'', hero:false, custom:true, sets:[]}); renderLog(main); };
  const addRemainingBtn = document.getElementById('addRemainingBtn');
  if(addRemainingBtn) addRemainingBtn.onclick = ()=>openAddRemainingPicker(main);
  const copyLastBtn = document.getElementById('copyLastWorkoutBtn');
  if(copyLastBtn) copyLastBtn.onclick = ()=>{
    const hasData = logState.exercises.some(ex=>ex.sets.some(s=>s.weight||s.reps||s.note));
    if(hasData && !confirm("Replace your current exercise list with last time's workout for this day? Anything already entered here will be lost.")) return;
    const copiedDate = copyLastWorkoutForDay();
    if(!copiedDate){ showToast('No previous session found for this day'); return; }
    showToast(`Copied from ${formatAU(copiedDate)}`);
    renderLog(main);
  };
  document.getElementById('toggleCardioBtn').onclick = ()=>{ logState.cardio.active = !logState.cardio.active; renderLog(main); };
  document.querySelectorAll('[data-cardio-type]').forEach(b=>{ b.onclick = ()=>{ logState.cardio.type = b.dataset.cardioType; renderLog(main); }; });
  const cd = document.getElementById('cardioDist'); if(cd) cd.oninput = e=>{ logState.cardio.distance = e.target.value; debouncedSaveDraft(); };
  const ct = document.getElementById('cardioTime'); if(ct) ct.oninput = e=>{ logState.cardio.time = e.target.value; debouncedSaveDraft(); };
  const cn = document.getElementById('cardioNote'); if(cn) cn.oninput = e=>{ logState.cardio.note = e.target.value; debouncedSaveDraft(); };
  wireExerciseCards(main);
  // Belt and braces: also commit on change/blur/composition end, which cover
  // field edits that don't produce a normal `input` event.
  if(!main.dataset.flushWired){
    main.dataset.flushWired = '1';
    ['change','focusout','compositionend','keyup'].forEach(evt=>main.addEventListener(evt, e=>{
      if(e.target && e.target.classList && e.target.classList.contains('set-field')){ flushSetInputsToState(); debouncedSaveDraft(); }
    }, true));
  }
  const cancelBtn = document.getElementById('cancelEditBtn');
  if(cancelBtn) cancelBtn.onclick = ()=>{ editingId = null; logState.date = todayISO(); resetLogForDay(plannedDayName(todayISO())); logState.warmup=''; logState.note=''; logState.duration=''; clearDraft(); renderLog(main); };
  wireDeloadBanner();
  wirePartialBanner(main);
  renderRestTimerBar();
}

// ---------- UNFINISHED (PARTIAL) WORKOUTS ----------
// Partial saves from an earlier day are flagged on the Log page and prompted
// once per day so they don't sit half-done forever.
function pendingPartials(){
  const today = todayISO();
  return sessions.filter(x=>x.partial && x.date < today && x.id !== editingId)
    .sort((a,b)=>b.date.localeCompare(a.date));
}
function renderPartialBanner(){
  return pendingPartials().map(x=>`<div class="card" style="border-color:var(--rust);margin-bottom:14px;">
    <div style="font-size:13px;margin-bottom:8px;"><span style="color:var(--rust);">&#9888;&#65039; Unfinished workout</span> — ${escapeHtml(x.dayLabel)}, ${formatAU(x.date)}. It was saved as partial and never completed.</div>
    <button class="finishPartialBtn" data-id="${x.id}" style="background:var(--rust);border:none;color:#fff;border-radius:8px;padding:9px 14px;font-family:var(--font-mono);font-size:12px;">Open &amp; finish</button>
  </div>`).join('');
}
function wirePartialBanner(main){
  main.querySelectorAll('.finishPartialBtn').forEach(b=>{
    b.onclick = ()=>{
      const x = sessions.find(y=>y.id===b.dataset.id);
      if(x){ loadSessionForEditing(x); renderLog(main); }
    };
  });
}
const PARTIAL_PROMPT_KEY = 'core-performance-partial-prompted';
function checkPartialPrompt(){
  if(editingId) return;
  const p = pendingPartials();
  if(!p.length) return;
  try{
    if(localStorage.getItem(PARTIAL_PROMPT_KEY) === todayISO()) return;
    localStorage.setItem(PARTIAL_PROMPT_KEY, todayISO());
  }catch(e){}
  const x = p[0];
  const extra = p.length > 1 ? ` (and ${p.length-1} more)` : '';
  if(confirm(`You have an unfinished workout: ${x.dayLabel} (${formatAU(x.date)})${extra}.\n\nOK = open it and finish\nCancel = leave it for now`)){
    loadSessionForEditing(x);
    view = 'log';
    renderAll();
  }
}
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState === 'visible') setTimeout(checkPartialPrompt, 400); });

// ---------- LINKED EXERCISE NAMES (same slot, different equipment/name) ----------
const EXERCISE_GROUPS_KEY = 'core-performance-exercise-groups';
let exerciseGroups = [];
function loadExerciseGroups(){
  try{
    const raw = localStorage.getItem(EXERCISE_GROUPS_KEY);
    if(raw) exerciseGroups = JSON.parse(raw);
  }catch(e){ exerciseGroups = []; }
}
function saveExerciseGroups(){
  try{ localStorage.setItem(EXERCISE_GROUPS_KEY, JSON.stringify(exerciseGroups)); }
  catch(e){ showToast("Couldn't save exercise link"); }
}
function linkExerciseNames(names){
  if(!names || names.length < 2) return;
  const keys = names.map(canonicalKey);
  let target = exerciseGroups.find(g=>g.names.some(n=>keys.includes(canonicalKey(n))));
  if(target){
    const existingKeys = new Set(target.names.map(canonicalKey));
    names.forEach(n=>{ if(!existingKeys.has(canonicalKey(n))) target.names.push(n); });
  } else {
    exerciseGroups.push({ id: uid(), names: [...names] });
  }
  saveExerciseGroups();
}
function groupNamesFor(name){
  const key = canonicalKey(name);
  const group = exerciseGroups.find(g=>g.names.some(n=>canonicalKey(n)===key));
  return group ? group.names : [name];
}

function getLastLoggedExercise(name, includeDeloadWeeks){
  const sorted = sessions.filter(x=>!x.partial).sort((a,b)=>b.date.localeCompare(a.date));
  const groupKeys = new Set(groupNamesFor(name).map(canonicalKey));
  for(const s of sorted){
    if(!includeDeloadWeeks && getPhaseForDate(s.date).deload) continue;
    const ex = (s.exercises||[]).find(e=>groupKeys.has(canonicalKey(e.name)));
    if(ex && ex.sets && ex.sets.length){
      return { date: s.date, sets: ex.sets, matchedName: ex.name };
    }
  }
  // If every logged instance happens to be from a deload week (e.g. this is
  // brand new), fall back to including them rather than showing nothing.
  if(!includeDeloadWeeks) return getLastLoggedExercise(name, true);
  return null;
}
function lastTimeReference(name){
  const last = getLastLoggedExercise(name);
  if(!last) return null;
  const text = last.sets.map(s=>{
    const w = String(s.weight||'').trim();
    const hasWeight = w && !isNaN(parseFloat(w)) && !w.toLowerCase().includes('x');
    return hasWeight ? `${fmtWeight(w)} × ${s.reps||'–'}` : `${s.reps||'–'} reps`;
  }).join(', ');
  const viaName = (last.matchedName && canonicalKey(last.matchedName) !== canonicalKey(name)) ? last.matchedName : null;
  return { date: last.date, text, viaName };
}

function renderExerciseCard(ex){
  const idx = logState.exercises.findIndex(x=>x.id===ex.id);
  const isFirst = idx <= 0;
  const isLast = idx === logState.exercises.length - 1;
  let html = `<div class="card" data-ex-id="${ex.id}">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
      <div style="flex:1;">`;
  html += `<input class="ex-name-input" data-ex-id="${ex.id}" value="${escapeAttr(ex.name)}" placeholder="Exercise name" style="background:none;border:none;font-family:var(--font-display);font-weight:600;font-size:15px;color:var(--text);width:100%;padding:0;">`;
  if(!ex.custom && ex.target){
    html += `<div class="${ex.hero?'herobadge':'accbadge'}" style="display:inline-block;margin-top:4px;">${ex.target}${ex.hero?' · HERO':''}</div>`;
    if(getPhaseForDate(logState.date).deload){
      const dl = computeDeloadTarget(ex.target);
      const dw = computeDeloadWeightSuggestion(ex.name);
      if(dl) html += `<div style="font-family:var(--font-mono);font-size:10px;color:var(--steel);margin-top:3px;">Deload: ${escapeHtml(dl)}${dw!==null?` — try ${fmtWeight(dw)}`:''}</div>`;
    }
  }
  html += `<button class="warmupCalcBtn" data-ex-id="${ex.id}" data-ex-name="${escapeAttr(ex.name)}" style="display:block;background:none;border:none;color:var(--steel);font-size:11px;font-family:var(--font-mono);padding:0;margin-top:4px;">&#9889; Warm-up calc</button>`;
  html += `</div>
    <div style="display:flex;flex-direction:column;align-items:center;gap:2px;">
      <button class="moveExUpBtn" data-ex-id="${ex.id}" ${isFirst?'disabled':''} style="background:none;border:none;color:${isFirst?'var(--border)':'var(--text-faint)'};font-size:13px;padding:2px 6px;">&#9650;</button>
      <button class="moveExDownBtn" data-ex-id="${ex.id}" ${isLast?'disabled':''} style="background:none;border:none;color:${isLast?'var(--border)':'var(--text-faint)'};font-size:13px;padding:2px 6px;">&#9660;</button>
    </div>
    <button class="removeExBtn" data-ex-id="${ex.id}" style="background:none;border:none;color:var(--text-faint);font-size:16px;">&times;</button>
  </div>`;

  if(ex.name && ex.name.trim()){
    const lastTime = lastTimeReference(ex.name);
    if(lastTime){
      const viaNote = lastTime.viaName ? ` <span style="text-transform:none;">(as "${escapeHtml(lastTime.viaName)}")</span>` : '';
      html += `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px;margin-bottom:10px;font-size:12px;color:var(--brass);line-height:1.4;">
        <span style="font-family:var(--font-mono);font-size:10px;color:var(--text-faint);text-transform:uppercase;letter-spacing:0.04em;">Last time · ${formatAU(lastTime.date)}${viaNote}</span><br>
        ${escapeHtml(lastTime.text)}
      </div>`;
    }
  }

  ex.sets.forEach((s,i)=>{
    html += `<div class="setrow" data-ex-id="${ex.id}" data-set-id="${s.id}">
      <span class="idx">${i+1}</span>
      <input class="w set-field" data-field="weight" inputmode="decimal" autocorrect="off" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="kg" value="${escapeAttr(s.weight)}">
      <span style="color:var(--text-faint);font-size:12px;">×</span>
      <input class="r set-field" data-field="reps" inputmode="numeric" autocorrect="off" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="reps" value="${escapeAttr(s.reps)}">
      <select class="set-field" data-field="rir">
        <option value="">RIR</option>
        ${['0-1','1-2','3-4','Failure'].map(r=>`<option value="${r}" ${s.rir===r?'selected':''}>${r}</option>`).join('')}
      </select>
      <input class="n set-field" data-field="note" autocomplete="off" placeholder="note" value="${escapeAttr(s.note)}">
      <button class="removeSetBtn">&times;</button>
    </div>`;
  });
  html += `<button class="addset" data-ex-id="${ex.id}">+ Add set</button></div>`;
  return html;
}

function wireExerciseCards(main){
  let exNameRerenderTimer = null;
  main.querySelectorAll('.ex-name-input').forEach(inp=>{
    inp.oninput = e=>{
      const ex = logState.exercises.find(x=>x.id===inp.dataset.exId);
      if(ex){ ex.name = e.target.value; debouncedSaveDraft(); }
      clearTimeout(exNameRerenderTimer);
      exNameRerenderTimer = setTimeout(()=>renderLog(main), 900);
    };
    // Once she's done editing the name (taps away), refresh the card so "Last
    // time", target/deload badges, and the warm-up calc button all recompute
    // against the new name — otherwise they keep showing the old exercise's
    // data since they were only rendered once, at the old name.
    inp.onblur = ()=>{ clearTimeout(exNameRerenderTimer); renderLog(main); };
  });
  main.querySelectorAll('.removeExBtn').forEach(btn=>{
    btn.onclick = ()=>{ logState.exercises = logState.exercises.filter(x=>x.id!==btn.dataset.exId); renderLog(main); };
  });
  main.querySelectorAll('.moveExUpBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const i = logState.exercises.findIndex(x=>x.id===btn.dataset.exId);
      if(i > 0){
        [logState.exercises[i-1], logState.exercises[i]] = [logState.exercises[i], logState.exercises[i-1]];
        debouncedSaveDraft();
        renderLog(main);
      }
    };
  });
  main.querySelectorAll('.moveExDownBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const i = logState.exercises.findIndex(x=>x.id===btn.dataset.exId);
      if(i >= 0 && i < logState.exercises.length-1){
        [logState.exercises[i], logState.exercises[i+1]] = [logState.exercises[i+1], logState.exercises[i]];
        debouncedSaveDraft();
        renderLog(main);
      }
    };
  });
  main.querySelectorAll('.warmupCalcBtn').forEach(btn=>{
    btn.onclick = ()=>openWarmupCalc(btn.dataset.exName);
  });
  main.querySelectorAll('.addset').forEach(btn=>{
    btn.onclick = ()=>{
      const ex = logState.exercises.find(x=>x.id===btn.dataset.exId);
      if(ex) ex.sets.push({id:uid(), weight:'', reps:'', rir:'', note:''});
      renderLog(main);
    };
  });
  main.querySelectorAll('.setrow').forEach(row=>{
    const exId = row.dataset.exId, setId = row.dataset.setId;
    row.querySelectorAll('.set-field').forEach(f=>{
      const ev = f.tagName === 'SELECT' ? 'onchange' : 'oninput';
      f[ev] = e=>{
        const ex = logState.exercises.find(x=>x.id===exId);
        const s = ex && ex.sets.find(x=>x.id===setId);
        if(s){ s[f.dataset.field] = e.target.value; debouncedSaveDraft(); }
      };
    });
    row.querySelector('.removeSetBtn').onclick = ()=>{
      const ex = logState.exercises.find(x=>x.id===exId);
      if(ex) ex.sets = ex.sets.filter(x=>x.id!==setId);
      renderLog(main);
    };
  });
}

// ---------- REST TIMER ----------
const REST_TIMER_KEY = 'core-performance-resttimer';
let restTimerInterval = null;
function saveRestTimerState(state){
  try{
    if(state) localStorage.setItem(REST_TIMER_KEY, JSON.stringify(state));
    else localStorage.removeItem(REST_TIMER_KEY);
  }catch(e){}
}
function loadRestTimerState(){
  try{
    const raw = localStorage.getItem(REST_TIMER_KEY);
    return raw ? JSON.parse(raw) : null;
  }catch(e){ return null; }
}
function ensureNotificationPermission(){
  if(!('Notification' in window)){
    showToast('This browser doesn\'t support notifications — you\'ll still get the in-app beep', 3000);
    return;
  }
  if(Notification.permission === 'default'){
    Notification.requestPermission().then(perm=>{
      if(perm === 'granted'){
        showToast('Notifications on — you\'ll get an alert when rest ends', 2200);
      } else {
        showToast('Notifications off — you\'ll only hear the beep while the app is open', 3200);
      }
    }).catch(()=>{});
  } else if(Notification.permission === 'denied'){
    showToast('Notifications are blocked for this app in your phone settings', 3200);
  }
}
function showRestNotification(){
  if(!('Notification' in window)) return;
  if(Notification.permission !== 'granted') return;
  try{
    new Notification("Rest's up!", { body: 'Time to get back to it.' });
  }catch(e){}
}
let restAudioCtx = null;
function unlockRestAudio(){
  try{
    if(!restAudioCtx) restAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(restAudioCtx.state === 'suspended') restAudioCtx.resume();
    // play a near-silent blip right now, synchronously within the tap, to fully unlock iOS audio
    const osc = restAudioCtx.createOscillator();
    const gain = restAudioCtx.createGain();
    osc.connect(gain); gain.connect(restAudioCtx.destination);
    gain.gain.setValueAtTime(0.0001, restAudioCtx.currentTime);
    osc.start(restAudioCtx.currentTime);
    osc.stop(restAudioCtx.currentTime + 0.05);
  }catch(e){}
}
function playRestTimerBeep(){
  try{
    if(!restAudioCtx) restAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if(restAudioCtx.state === 'suspended') restAudioCtx.resume();
    [0, 0.6, 1.2].forEach(delay=>{
      const osc = restAudioCtx.createOscillator();
      const gain = restAudioCtx.createGain();
      osc.connect(gain); gain.connect(restAudioCtx.destination);
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.18, restAudioCtx.currentTime + delay);
      osc.start(restAudioCtx.currentTime + delay);
      osc.stop(restAudioCtx.currentTime + delay + 0.35);
    });
  }catch(e){}
  if(navigator.vibrate) navigator.vibrate([200,100,200,100,200]);
  showRestNotification();
}
function restTimerTick(){
  const state = loadRestTimerState();
  if(!state) return;
  const remaining = Math.round((state.endTime - Date.now())/1000);
  const display = document.getElementById('restTimeDisplay');
  if(remaining > 0){
    if(display){ const mm = Math.floor(remaining/60), ss = remaining%60; display.textContent = `${mm}:${String(ss).padStart(2,'0')}`; }
  } else {
    if(display) display.textContent = "Rest's up!";
    if(!state.beeped){
      state.beeped = true;
      saveRestTimerState(state);
      playRestTimerBeep();
      setTimeout(()=>stopRestTimer(), 4000);
    }
  }
}
let restTimerAlarmTimeout = null;
// ---------- REST TIMER BACKGROUND PUSH (fires even fully backgrounded) ----------
// Fill in REST_TIMER_WORKER_URL after deploying the Cloudflare Worker in
// /worker (see worker/README.md for exact steps). Leave it blank and
// everything falls back to the in-app-only beep/notification as before.
const REST_TIMER_WORKER_URL = 'https://core-performance-worker.mrslizcrisp.workers.dev'; // e.g. 'https://core-performance-rest-timer.yourname.workers.dev'
const VAPID_PUBLIC_KEY = 'BPJNbcC1Ru-RkJV1MjW-uoyuZbvDwJ9icOu7aWcdrwvxyENkqxKN3GUIe7fMIaJYVraLDvqj3sZwR7eQ5uTosJw';

function urlBase64ToUint8Array(base64String){
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for(let i=0; i<rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}
let pushSubscription = null;
async function registerPushServiceWorker(){
  if(!('serviceWorker' in navigator) || !REST_TIMER_WORKER_URL) return;
  try{
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    if(Notification.permission === 'granted'){
      pushSubscription = await ensurePushSubscription(reg);
    }
  }catch(e){}
}
async function ensurePushSubscription(reg){
  try{
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with the old push key can't receive from the new
    // one — drop it and subscribe again.
    if(sub && sub.options && sub.options.applicationServerKey){
      const cur = new Uint8Array(sub.options.applicationServerKey);
      const want = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
      if(cur.length !== want.length || cur.some((v,i)=>v!==want[i])){ await sub.unsubscribe(); sub = null; }
    }
    if(!sub){
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }
    return sub;
  }catch(e){ return null; }
}
async function scheduleBackgroundRestAlarm(seconds, title, message){
  if(!REST_TIMER_WORKER_URL) return null;
  try{
    const reg = await navigator.serviceWorker.ready;
    pushSubscription = pushSubscription || await ensurePushSubscription(reg);
    if(!pushSubscription) return null;
    const res = await fetch(REST_TIMER_WORKER_URL + '/schedule', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: pushSubscription.toJSON ? pushSubscription.toJSON() : pushSubscription,
        delaySeconds: seconds,
        title: title || "Rest's up!",
        message: message || 'Time to get back to it.',
      }),
    });
    const data = await res.json();
    return data.id || null;
  }catch(e){ return null; }
}
async function cancelBackgroundRestAlarm(id){
  if(!REST_TIMER_WORKER_URL || !id) return;
  try{
    await fetch(REST_TIMER_WORKER_URL + '/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
  }catch(e){}
}

// ---------- DAILY WORKOUT REMINDER ----------
// Schedules a push for the chosen time on each of the next 7 training days
// (skipping rest days, and today if a workout is already logged). Re-run on
// app open, after completing a workout, and when the setting changes, so a
// logged day's reminder gets cancelled. In-app banner below is the fallback
// if push isn't available.
const REMINDER_IDS_KEY = 'core-performance-reminder-ids';
const REMINDER_DONE_KEY = 'core-performance-reminder-scheduled';
async function rescheduleDailyReminders(){
  try{
    const old = JSON.parse(localStorage.getItem(REMINDER_IDS_KEY) || '[]');
    for(const id of old) await cancelBackgroundRestAlarm(id);
    localStorage.removeItem(REMINDER_IDS_KEY);
  }catch(e){}
  if(!settings.reminderEnabled || !REST_TIMER_WORKER_URL) return;
  if(!('Notification' in window) || Notification.permission !== 'granted') return;
  const time = settings.reminderTime || '19:00';
  const ids = [];
  const today = todayISO();
  for(let i=0;i<7;i++){
    const iso = addDaysISO(today, i);
    const day = PLAN[plannedDayName(iso)];
    if(!day || day.type === 'rest') continue;
    if(i === 0 && sessions.some(x=>x.date===iso && !x.partial)) continue;
    const delay = Math.round((new Date(`${iso}T${time}:00`).getTime() - Date.now()) / 1000);
    if(delay < 60) continue;
    const id = await scheduleBackgroundRestAlarm(delay, 'Log your workout', "Don't forget to enter today's session.");
    if(id) ids.push(id);
  }
  try{
    localStorage.setItem(REMINDER_IDS_KEY, JSON.stringify(ids));
    localStorage.setItem(REMINDER_DONE_KEY, today + '|' + time);
  }catch(e){}
}
function rescheduleDailyRemindersIfStale(){
  if(!settings.reminderEnabled) return;
  let done = null;
  try{ done = localStorage.getItem(REMINDER_DONE_KEY); }catch(e){}
  if(done !== todayISO() + '|' + (settings.reminderTime || '19:00')) rescheduleDailyReminders();
}
function renderReminderBanner(){
  if(!settings.reminderEnabled || editingId) return '';
  const today = todayISO();
  if(logState.date !== today) return '';
  const day = PLAN[plannedDayName(today)];
  if(!day || day.type === 'rest') return '';
  if(sessions.some(x=>x.date===today && !x.partial)) return '';
  const now = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date());
  if(now < (settings.reminderTime || '19:00')) return '';
  return `<div class="card" style="border-color:var(--sage);margin-bottom:14px;font-size:13px;color:var(--sage);">&#128276; Reminder: you haven't logged today's workout yet.</div>`;
}

function startRestTimer(seconds){
  ensureNotificationPermission();
  saveRestTimerState({ endTime: Date.now() + seconds*1000, beeped:false, pushAlarmId:null });
  renderRestTimerBar();
  if(restTimerAlarmTimeout) clearTimeout(restTimerAlarmTimeout);
  restTimerAlarmTimeout = setTimeout(()=>{
    const state = loadRestTimerState();
    if(state && !state.beeped){
      state.beeped = true;
      saveRestTimerState(state);
      playRestTimerBeep();
    }
  }, seconds*1000);
  scheduleBackgroundRestAlarm(seconds).then(id=>{
    if(!id) return;
    const state = loadRestTimerState();
    if(state){ state.pushAlarmId = id; saveRestTimerState(state); }
  });
}
function adjustRestTimer(deltaSeconds){
  const state = loadRestTimerState();
  if(!state) return;
  state.endTime += deltaSeconds*1000;
  state.beeped = false;
  const oldAlarmId = state.pushAlarmId;
  state.pushAlarmId = null;
  saveRestTimerState(state);
  restTimerTick();
  if(restTimerAlarmTimeout) clearTimeout(restTimerAlarmTimeout);
  const remainingMs = Math.max(0, state.endTime - Date.now());
  restTimerAlarmTimeout = setTimeout(()=>{
    const s = loadRestTimerState();
    if(s && !s.beeped){
      s.beeped = true;
      saveRestTimerState(s);
      playRestTimerBeep();
    }
  }, remainingMs);
  if(oldAlarmId) cancelBackgroundRestAlarm(oldAlarmId);
  scheduleBackgroundRestAlarm(Math.round(remainingMs/1000)).then(id=>{
    if(!id) return;
    const s = loadRestTimerState();
    if(s){ s.pushAlarmId = id; saveRestTimerState(s); }
  });
}
function stopRestTimer(){
  const state = loadRestTimerState();
  if(state && state.pushAlarmId) cancelBackgroundRestAlarm(state.pushAlarmId);
  saveRestTimerState(null);
  if(restTimerAlarmTimeout){ clearTimeout(restTimerAlarmTimeout); restTimerAlarmTimeout = null; }
  renderRestTimerBar();
}
// Bold, high-contrast treatment (solid brass background, dark text) so this
// reads as a distinct toolbar rather than blending into the rest of the page.
function renderRestTimerBar(){
  const bar = document.getElementById('restTimerBar');
  if(!bar){
    if(restTimerInterval){ clearInterval(restTimerInterval); restTimerInterval = null; }
    return;
  }
  const state = loadRestTimerState();
  if(state){
    bar.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--brass);border-radius:10px;padding:10px 14px;">
      <button id="restMinusBtn" style="background:rgba(10,31,26,0.15);border:none;color:#0A1F1A;border-radius:8px;padding:9px 13px;font-family:var(--font-mono);font-weight:600;font-size:13px;">-15</button>
      <div style="flex:1;text-align:center;">
        <div id="restTimeDisplay" style="font-family:var(--font-display);font-weight:700;font-size:26px;color:#0A1F1A;"></div>
        <div style="font-size:10px;color:#0A1F1A;opacity:0.7;font-family:var(--font-mono);text-transform:uppercase;letter-spacing:0.06em;">Rest</div>
      </div>
      <button id="restPlusBtn" style="background:rgba(10,31,26,0.15);border:none;color:#0A1F1A;border-radius:8px;padding:9px 13px;font-family:var(--font-mono);font-weight:600;font-size:13px;">+15</button>
      <button id="restStopBtn" style="background:none;border:none;color:#0A1F1A;font-size:20px;padding:4px 8px;font-weight:700;">&times;</button>
    </div>`;
    document.getElementById('restMinusBtn').onclick = ()=>adjustRestTimer(-15);
    document.getElementById('restPlusBtn').onclick = ()=>adjustRestTimer(15);
    document.getElementById('restStopBtn').onclick = ()=>stopRestTimer();
    restTimerTick();
    if(!restTimerInterval) restTimerInterval = setInterval(restTimerTick, 500);
  } else {
    if(restTimerInterval){ clearInterval(restTimerInterval); restTimerInterval = null; }
    bar.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;background:var(--brass);border-radius:10px;padding:10px 14px;">
      <span style="font-size:11px;color:#0A1F1A;opacity:0.75;font-family:var(--font-mono);font-weight:600;text-transform:uppercase;letter-spacing:0.06em;margin-right:2px;">&#9201; Rest</span>
      ${[60,90,120,180].map(s=>`<button class="restPresetBtn" data-s="${s}" style="background:rgba(10,31,26,0.15);border:none;color:#0A1F1A;border-radius:8px;padding:8px 14px;font-family:var(--font-mono);font-weight:600;font-size:13px;">${s}s</button>`).join('')}
    </div>`;
    bar.querySelectorAll('.restPresetBtn').forEach(b=>{
      b.onclick = ()=>{ unlockRestAudio(); startRestTimer(parseInt(b.dataset.s,10)); };
    });
  }
}

// ---------- WARM-UP CALCULATOR ----------
// Parses a target string like '4x5–8' or '3–4x4–6' and returns a deload version
// per the app's own rule: halve sets, ~65% load. Returns null for anything that
// doesn't match the sets-x-reps pattern (e.g. 'Core: 2 sets').
function computeDeloadTarget(target){
  if(!target) return null;
  const m = /^(\d+)(?:[–-](\d+))?\s*x\s*(.+)$/i.exec(target.trim());
  if(!m) return null;
  const lo = parseInt(m[1], 10);
  const hi = m[2] ? parseInt(m[2], 10) : lo;
  const avgSets = (lo + hi) / 2;
  const deloadSets = Math.max(1, Math.round(avgSets / 2));
  const repPart = m[3];
  return `≈${deloadSets}x${repPart} @ ~65% load`;
}
// Rounds a suggested weight to what's actually available. Dumbbells only come
// in 2.5kg jumps starting at 5kg (both gyms). Everything else (barbell, cable,
// machine) also rounds to 2.5kg — since barbell plates load symmetrically in
// pairs, the finest real total-weight increment with 1.25kg plates is 2.5kg,
// not 1.25kg, and this also avoids missing exercises like "Conventional
// deadlift" that are barbell by default but don't say so in the name.
function isDumbbellExercise(name){
  if(!name) return false;
  return /\bdb\b|dumbbell/i.test(name);
}
function roundToAvailableWeight(weight, exerciseName){
  if(weight <= 0) return 0;
  if(isDumbbellExercise(exerciseName)){
    return Math.max(5, Math.round(weight/2.5)*2.5);
  }
  return Math.round(weight/2.5)*2.5;
}
// Computes an actual deload weight in kg from the exercise's last logged top
// set, so the ~65% note isn't just a percentage she has to calculate herself.
function computeDeloadWeightSuggestion(exerciseName){
  const last = getLastLoggedExercise(exerciseName);
  if(!last) return null;
  const top = topWeight(last);
  if(top === null) return null;
  return roundToAvailableWeight(top*0.65, exerciseName);
}
function computeWarmupSets(workingWeight, exerciseName){
  const steps = [ {pct:0.4, reps:8}, {pct:0.6, reps:5}, {pct:0.8, reps:3} ];
  return steps.map(s=>({
    weight: roundToAvailableWeight(workingWeight*s.pct, exerciseName),
    reps: s.reps
  }));
}
function ensureWarmupOverlay(){
  let ov = document.getElementById('warmupOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'warmupOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:flex-end;justify-content:center;z-index:200;';
  ov.innerHTML = `
    <div style="background:var(--surface);border-radius:16px 16px 0 0;padding:20px;width:100%;max-width:480px;">
      <div style="font-family:var(--font-display);font-weight:600;font-size:16px;margin-bottom:4px;">Warm-up calculator</div>
      <div id="warmupExName" style="color:var(--text-faint);font-size:12px;margin-bottom:14px;font-family:var(--font-mono);"></div>
      <div class="field" style="margin-bottom:14px;"><label>Working weight (kg)</label>
        <input id="warmupWorkingWeight" type="number" step="0.5" inputmode="decimal" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;box-sizing:border-box;">
      </div>
      <div id="warmupResults" style="margin-bottom:16px;"></div>
      <button id="warmupCloseBtn" style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Close</button>
    </div>
  `;
  document.body.appendChild(ov);
  document.getElementById('warmupCloseBtn').onclick = ()=>{ ov.style.display='none'; };
  document.getElementById('warmupWorkingWeight').oninput = renderWarmupResults;
  return ov;
}
function renderWarmupResults(){
  const w = parseFloat(document.getElementById('warmupWorkingWeight').value);
  const box = document.getElementById('warmupResults');
  if(isNaN(w) || w<=0){ box.innerHTML = ''; return; }
  const exName = document.getElementById('warmupExName').textContent;
  const sets = computeWarmupSets(w, exName);
  box.innerHTML = sets.map((s,i)=>`
    <div style="display:flex;justify-content:space-between;padding:8px 0;${i>0?'border-top:1px solid var(--border);':''}">
      <span style="font-size:12px;color:var(--text-faint);">Warm-up ${i+1}</span>
      <span style="font-family:var(--font-mono);font-size:13px;">${fmtWeight(s.weight)} × ${s.reps}</span>
    </div>`).join('') + `
    <div style="display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid var(--border);">
      <span style="font-size:12px;color:var(--brass);">Working set</span>
      <span style="font-family:var(--font-mono);font-size:13px;color:var(--brass);">${fmtWeight(w)}</span>
    </div>`;
}
function openWarmupCalc(exName){
  const ov = ensureWarmupOverlay();
  document.getElementById('warmupExName').textContent = exName || '';
  const last = exName ? getLastLoggedExercise(exName) : null;
  let prefill = '';
  if(last){
    const weighted = last.sets.filter(s=>{ const w=parseFloat(s.weight); return !isNaN(w) && s.weight && !String(s.weight).toLowerCase().includes('x'); });
    if(weighted.length) prefill = Math.max(...weighted.map(s=>parseFloat(s.weight)));
  }
  document.getElementById('warmupWorkingWeight').value = prefill;
  renderWarmupResults();
  ov.style.display = 'flex';
}

function computeNewPRs(loggedExercises, excludeSessionId){
  const prs = [];
  loggedExercises.forEach(ex=>{
    const key = canonicalKey(ex.name);
    let priorBestWeight = 0;
    let priorBestVolume = 0; // best-ever total volume (weight×reps summed) in a single session
    const priorBestRepsAtWeight = new Map(); // weight -> most reps ever done at that exact weight
    sessions.forEach(s=>{
      if(s.id === excludeSessionId) return;
      (s.exercises||[]).forEach(e=>{
        if(canonicalKey(e.name) !== key) return;
        let sessionVolume = 0;
        (e.sets||[]).forEach(st=>{
          const w = parseFloat(st.weight);
          const r = parseInt(st.reps, 10);
          if(!isNaN(w) && w > priorBestWeight) priorBestWeight = w;
          if(!isNaN(w) && !isNaN(r)){
            const prevReps = priorBestRepsAtWeight.get(w) || 0;
            if(r > prevReps) priorBestRepsAtWeight.set(w, r);
            sessionVolume += w*r;
          }
        });
        if(sessionVolume > priorBestVolume) priorBestVolume = sessionVolume;
      });
    });
    const todaysBest = ex.sets.reduce((max,s)=>{
      const w = parseFloat(s.weight);
      return !isNaN(w) && w > max ? w : max;
    }, 0);
    const todaysVolume = ex.sets.reduce((sum,s)=>{
      const w = parseFloat(s.weight), r = parseInt(s.reps, 10);
      return (!isNaN(w) && !isNaN(r)) ? sum + w*r : sum;
    }, 0);
    if(todaysBest > 0 && todaysBest > priorBestWeight){
      prs.push({ name: ex.name, weight: todaysBest, type: 'weight' });
    } else {
      // No new weight PR this exercise — check for a rep PR: matching a weight
      // you've lifted before, but for more reps than you've ever done at it.
      let repPR = null;
      ex.sets.forEach(s=>{
        const w = parseFloat(s.weight);
        const r = parseInt(s.reps, 10);
        if(isNaN(w) || isNaN(r)) return;
        const prevReps = priorBestRepsAtWeight.get(w) || 0;
        if(prevReps > 0 && r > prevReps && (!repPR || r > repPR.reps)){
          repPR = { weight: w, reps: r, prevReps };
        }
      });
      if(repPR){
        prs.push({ name: ex.name, weight: repPR.weight, reps: repPR.reps, prevReps: repPR.prevReps, type: 'reps' });
      } else if(todaysVolume > 0 && priorBestVolume > 0 && todaysVolume > priorBestVolume){
        // No weight or rep PR either — but if this session's total volume for
        // this exercise beats your best-ever single session, that's still
        // real progress (e.g. an extra set), worth catching on its own.
        prs.push({ name: ex.name, volume: Math.round(todaysVolume), prevVolume: Math.round(priorBestVolume), type: 'volume' });
      }
    }
  });
  return prs;
}

function handleSave(mode){
  flushSetInputsToState();
  // A set counts as "having data" if ANY field was touched — weight, reps,
  // RIR, or note — not just weight/reps. Dropping on weight||reps alone was
  // silently discarding sets logged by RIR/note only (e.g. a failure set,
  // or a bodyweight set noted but not numbered), which is why a "filled"
  // set could still vanish on save.
  const setHasData = s => s.weight || s.reps || s.rir || s.note;

  // PARTIAL SAVE: store everything as it stands (including empty set rows) so
  // you can come back mid-workout. Stays on the Log page, keeps the session
  // open for editing, and is flagged until you tap Complete workout.
  if(mode === 'partial'){
    const exs = logState.exercises.filter(ex=>ex.name.trim()).map(ex=>({
      name: ex.name.trim(), tier: ex.hero?'hero':'accessory',
      sets: ex.sets.map(s=>({weight:s.weight||'', reps:s.reps||'', rir:s.rir||'', note:s.note||''})) }));
    const cardioOn = logState.cardio.active && (logState.cardio.distance || logState.cardio.time);
    if(!exs.some(ex=>ex.sets.some(setHasData)) && !cardioOn){ showToast('Nothing to save yet'); return; }
    const id = editingId || uid();
    const partialSession = {
      id, date: logState.date, dayKey: logState.dayKey,
      dayLabel: PLAN[logState.dayKey]?.label || logState.dayKey,
      warmup: logState.warmup.trim(), note: logState.note.trim(), duration: (logState.duration||'').trim(),
      exercises: exs, cardio: cardioOn ? {...logState.cardio} : null, partial: true,
    };
    sessions = [partialSession, ...sessions.filter(x=>x.id !== id)];
    saveData();
    editingId = id;
    saveDraft();
    showToast('Progress saved — tap Complete workout when you\'re done', 2600);
    renderAll();
    return;
  }

  // Before a full save, flag anything left empty so nothing is missed.
  const issues = [];
  logState.exercises.filter(ex=>ex.name.trim()).forEach(ex=>{
    const nm = ex.name.trim();
    if(!ex.sets.some(setHasData)){ if(ex.sets.length) issues.push(`${nm}: nothing logged`); return; }
    const anyWeight = ex.sets.some(x=>x.weight);
    ex.sets.forEach((st,i)=>{
      if(!setHasData(st)) issues.push(`${nm} set ${i+1}: empty`);
      else {
        if(!st.reps) issues.push(`${nm} set ${i+1}: no reps`);
        if(!st.weight && anyWeight) issues.push(`${nm} set ${i+1}: no weight`);
      }
    });
  });
  const loggedExercises = logState.exercises
    .filter(ex=>ex.name.trim() && ex.sets.some(setHasData))
    .map(ex=>({ name: ex.name.trim(), tier: ex.hero?'hero':'accessory',
      sets: ex.sets.filter(setHasData).map(s=>({weight:s.weight||'', reps:s.reps||'', rir:s.rir||'', note:s.note||''})) }));
  const hasCardio = logState.cardio.active && (logState.cardio.distance || logState.cardio.time);
  if(loggedExercises.length === 0 && !hasCardio){ showToast('Log at least one set or a run/walk first'); return; }
  if(issues.length){
    const shown = issues.slice(0,10).join('\n• ');
    const more = issues.length > 10 ? `\n…and ${issues.length-10} more` : '';
    if(!confirm(`Some boxes are empty:\n\n• ${shown}${more}\n\nOK = complete the workout anyway\nCancel = go back and fill them in`)) return;
  }
  const session = {
    id: editingId || uid(), date: logState.date, dayKey: logState.dayKey,
    dayLabel: PLAN[logState.dayKey]?.label || logState.dayKey,
    warmup: logState.warmup.trim(), note: logState.note.trim(), duration: (logState.duration||'').trim(),
    exercises: loggedExercises, cardio: hasCardio ? {...logState.cardio} : null,
  };
  const newPRs = computeNewPRs(loggedExercises, editingId);
  if(editingId){
    sessions = [session, ...sessions.filter(s=>s.id !== editingId)];
  } else {
    sessions = [session, ...sessions];
  }
  saveData();
  rescheduleDailyReminders();
  const achievedNow = checkGoalAchievements(loggedExercises, session.date);
  clearDraft();
  let toastMsg = editingId ? 'Session updated' : 'Session saved';
  let toastDuration = 1800;
  if(newPRs.length){
    const parts = newPRs.map(p=>{
      if(p.type === 'reps') return `${p.name} ${fmtWeight(p.weight)}×${p.reps} (was ×${p.prevReps})`;
      if(p.type === 'volume') return `${p.name} ${p.volume}kg total (was ${p.prevVolume}kg)`;
      return `${p.name} ${fmtWeight(p.weight)}`;
    });
    const hasWeightPR = newPRs.some(p=>p.type==='weight');
    const hasRepPR = newPRs.some(p=>p.type==='reps');
    const icon = hasWeightPR ? '🏆' : hasRepPR ? '💪' : '📈';
    const label = hasWeightPR ? 'New PR!' : hasRepPR ? 'Rep PR!' : 'Volume PR!';
    toastMsg = `${icon} ${label} ${parts.join(', ')}`;
    toastDuration = 3200;
  }
  showToast(toastMsg, toastDuration);
  editingId = null;
  logState.date = todayISO(); resetLogForDay(plannedDayName(todayISO())); logState.warmup=''; logState.note=''; logState.duration='';
  view = 'history';
  renderAll();
  if(achievedNow.length) showCelebration(achievedNow);
}

// ---------- HISTORY VIEW ----------
function loadSessionForEditing(s, fallbackDayKey){
  editingId = s.id;
  logState.date = s.date;
  logState.dayKey = PLAN[s.dayKey] ? s.dayKey : (fallbackDayKey || plannedDayName(todayISO()));
  logState.warmup = s.warmup || ''; logState.note = s.note || ''; logState.duration = s.duration || '';

  // Load exactly what was saved, in exact order, with no automatic merging
  // against the current Program. Re-merging on every reopen was the source of
  // exercises quietly duplicating or reordering across repeated edit/save
  // cycles. Use "+ Add remaining exercises from today's plan" (below the
  // exercise list) to pull in anything from the Program not logged yet.
  logState.exercises = (s.exercises||[]).map(ex=>{
    const tmplMatch = (PLAN[logState.dayKey]?.exercises||[]).find(t=>t.name===ex.name);
    return {
      id: uid(),
      name: ex.name,
      target: tmplMatch ? tmplMatch.target : (ex.target || ''),
      hero: tmplMatch ? tmplMatch.hero : !!(ex.hero || ex.tier==='hero'),
      custom: !tmplMatch,
      sets: (ex.sets||[]).map(st=>({id:uid(), weight:st.weight||'', reps:st.reps||'', rir:st.rir||'', note:st.note||''}))
    };
  });
  logState.cardio = s.cardio ? {...s.cardio, active:true} : {active:false,type:'Run',distance:'',time:'',note:''};
}
function ensureAddRemainingOverlay(){
  let ov = document.getElementById('addRemainingOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'addRemainingOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:flex-end;justify-content:center;z-index:200;';
  document.body.appendChild(ov);
  return ov;
}
// Finds the most recent PAST session logged for a given Program day (e.g. the
// last time you actually did a "Wednesday" session), so you can pull in
// exactly what you did last time — including any swaps/extras — rather than
// starting from the generic Program template.
function getLastSessionForDay(dayKey, beforeDate){
  const matches = sessions
    .filter(s => s.dayKey === dayKey && s.date < beforeDate && !s.partial)
    .sort((a,b) => b.date.localeCompare(a.date));
  return matches[0] || null;
}
function copyLastWorkoutForDay(){
  const last = getLastSessionForDay(logState.dayKey, logState.date);
  if(!last) return null;
  const fullTemplate = emptyExercisesFor(logState.dayKey);
  logState.exercises = (last.exercises||[]).map(ex=>{
    const tmplMatch = fullTemplate.find(t=>t.name===ex.name);
    return {
      id: uid(),
      name: ex.name,
      target: tmplMatch ? tmplMatch.target : '',
      hero: tmplMatch ? tmplMatch.hero : !!(ex.tier==='hero'),
      custom: !tmplMatch,
      // Exercise structure only — empty sets, ready for today's actual numbers.
      // "Last time" reference on each card still shows what you did last time.
      sets: (ex.sets||[]).map(()=>({ id: uid(), weight:'', reps:'', rir:'', note:'' }))
    };
  });
  return last.date;
}
function openAddRemainingPicker(main){
  const ov = ensureAddRemainingOverlay();
  const fullTemplate = emptyExercisesFor(logState.dayKey);
  const selected = new Set();
  function render(){
    ov.innerHTML = `<div style="background:var(--surface);border-radius:16px 16px 0 0;padding:20px 18px 24px;width:100%;max-width:480px;max-height:82vh;overflow-y:auto;">
      <div style="font-family:var(--font-display);font-weight:600;font-size:16px;margin-bottom:4px;">Add from today's plan</div>
      <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">Tick whichever ones you still need. Nothing gets added automatically — if you've renamed an exercise below (e.g. swapped equipment), just leave its original entry unticked.</div>
      ${fullTemplate.map((t,i)=>{
        const on = selected.has(i);
        return `<button class="addRemainingRow" data-idx="${i}" style="width:100%;display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--border);border-left:none;border-right:none;border-bottom:none;background:none;text-align:left;color:var(--text);">
          <span class="checkbox" style="width:16px;height:16px;border-radius:4px;border:1px solid ${on?'var(--brass)':'var(--border)'};background:${on?'var(--brass)':'none'};display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;font-size:10px;color:${on?'#0A1F1A':'transparent'};">&#10003;</span>
          <span style="flex:1;font-size:13px;">${escapeHtml(t.name)}${t.target?` <span style="color:var(--text-faint);font-family:var(--font-mono);font-size:11px;">${escapeHtml(t.target)}</span>`:''}</span>
        </button>`;
      }).join('')}
      <button id="confirmAddRemainingBtn" style="width:100%;padding:13px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:14px;margin-top:16px;">Add selected</button>
      <button id="cancelAddRemainingBtn" style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--border);background:none;color:var(--text-faint);font-family:var(--font-mono);font-size:12px;margin-top:10px;">Cancel</button>
    </div>`;
    ov.querySelectorAll('.addRemainingRow').forEach(btn=>{
      btn.onclick = ()=>{
        const idx = parseInt(btn.dataset.idx, 10);
        if(selected.has(idx)) selected.delete(idx); else selected.add(idx);
        render();
      };
    });
    document.getElementById('cancelAddRemainingBtn').onclick = ()=>{ ov.style.display='none'; };
    document.getElementById('confirmAddRemainingBtn').onclick = ()=>{
      if(selected.size===0){ showToast('Select at least one exercise'); return; }
      [...selected].forEach(idx=>{ logState.exercises.push(fullTemplate[idx]); });
      ov.style.display='none';
      showToast(`Added ${selected.size} exercise${selected.size!==1?'s':''}`);
      renderLog(main);
    };
  }
  render();
  ov.style.display = 'flex';
}

let expandedGroups = {};
function isoWeekInfo(dateStr){
  const d = new Date(dateStr+'T00:00:00');
  const target = new Date(d.valueOf());
  const dayNr = (d.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = new Date(target.getFullYear(),0,4);
  const diff = target - firstThursday;
  const week = 1 + Math.round(diff / (7*24*3600*1000));
  return { isoYear: target.getFullYear(), week };
}
const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

function renderSessionCardHtml(s){
  const open = !!expandedHistory[s.id];
  let body = '';
  if(open){
    if(s.warmup) body += `<div style="font-size:12px;color:var(--text-dim);margin-bottom:8px;">Warm-up: ${escapeHtml(s.warmup)}</div>`;
    (s.exercises||[]).forEach(ex=>{
      body += `<div class="exname">${escapeHtml(ex.name)}</div><div class="chiprow">`;
      (ex.sets||[]).forEach(st=>{
        body += `<span class="chip">${fmtWeight(st.weight)} × ${st.reps||'–'}${st.rir?' · '+st.rir:''}</span>`;
      });
      body += `</div>`;
    });
    if(s.cardio) body += `<div style="font-family:var(--font-mono);font-size:12px;color:var(--steel);margin-bottom:8px;">${s.cardio.type}: ${s.cardio.distance||'–'}km ${s.cardio.time?'in '+s.cardio.time:''}</div>`;
    if(s.note) body += `<div style="font-size:12px;color:var(--text-dim);">Notes: ${escapeHtml(s.note)}</div>`;
    body += `<div class="histactions"><button class="editSessionBtn" data-id="${s.id}" style="color:var(--brass);">EDIT</button><button class="deleteSessionBtn" data-id="${s.id}" style="color:var(--rust);">DELETE</button></div>`;
  }
  return `<div class="card" style="margin-left:14px;">
    <button class="histhead" data-id="${s.id}">
      <div><div class="histdate">${formatAU(s.date)}</div><div class="histlabel">${escapeHtml(s.dayLabel)}${s.partial?' <span style="font-family:var(--font-mono);font-size:10px;color:var(--rust);border:1px solid var(--rust);border-radius:4px;padding:1px 5px;vertical-align:middle;">PARTIAL</span>':''}</div></div>
      <span style="color:var(--text-faint);">${open?'&#9650;':'&#9660;'}</span>
    </button>
    <div class="histbody ${open?'show':''}">${body}</div>
  </div>`;
}

function groupHeaderHtml(key, label, count, level){
  const open = !!expandedGroups[key];
  const pad = level * 10;
  const size = level===0 ? '15px' : level===1 ? '14px' : '13px';
  return `<button class="grouphead" data-key="${key}" style="width:100%;display:flex;justify-content:space-between;align-items:center;background:var(--surface);border:1px solid var(--border);border-radius:9px;padding:10px 14px;margin-left:${pad}px;margin-bottom:6px;">
    <span style="font-family:var(--font-display);font-weight:600;font-size:${size};">${escapeHtml(label)}</span>
    <span style="display:flex;align-items:center;gap:8px;">
      <span class="eyebrow">${count} session${count!==1?'s':''}</span>
      <span style="color:var(--text-faint);">${open?'&#9650;':'&#9660;'}</span>
    </span>
  </button>`;
}

function renderHistory(main){
  const sorted = [...sessions].sort((a,b)=>b.date.localeCompare(a.date));
  const importBtn = `<button id="importNotesBtn" class="pill active" style="padding:6px 14px;margin-bottom:14px;">Import from notes</button>`;
  if(sorted.length === 0){ main.innerHTML = importBtn + `<div class="emptystate">No sessions yet. Head to Log to add your first one, or import old notes above.</div>`; wireImportButton(main); return; }

  // Build nested groups: year -> month -> isoWeek -> sessions
  const years = {};
  sorted.forEach(s=>{
    const y = s.date.slice(0,4);
    const monthIdx = parseInt(s.date.slice(5,7),10) - 1;
    const { week } = isoWeekInfo(s.date);
    years[y] = years[y] || {};
    years[y][monthIdx] = years[y][monthIdx] || {};
    years[y][monthIdx][week] = years[y][monthIdx][week] || [];
    years[y][monthIdx][week].push(s);
  });

  let html = importBtn;
  Object.keys(years).sort((a,b)=>b.localeCompare(a)).forEach(y=>{
    const yearKey = `y-${y}`;
    const yearCount = Object.values(years[y]).reduce((a,m)=>a+Object.values(m).reduce((a2,w)=>a2+w.length,0),0);
    html += groupHeaderHtml(yearKey, y, yearCount, 0);
    if(expandedGroups[yearKey]){
      Object.keys(years[y]).sort((a,b)=>b-a).forEach(m=>{
        const monthKey = `${yearKey}-m-${m}`;
        const monthCount = Object.values(years[y][m]).reduce((a,w)=>a+w.length,0);
        html += groupHeaderHtml(monthKey, MONTH_NAMES[m], monthCount, 1);
        if(expandedGroups[monthKey]){
          Object.keys(years[y][m]).sort((a,b)=>b-a).forEach(w=>{
            const weekKey = `${monthKey}-w-${w}`;
            const weekSessions = years[y][m][w];
            html += groupHeaderHtml(weekKey, `Week ${w}`, weekSessions.length, 2);
            if(expandedGroups[weekKey]){
              weekSessions.forEach(s=>{ html += renderSessionCardHtml(s); });
            }
          });
        }
      });
    }
  });

  main.innerHTML = html;
  main.querySelectorAll('.grouphead').forEach(b=>{
    b.onclick = ()=>{ expandedGroups[b.dataset.key] = !expandedGroups[b.dataset.key]; renderHistory(main); };
  });
  main.querySelectorAll('.histhead').forEach(b=>{
    b.onclick = ()=>{ expandedHistory[b.dataset.id] = !expandedHistory[b.dataset.id]; renderHistory(main); };
  });
  main.querySelectorAll('.deleteSessionBtn').forEach(b=>{
    b.onclick = ()=>{ sessions = sessions.filter(s=>s.id!==b.dataset.id); saveData(); renderHistory(main); };
  });
  main.querySelectorAll('.editSessionBtn').forEach(b=>{
    b.onclick = ()=>{
      const s = sessions.find(x=>x.id===b.dataset.id);
      if(!s) return;
      loadSessionForEditing(s);
      view = 'log';
      renderAll();
      showToast('Editing session — save to update');
    };
  });
  wireImportButton(main);
}

// ---------- IMPORT FROM NOTES ----------
let importPreview = [];
function wireImportButton(main){
  const btn = document.getElementById('importNotesBtn');
  if(btn) btn.onclick = ()=>renderImportForm(main);
}
function renderImportForm(main){
  main.innerHTML = `
    <div class="section-label">Import from notes</div>
    <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:12px;">
      Paste your training notes below. Start each session with a date on its own line (e.g. "18/3" or "18/3/26"), then list what you did underneath, one exercise per line. Separate sessions with a blank line.
    </div>
    <div class="field" style="margin-bottom:12px;max-width:140px;"><label>Starting year</label><input type="number" id="importYearInput" autocomplete="off" value="${new Date().getFullYear()}"></div>
    <div style="font-size:11px;color:var(--text-faint);margin-bottom:10px;">If your notes cross into a new year (e.g. Oct through March), the year rolls forward automatically as the months move backward — no need to type it per session.</div>
    <textarea id="importTextarea" rows="12" placeholder="18/3
Bench press 60kg 8, 8, 6
Lat pulldown 70kg 10, 10

19/3: 5km run 24:30" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:10px;font-family:var(--font-mono);font-size:13px;margin-bottom:12px;"></textarea>
    <div style="display:flex;gap:10px;">
      <button id="cancelImportBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Cancel</button>
      <button id="parseImportBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Parse notes</button>
    </div>
  `;
  document.getElementById('cancelImportBtn').onclick = ()=>renderHistory(main);
  document.getElementById('parseImportBtn').onclick = ()=>{
    const text = document.getElementById('importTextarea').value;
    const startYear = parseInt(document.getElementById('importYearInput').value) || new Date().getFullYear();
    importPreview = parseImportText(text, startYear);
    renderImportPreview(main);
  };
}
function parseImportText(text, startingYear){
  const blocks = text.split(/\n\s*\n/);
  const dateRe = /^(?:[A-Za-z]+\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[:;]?\s*(.*)$/;
  const results = [];
  let inferredYear = startingYear || new Date().getFullYear();
  let lastMonth = null;
  let lastIso = null;
  blocks.forEach(block=>{
    const lines = block.split('\n').map(l=>l.trim()).filter(l=>l);
    if(lines.length === 0) return;
    const m = dateRe.exec(lines[0]);
    if(!m) return;
    const [, day, month, yr, rest] = m;
    const monthNum = parseInt(month);
    let year;
    if(yr){
      year = yr.length===2 ? 2000+parseInt(yr) : parseInt(yr);
    } else {
      if(lastMonth !== null && monthNum < lastMonth - 1){
        inferredYear += 1;
      }
      year = inferredYear;
    }
    lastMonth = monthNum;
    const d = new Date(year, monthNum-1, parseInt(day));
    if(isNaN(d.getTime())) return;
    const iso = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const weekday = new Intl.DateTimeFormat('en-AU', { weekday:'long' }).format(d);
    const outOfOrder = lastIso && iso < lastIso;
    lastIso = iso;
    const contentLines = [];
    if(rest && rest.trim()) contentLines.push(rest.trim());
    contentLines.push(...lines.slice(1));
    const exercises = [];
    let cardio = null;
    contentLines.forEach(line=>{
      const low = line.toLowerCase();
      const looksCardio = /(run|walk|hike|bike|cycle|cycling)/.test(low) && !/\d+\s*(kg|lb)/.test(low);
      if(looksCardio && !cardio){
        const dm = /(\d+(?:\.\d+)?)\s*km/.exec(low);
        const tm = /(\d{1,2}:\d{2})/.exec(line);
        const cardioType = low.includes('run') ? 'Run' : /(bike|cycle|cycling)/.test(low) ? 'Bike' : 'Walk';
        cardio = { active:true, type: cardioType, distance: dm?dm[1]:'', time: tm?tm[1]:'', note: line };
        return;
      }
      const ex = parseExerciseLine(line);
      if(ex) exercises.push(ex);
    });
    results.push({
      id: 'import-'+iso+'-'+uid(), date: iso, dayKey: weekday,
      dayLabel: PLAN[weekday] ? PLAN[weekday].label : weekday,
      warmup:'', note:'', exercises, cardio, skip:false, outOfOrder,
    });
  });
  return results;
}
function parseExerciseLine(line){
  const numPattern = '\\d+(?:\\.\\d+)?';
  let name, rest;
  if(line.includes(':')){
    const idx = line.indexOf(':');
    name = line.slice(0, idx).replace(new RegExp(numPattern+'.*$'), '').trim().replace(/[-\s]+$/,'');
    rest = line.slice(idx+1).trim();
    if(!name) return null;
  } else {
    const m = line.match(/\d/);
    if(!m) return null;
    name = line.slice(0, m.index).trim().replace(/[-:\s]+$/,'');
    rest = line.slice(m.index);
    if(!name) return null;
  }
  const segments = rest.split(',').map(s=>s.trim()).filter(Boolean);
  const sets = [];
  let lastWeight = '';
  const weightRe = new RegExp(numPattern+'(?:x'+numPattern+')?\\s*(?:kg|lb)', 'i');
  const repsRe = new RegExp(numPattern+'(?:\\+'+numPattern+')?');
  segments.forEach(seg=>{
    const wm = weightRe.exec(seg);
    let weight = lastWeight, remainder = seg;
    if(wm){
      weight = wm[0].replace(/\s+/g,'');
      lastWeight = weight;
      remainder = (seg.slice(0,wm.index) + ' ' + seg.slice(wm.index+wm[0].length)).trim();
    }
    const rm = repsRe.exec(remainder);
    const reps = rm ? rm[0] : '';
    if(!reps && !wm) return;
    sets.push({ weight, reps, rir:'', note: seg });
  });
  if(sets.length === 0) return null;
  return { name, tier:'accessory', sets };
}
function renderImportPreview(main){
  if(importPreview.length === 0){
    main.innerHTML = `<div class="emptystate">Couldn't find any dated sessions in that text. Make sure each session starts with a date like "18/3" on its own line.</div>
      <button id="backToImportBtn" class="pill active" style="width:100%;padding:11px;margin-top:12px;">Try again</button>`;
    document.getElementById('backToImportBtn').onclick = ()=>renderImportForm(main);
    return;
  }
  const existingDates = new Set(sessions.map(s=>s.date));
  const outOfOrderCount = importPreview.filter(s=>s.outOfOrder).length;
  let html = `<div class="section-label">Found ${importPreview.length} session${importPreview.length>1?'s':''}</div>
    <div style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">Review below, untick any you don't want, then import. Dates that already have a session will be skipped automatically.</div>`;
  if(outOfOrderCount > 0){
    html += `<div style="background:var(--rust-dim);border:1px solid var(--rust-dim);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:var(--rust);line-height:1.5;">
      ${outOfOrderCount} session${outOfOrderCount>1?'s are':' is'} flagged below with ⚠ — its date comes before the previous entry, which usually means a typo in the original text (e.g. a repeated or mistyped date). Worth double-checking those before importing.
    </div>`;
  }
  importPreview.forEach((s,i)=>{
    const already = existingDates.has(s.date);
    const summary = s.cardio ? `${s.cardio.type} ${s.cardio.distance||'?'}km` : (s.exercises.map(e=>e.name).join(', ') || 'No sets recognized');
    html += `<div class="card" style="${already?'opacity:0.5;':''}${s.outOfOrder?'border-color:var(--rust);':''}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;">
        <div>
          <div class="histdate">${s.outOfOrder?'⚠ ':''}${formatAU(s.date)} · ${s.dayKey}</div>
          <div style="font-size:12px;color:var(--text-dim);margin-top:4px;">${escapeHtml(summary)}</div>
          ${already?'<div style="font-size:11px;color:var(--rust);margin-top:4px;">Already have a session this date — will be skipped</div>':''}
        </div>
        <button class="toggleImportBtn" data-idx="${i}" style="background:none;border:1px solid ${s.skip?'var(--border)':'var(--brass)'};color:${s.skip?'var(--text-faint)':'var(--brass)'};border-radius:6px;padding:5px 9px;font-size:10px;font-family:var(--font-mono);flex-shrink:0;">${s.skip?'SKIPPED':'INCLUDE'}</button>
      </div>
    </div>`;
  });
  const includeCount = importPreview.filter(s=>!s.skip && !existingDates.has(s.date)).length;
  html += `<div style="display:flex;gap:10px;margin-top:14px;">
    <button id="cancelImportBtn2" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Cancel</button>
    <button id="commitImportBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Import ${includeCount}</button>
  </div>`;
  main.innerHTML = html;
  main.querySelectorAll('.toggleImportBtn').forEach(b=>{
    b.onclick = ()=>{ importPreview[b.dataset.idx].skip = !importPreview[b.dataset.idx].skip; renderImportPreview(main); };
  });
  document.getElementById('cancelImportBtn2').onclick = ()=>{ importPreview=[]; renderHistory(main); };
  document.getElementById('commitImportBtn').onclick = ()=>{
    const toAdd = importPreview.filter(s=>!s.skip && !existingDates.has(s.date));
    sessions = [...sessions, ...toAdd.map(s=>({ id:s.id, date:s.date, dayKey:s.dayKey, dayLabel:s.dayLabel, warmup:s.warmup, note:s.note, exercises:s.exercises, cardio:s.cardio }))];
    saveData();
    showToast(`Imported ${toAdd.length} session${toAdd.length!==1?'s':''}`);
    importPreview = [];
    renderHistory(main);
  };
}

function fmtWeight(w){
  const v = String(w==null?'':w).trim();
  if(!v) return '–';
  if(/[a-z]/i.test(v)) return v;
  return `${v}kg`;
}

// ---------- PROGRESS VIEW ----------
function allExerciseNames(){
  const names = new Set();
  Object.values(PLAN).forEach(d=>{ if(d.exercises) d.exercises.forEach(e=>names.add(e.name)); });
  sessions.forEach(s=>(s.exercises||[]).forEach(e=>names.add(e.name)));
  return Array.from(names).sort();
}
function topWeight(ex){
  const nums = (ex.sets||[]).map(s=>parseFloat(s.weight)).filter(n=>!isNaN(n));
  return nums.length ? Math.max(...nums) : null;
}
// ---------- STREAK & ADHERENCE ----------
function computeCurrentStreak(){
  let streak = 0;
  let checking = todayISO();
  const today = checking;
  for(let i=0; i<365; i++){
    const dayName = plannedDayName(checking);
    const planDay = PLAN[dayName];
    if(planDay && planDay.type !== 'rest'){
      const logged = sessions.some(s=>s.date===checking);
      if(logged){
        streak++;
      } else if(checking !== today){
        break;
      }
      // if it's today and not logged yet, don't break — there's still time
    }
    checking = addDaysISO(checking, -1);
  }
  return streak;
}
function computeWeeklyAdherence(numWeeks){
  const today = todayISO();
  const currentWeekStart = addDaysISO(today, -weekdayIndexMonToSun(today));
  const weeks = [];
  for(let w=numWeeks-1; w>=0; w--){
    const weekStart = addDaysISO(currentWeekStart, -7*w);
    let scheduled = 0, logged = 0;
    const days = [];
    for(let d=0; d<7; d++){
      const iso = addDaysISO(weekStart, d);
      if(iso > today) continue;
      const dayName = plannedDayName(iso);
      const planDay = PLAN[dayName];
      if(planDay && planDay.type !== 'rest'){
        scheduled++;
        const wasLogged = sessions.some(s=>s.date===iso);
        if(wasLogged) logged++;
        days.push({ iso, dayName, label: planDay.label, logged: wasLogged });
      }
    }
    weeks.push({ weekStart, scheduled, logged, days, pct: scheduled ? Math.round(logged/scheduled*100) : null });
  }
  return weeks;
}
let selectedAdherenceWeekIdx = null;
function renderAdherenceBarChart(container, weeks){
  const withData = weeks.filter(w=>w.scheduled>0);
  if(withData.length === 0){
    container.innerHTML = `<div class="chartempty">No scheduled training days in your program yet</div>`;
    return;
  }
  const w = 600, h = 160, padL = 26, padR = 10, padT = 10, padB = 22;
  const n = weeks.length;
  const slot = (w - padL - padR) / n;
  const barW = slot * 0.55;
  let bars = '', labels = '';
  weeks.forEach((wk, i)=>{
    const x = padL + i*slot + (slot - barW)/2;
    const pct = wk.pct === null ? 0 : wk.pct;
    const barH = wk.pct === null ? 0 : Math.max(2, (pct/100) * (h - padT - padB));
    const y = h - padB - barH;
    const color = wk.pct === null ? '#3a3a3a' : wk.pct >= 80 ? '#4CA893' : wk.pct >= 50 ? '#C49A45' : '#C15C33';
    const clickable = wk.scheduled > 0;
    // full-height invisible hit target makes short/empty bars easy to tap too
    bars += `<rect class="adherenceHit" data-idx="${i}" x="${x.toFixed(1)}" y="${padT}" width="${barW.toFixed(1)}" height="${(h-padT-padB).toFixed(1)}" fill="transparent" style="cursor:${clickable?'pointer':'default'};"/>`;
    bars += `<rect data-idx="${i}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${color}" style="pointer-events:none;${selectedAdherenceWeekIdx===i?'opacity:1;':'opacity:0.88;'}"/>`;
    if(selectedAdherenceWeekIdx===i){
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="none" stroke="#fff" stroke-width="1.5" style="pointer-events:none;"/>`;
    }
    if(wk.pct !== null){
      bars += `<text x="${(x+barW/2).toFixed(1)}" y="${(y-4).toFixed(1)}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace" text-anchor="middle" style="pointer-events:none;">${pct}%</text>`;
    }
    if(i===0 || i===weeks.length-1 || i===Math.floor(weeks.length/2)){
      labels += `<text x="${(x+barW/2).toFixed(1)}" y="${h-4}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace" text-anchor="middle" style="pointer-events:none;">${formatAU(wk.weekStart).slice(0,5)}</text>`;
    }
  });
  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <line x1="${padL}" y1="${h-padB}" x2="${w-padR}" y2="${h-padB}" stroke="#333438" stroke-width="1"/>
    ${bars}
    ${labels}
  </svg>
  <div style="font-size:10px;color:var(--text-faint);text-align:center;margin-top:4px;font-family:var(--font-mono);">Tap a bar for the day-by-day breakdown</div>`;
  container.querySelectorAll('.adherenceHit').forEach(hit=>{
    hit.addEventListener('click', ()=>{
      const idx = parseInt(hit.dataset.idx, 10);
      selectedAdherenceWeekIdx = (selectedAdherenceWeekIdx === idx) ? null : idx;
      renderAdherenceBarChart(container, weeks);
      renderAdherenceDetail(weeks);
    });
  });
}
function renderAdherenceDetail(weeks){
  const detail = document.getElementById('adherenceDetail');
  if(!detail) return;
  if(selectedAdherenceWeekIdx === null){ detail.innerHTML = ''; return; }
  const wk = weeks[selectedAdherenceWeekIdx];
  if(!wk || wk.days.length === 0){ detail.innerHTML = ''; return; }
  detail.innerHTML = `
    <div style="font-size:11px;color:var(--text-faint);font-family:var(--font-mono);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:6px;">
      Week of ${formatAU(wk.weekStart)} — ${wk.logged}/${wk.scheduled} logged
    </div>
    <div style="display:flex;flex-direction:column;gap:6px;">
      ${wk.days.map(d=>`
        <div style="display:flex;justify-content:space-between;align-items:center;background:var(--surface-2);border-radius:8px;padding:8px 10px;">
          <span style="font-size:12px;">${d.dayName} · ${formatAU(d.iso).slice(0,5)} — ${escapeHtml(d.label)}</span>
          <span style="font-size:13px;color:${d.logged?'#4CA893':'#C15C33'};">${d.logged?'✓ Logged':'✕ Missed'}</span>
        </div>
      `).join('')}
    </div>`;
}

let progressCleanupMode = false;
let progressReportMode = false;
let cleanupSelected = new Set();

function computeExerciseNameList(){
  const map = new Map();
  sessions.forEach(s=>{
    (s.exercises||[]).forEach(ex=>{
      const name = (ex.name||'').trim();
      if(!name) return;
      if(!map.has(name)) map.set(name, { dates:new Set(), sets:0 });
      const v = map.get(name);
      v.dates.add(s.date);
      v.sets += (ex.sets||[]).length;
    });
  });
  return [...map.entries()]
    .map(([name,v])=>({ name, sessions:v.dates.size, sets:v.sets }))
    .sort((a,b)=> b.sessions - a.sessions || a.name.localeCompare(b.name));
}
function applyExerciseRename(oldNames, newName){
  const targets = new Set(oldNames);
  sessions.forEach(s=>{
    (s.exercises||[]).forEach(ex=>{
      if(targets.has((ex.name||'').trim())) ex.name = newName;
    });
  });
  saveData();
}
function applyExerciseDelete(namesToDelete){
  const targets = new Set(namesToDelete);
  sessions.forEach(s=>{
    s.exercises = (s.exercises||[]).filter(ex=>!targets.has((ex.name||'').trim()));
  });
  saveData();
}
function renderExerciseCleanup(main){
  const list = computeExerciseNameList();
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
    <span class="section-label" style="margin:0;">Clean up exercise names</span>
    <button id="cleanupDoneBtn" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;">DONE</button>
  </div>
  <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:14px;">
    Every distinct exercise name from your logged history, most-used first. This only touches your training log — your current Program is untouched, edit that separately if needed. <b>Merge</b> rewrites names permanently into one (use for typos/duplicates). <b>Link</b> keeps names separate but lets "last time"/deload/warm-up suggestions see across all of them — use this for exercises you rotate between (different machines, same slot).
  </div>`;
  if(list.length === 0){
    html += `<div class="emptystate">No logged exercises yet.</div>`;
  } else {
    html += `<div style="max-height:none;">` + list.map(item=>{
      const checked = cleanupSelected.has(item.name);
      return `<button class="cleanupRow checkline" data-name="${escapeAttr(item.name)}" style="width:100%;display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--border);border-left:none;border-right:none;border-bottom:none;background:none;text-align:left;color:var(--text);">
        <span class="checkbox" style="background:${checked?'var(--brass)':'none'};border-color:${checked?'var(--brass)':'var(--border)'};color:${checked?'#0A1F1A':'transparent'};flex-shrink:0;">&#10003;</span>
        <span style="flex:1;font-size:13px;">${escapeHtml(item.name)}</span>
        <span style="font-family:var(--font-mono);font-size:11px;color:var(--text-faint);flex-shrink:0;">${item.sessions} sesh · ${item.sets} sets</span>
      </button>`;
    }).join('') + `</div>`;
  }
  html += `<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);">
    <div style="font-size:11px;color:var(--text-faint);margin-bottom:8px;">${cleanupSelected.size} selected</div>
    <div class="field" style="margin-bottom:10px;"><label>Merge selected into this name</label>
      <input id="cleanupMergeName" type="text" autocomplete="off" placeholder="e.g. Hip Thrust" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;box-sizing:border-box;">
    </div>
    <div style="display:flex;gap:10px;margin-bottom:10px;">
      <button id="cleanupMergeBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Merge selected</button>
      <button id="cleanupDeleteBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--rust);background:none;color:var(--rust);font-family:var(--font-display);font-weight:600;font-size:13px;">Delete selected</button>
    </div>
    <button id="cleanupLinkBtn" style="width:100%;padding:11px;border-radius:9px;border:1px solid var(--steel);background:none;color:var(--steel);font-family:var(--font-display);font-weight:600;font-size:13px;">&#128279; Link selected (keep separate, share history)</button>
  </div>`;
  if(exerciseGroups.length){
    html += `<div class="section-label" style="margin-top:18px;">Linked exercise groups</div>`;
    html += exerciseGroups.map(g=>`
      <div class="progrow" style="margin-bottom:6px;align-items:flex-start;">
        <div style="font-size:12px;line-height:1.5;">${g.names.map(escapeHtml).join(' &#8596; ')}</div>
        <button class="unlinkGroupBtn" data-id="${g.id}" style="background:none;border:none;color:var(--rust);font-family:var(--font-mono);font-size:11px;flex-shrink:0;">UNLINK</button>
      </div>`).join('');
  }
  main.innerHTML = html;
  document.getElementById('cleanupDoneBtn').onclick = ()=>{ progressCleanupMode=false; cleanupSelected=new Set(); renderProgress(main); };
  main.querySelectorAll('.cleanupRow').forEach(btn=>{
    btn.onclick = ()=>{
      const n = btn.dataset.name;
      if(cleanupSelected.has(n)) cleanupSelected.delete(n); else cleanupSelected.add(n);
      renderExerciseCleanup(main);
    };
  });
  document.getElementById('cleanupMergeBtn').onclick = ()=>{
    if(cleanupSelected.size < 1){ showToast('Select at least one name first'); return; }
    const newName = document.getElementById('cleanupMergeName').value.trim();
    if(!newName){ showToast('Enter a name to merge into'); return; }
    const count = cleanupSelected.size;
    applyExerciseRename([...cleanupSelected], newName);
    showToast(`Merged ${count} name${count!==1?'s':''} into "${newName}"`);
    cleanupSelected = new Set();
    renderExerciseCleanup(main);
  };
  document.getElementById('cleanupDeleteBtn').onclick = ()=>{
    if(cleanupSelected.size < 1){ showToast('Select at least one name first'); return; }
    const count = cleanupSelected.size;
    if(!confirm(`Delete ${count} exercise name${count!==1?'s':''} from your history? This removes those logged sets entirely and can't be undone.`)) return;
    applyExerciseDelete([...cleanupSelected]);
    showToast(`Deleted ${count} name${count!==1?'s':''}`);
    cleanupSelected = new Set();
    renderExerciseCleanup(main);
  };
  document.getElementById('cleanupLinkBtn').onclick = ()=>{
    if(cleanupSelected.size < 2){ showToast('Select at least two names to link together'); return; }
    const names = [...cleanupSelected];
    linkExerciseNames(names);
    showToast(`Linked ${names.length} exercise names — their history is now shared for recall`);
    cleanupSelected = new Set();
    renderExerciseCleanup(main);
  };
  main.querySelectorAll('.unlinkGroupBtn').forEach(btn=>{
    btn.onclick = ()=>{
      exerciseGroups = exerciseGroups.filter(g=>g.id!==btn.dataset.id);
      saveExerciseGroups();
      renderExerciseCleanup(main);
    };
  });
}

// ---------- AUTOMATED REPORTS ----------
let reportPreset = 'block';
let reportCustomFrom = null;
let reportCustomTo = null;
function categoryForExercise(name){
  if(!name) return 'Other / custom';
  const clean = name.trim().toLowerCase();
  for(const cat of Object.keys(EXERCISE_LIBRARY)){
    if(EXERCISE_LIBRARY[cat].some(n=>n.toLowerCase()===clean)) return cat;
  }
  return 'Other / custom';
}
function resolveReportRange(preset){
  const today = todayISO();
  if(preset === 'block') return { from: settings.startDate, to: today };
  if(preset === 'last4') return { from: addDaysISO(today, -27), to: today };
  if(preset === 'last12') return { from: addDaysISO(today, -83), to: today };
  if(preset === 'all'){
    const earliest = sessions.reduce((min,s)=> (!min || s.date<min) ? s.date : min, null) || today;
    return { from: earliest, to: today };
  }
  return { from: reportCustomFrom || today, to: reportCustomTo || today };
}
function computeReport(fromISO, toISO){
  const inRange = sessions.filter(s=>s.date>=fromISO && s.date<=toISO).sort((a,b)=>a.date.localeCompare(b.date));
  const rangeDays = Math.max(1, Math.round((new Date(toISO+'T00:00:00') - new Date(fromISO+'T00:00:00'))/86400000) + 1);

  const liftSessions = inRange.filter(s=>(s.exercises||[]).length>0);
  const cardioSessions = inRange.filter(s=>s.cardio);

  const durations = inRange.map(s=>parseFloat(s.duration)).filter(n=>!isNaN(n));
  const avgDuration = durations.length ? Math.round(durations.reduce((a,b)=>a+b,0)/durations.length) : null;
  const totalDuration = durations.length ? Math.round(durations.reduce((a,b)=>a+b,0)) : null;

  let totalSets = 0, totalVolume = 0;
  const setsByExercise = new Map();
  const setsByCategory = new Map();
  inRange.forEach(s=>{
    (s.exercises||[]).forEach(ex=>{
      const key = canonicalKey(ex.name);
      const cat = categoryForExercise(ex.name);
      if(!setsByExercise.has(key)) setsByExercise.set(key, { label: ex.name, sets:0, volume:0 });
      const entry = setsByExercise.get(key);
      (ex.sets||[]).forEach(st=>{
        totalSets++;
        entry.sets++;
        setsByCategory.set(cat, (setsByCategory.get(cat)||0)+1);
        const w = parseFloat(st.weight), r = parseInt(st.reps,10);
        if(!isNaN(w) && !isNaN(r)){ totalVolume += w*r; entry.volume += w*r; }
      });
    });
  });
  const topExercises = [...setsByExercise.values()].sort((a,b)=>b.sets-a.sets).slice(0,8);
  const categoryBreakdown = [...setsByCategory.entries()]
    .map(([cat,count])=>({ cat, count, pct: totalSets ? Math.round(count/totalSets*100) : 0 }))
    .sort((a,b)=>b.count-a.count);

  const allSorted = [...sessions].sort((a,b)=>a.date.localeCompare(b.date));
  const runningBest = new Map();
  const prsInRange = [];
  allSorted.forEach(s=>{
    (s.exercises||[]).forEach(ex=>{
      const key = canonicalKey(ex.name);
      const w = topWeight(ex);
      if(w===null) return;
      const prevBest = runningBest.get(key) || 0;
      if(w > prevBest){
        runningBest.set(key, w);
        if(s.date>=fromISO && s.date<=toISO) prsInRange.push({ name: ex.name, weight:w, date:s.date });
      }
    });
  });

  let scheduled=0, logged=0;
  const today = todayISO();
  let cursor = fromISO;
  while(cursor <= toISO && cursor <= today){
    const dayName = plannedDayName(cursor);
    const planDay = PLAN[dayName];
    if(planDay && planDay.type !== 'rest'){
      scheduled++;
      if(sessions.some(s=>s.date===cursor)) logged++;
    }
    cursor = addDaysISO(cursor, 1);
  }
  const consistencyPct = scheduled ? Math.round(logged/scheduled*100) : null;

  const priorTo = addDaysISO(fromISO, -1);
  const priorFrom = addDaysISO(fromISO, -rangeDays);
  const priorSessions = sessions.filter(s=>s.date>=priorFrom && s.date<=priorTo);
  const priorNames = new Set();
  const priorLabels = new Map();
  priorSessions.forEach(s=>{
    (s.exercises||[]).forEach(ex=>{
      const k = canonicalKey(ex.name);
      priorNames.add(k);
      if(!priorLabels.has(k)) priorLabels.set(k, ex.name);
    });
  });
  const currentKeys = new Set(setsByExercise.keys());
  const newExercises = [...currentKeys].filter(k=>!priorNames.has(k)).map(k=>setsByExercise.get(k).label);
  const droppedExercises = [...priorNames].filter(k=>!currentKeys.has(k)).map(k=>priorLabels.get(k));

  const heroGroups = getTrackedLifts();
  const trends = [];
  heroGroups.forEach((label,key)=>{
    const dataInRange = inRange.map(s=>{
      const ex = (s.exercises||[]).find(e=>canonicalKey(e.name)===key);
      if(!ex) return null;
      const w = topWeight(ex);
      return w!==null ? { date:s.date, weight:w } : null;
    }).filter(Boolean);
    if(dataInRange.length>=1){
      const first = dataInRange[0].weight, last = dataInRange[dataInRange.length-1].weight;
      trends.push({ label, first, last, delta: Math.round((last-first)*100)/100, sessionsCount: dataInRange.length });
    }
  });

  return {
    fromISO, toISO, rangeDays,
    workoutCount: inRange.length, liftCount: liftSessions.length, cardioCount: cardioSessions.length,
    avgDuration, totalDuration, durationCount: durations.length,
    totalSets, totalVolume: Math.round(totalVolume),
    topExercises, categoryBreakdown,
    prsInRange, consistencyPct, scheduled, logged,
    newExercises, droppedExercises, trends,
  };
}
function buildReportSectionsHtml(r){
  let html = `<div class="statgrid">
    <div class="stat"><div class="l">Workouts</div><div class="v">${r.workoutCount}</div></div>
    <div class="stat"><div class="l">Consistency</div><div class="v" style="color:${r.consistencyPct===null?'var(--text-faint)':r.consistencyPct>=80?'#4CA893':r.consistencyPct>=50?'var(--brass)':'var(--rust)'};">${r.consistencyPct!==null?r.consistencyPct+'%':'—'}</div></div>
    <div class="stat"><div class="l">Total sets</div><div class="v">${r.totalSets}</div></div>
    <div class="stat"><div class="l">Total volume</div><div class="v">${r.totalVolume>=1000?(r.totalVolume/1000).toFixed(1)+'t':r.totalVolume+'kg'}</div></div>
    <div class="stat"><div class="l">Avg duration</div><div class="v">${r.avgDuration!==null?r.avgDuration+'min':'—'}</div></div>
    <div class="stat"><div class="l">&#127942; PRs hit</div><div class="v" style="color:var(--brass);">${r.prsInRange.length}</div></div>
  </div>`;

  if(r.avgDuration===null){
    html += `<div style="font-size:11px;color:var(--text-faint);margin-bottom:14px;">No session durations logged in this range — add one in the Log tab (optional field next to Warm-up) to see this here.</div>`;
  }

  html += `<div class="section-label">Training days (${r.workoutCount} logged)</div>
    <div style="font-size:12px;color:var(--text-dim);margin-bottom:14px;">${r.liftCount} lift session${r.liftCount!==1?'s':''} · ${r.cardioCount} cardio session${r.cardioCount!==1?'s':''}${r.scheduled?` · hit ${r.logged} of ${r.scheduled} scheduled training days`:''}</div>`;

  html += `<div class="section-label">Top exercises</div>`;
  if(r.topExercises.length===0){
    html += `<div class="emptystate">Nothing logged in this range yet.</div>`;
  } else {
    html += r.topExercises.map(e=>`<div class="progrow" style="margin-bottom:6px;"><div class="ph" style="font-size:13px;">${escapeHtml(e.label)}</div><span style="font-family:var(--font-mono);font-size:11px;color:var(--text-faint);">${e.sets} sets${e.volume?` · ${Math.round(e.volume)}kg vol`:''}</span></div>`).join('');
  }

  html += `<div class="section-label" style="margin-top:14px;">Muscle group / pattern distribution</div>`;
  if(r.categoryBreakdown.length===0){
    html += `<div class="emptystate">Nothing to break down yet.</div>`;
  } else {
    html += `<div class="card">` + r.categoryBreakdown.map(c=>`
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;"><span>${escapeHtml(c.cat)}</span><span style="color:var(--text-faint);font-family:var(--font-mono);">${c.pct}%</span></div>
        <div style="height:6px;background:var(--border);border-radius:3px;overflow:hidden;"><div style="height:100%;width:${c.pct}%;background:var(--brass);"></div></div>
      </div>`).join('') + `</div>`;
  }

  if(r.trends.length){
    html += `<div class="section-label" style="margin-top:14px;">Training trends (Hero lifts)</div>`;
    html += r.trends.map(t=>`<div class="progrow" style="margin-bottom:6px;"><div class="ph" style="font-size:13px;">${escapeHtml(t.label)}</div><span style="font-family:var(--font-mono);font-size:12px;color:${t.delta>0?'#4CA893':t.delta<0?'var(--rust)':'var(--text-faint)'};">${t.first}kg → ${t.last}kg (${t.delta>0?'+':''}${t.delta}kg)</span></div>`).join('');
  }

  if(r.prsInRange.length){
    html += `<div class="section-label" style="margin-top:14px;">&#127942; PRs this period</div>`;
    html += r.prsInRange.map(p=>`<div class="progrow" style="margin-bottom:6px;"><div class="ph" style="font-size:13px;">${escapeHtml(p.name)}</div><span style="font-family:var(--font-mono);font-size:12px;color:var(--brass);">${p.weight}kg · ${formatAU(p.date)}</span></div>`).join('');
  }

  if(r.newExercises.length || r.droppedExercises.length){
    html += `<div class="section-label" style="margin-top:14px;">Exercise changes vs. previous period</div>`;
    if(r.newExercises.length) html += `<div style="font-size:12px;margin-bottom:6px;"><span style="color:#4CA893;">+ New:</span> ${r.newExercises.map(escapeHtml).join(', ')}</div>`;
    if(r.droppedExercises.length) html += `<div style="font-size:12px;margin-bottom:6px;"><span style="color:var(--rust);">− Dropped:</span> ${r.droppedExercises.map(escapeHtml).join(', ')}</div>`;
  }
  return html;
}
function buildReportEmailBody(r){
  const lines = [];
  lines.push(`Training report: ${formatAU(r.fromISO)} to ${formatAU(r.toISO)}`, '');
  lines.push(`Workouts: ${r.workoutCount} (${r.liftCount} lift, ${r.cardioCount} cardio)`);
  if(r.consistencyPct!==null) lines.push(`Consistency: ${r.logged}/${r.scheduled} scheduled days (${r.consistencyPct}%)`);
  lines.push(`Total sets: ${r.totalSets}`, `Total volume: ${r.totalVolume}kg`);
  if(r.avgDuration!==null) lines.push(`Average session duration: ${r.avgDuration} min`);
  lines.push('');
  if(r.topExercises.length){
    lines.push('Top exercises:');
    r.topExercises.forEach(e=>lines.push(`- ${e.label}: ${e.sets} sets`));
    lines.push('');
  }
  if(r.trends.length){
    lines.push('Training trends:');
    r.trends.forEach(t=>lines.push(`- ${t.label}: ${t.first}kg -> ${t.last}kg (${t.delta>0?'+':''}${t.delta}kg)`));
    lines.push('');
  }
  if(r.prsInRange.length){
    lines.push('PRs this period:');
    r.prsInRange.forEach(p=>lines.push(`- ${p.name}: ${p.weight}kg (${formatAU(p.date)})`));
    lines.push('');
  }
  if(r.newExercises.length) lines.push(`New exercises: ${r.newExercises.join(', ')}`);
  if(r.droppedExercises.length) lines.push(`Dropped exercises: ${r.droppedExercises.join(', ')}`);
  return lines.join('\n');
}
function emailReport(r){
  const subject = encodeURIComponent(`Core Performance report: ${formatAU(r.fromISO)} - ${formatAU(r.toISO)}`);
  const body = encodeURIComponent(buildReportEmailBody(r));
  window.location.href = `mailto:?subject=${subject}&body=${body}`;
}
async function exportReportPDF(r){
  try{
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit:'mm', format:'a4' });
    const pageH = doc.internal.pageSize.getHeight();
    const pageW = doc.internal.pageSize.getWidth();
    const marginL = 18, marginR = 18;
    let y = 20;
    function ensureSpace(needed){ if(y + needed > pageH - 15){ doc.addPage(); y = 20; } }
    function heading(text){
      ensureSpace(10);
      doc.setFont('helvetica','bold'); doc.setFontSize(15); doc.setTextColor(20,20,20);
      doc.text(text, marginL, y);
      y += 9;
    }
    function subheading(text){
      ensureSpace(8);
      doc.setFont('helvetica','bold'); doc.setFontSize(11); doc.setTextColor(40,40,40);
      doc.text(text, marginL, y);
      y += 6;
    }
    function line(text){
      doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(60,60,60);
      const wrapped = doc.splitTextToSize(text, pageW - marginL - marginR);
      wrapped.forEach(w=>{ ensureSpace(5.5); doc.text(w, marginL, y); y += 5.5; });
    }
    function spacer(h=4){ y += h; }

    heading('Core Performance — Training Report');
    doc.setFont('helvetica','normal'); doc.setFontSize(10); doc.setTextColor(100,100,100);
    doc.text(`${formatAU(r.fromISO)} to ${formatAU(r.toISO)} (${r.rangeDays} days)`, marginL, y);
    y += 10;

    subheading('Summary');
    line(`Workouts: ${r.workoutCount} (${r.liftCount} lift, ${r.cardioCount} cardio)`);
    if(r.consistencyPct!==null) line(`Consistency: ${r.logged}/${r.scheduled} scheduled days (${r.consistencyPct}%)`);
    line(`Total sets: ${r.totalSets}`);
    line(`Total volume: ${r.totalVolume}kg`);
    if(r.avgDuration!==null) line(`Average session duration: ${r.avgDuration} min`);
    line(`PRs hit: ${r.prsInRange.length}`);
    spacer();

    if(r.topExercises.length){
      subheading('Top exercises');
      r.topExercises.forEach(e=>line(`${e.label} — ${e.sets} sets${e.volume?`, ${Math.round(e.volume)}kg volume`:''}`));
      spacer();
    }
    if(r.categoryBreakdown.length){
      subheading('Muscle group / pattern distribution');
      r.categoryBreakdown.forEach(c=>line(`${c.cat}: ${c.pct}%`));
      spacer();
    }
    if(r.trends.length){
      subheading('Training trends (Hero lifts)');
      r.trends.forEach(t=>line(`${t.label}: ${t.first}kg → ${t.last}kg (${t.delta>0?'+':''}${t.delta}kg)`));
      spacer();
    }
    if(r.prsInRange.length){
      subheading('PRs this period');
      r.prsInRange.forEach(p=>line(`${p.name} — ${p.weight}kg (${formatAU(p.date)})`));
      spacer();
    }
    if(r.newExercises.length || r.droppedExercises.length){
      subheading('Exercise changes vs. previous period');
      if(r.newExercises.length) line(`New: ${r.newExercises.join(', ')}`);
      if(r.droppedExercises.length) line(`Dropped: ${r.droppedExercises.join(', ')}`);
    }

    doc.save(`core-performance-report-${r.fromISO}-to-${r.toISO}.pdf`);
  }catch(err){
    showToast(err.message || "Couldn't generate the PDF");
  }
}
function renderReport(main){
  const range = resolveReportRange(reportPreset);
  const r = computeReport(range.from, range.to);
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
    <span class="section-label" style="margin:0;">Report</span>
    <button id="reportDoneBtn" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;">DONE</button>
  </div>
  <div class="card" style="margin-bottom:14px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">
      <span style="font-size:12px;">Auto-show this report when a block completes</span>
      <button id="autoReportToggleBtn" class="pill ${settings.autoReportEnabled?'active':''}" style="padding:5px 12px;">${settings.autoReportEnabled?'ON':'OFF'}</button>
    </div>
  </div>
  <div class="card" style="margin-bottom:14px;">
    <div class="section-label">Date range</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:${reportPreset==='custom'?'10px':'0'};">
      ${[['block','Current block'],['last4','Last 4 weeks'],['last12','Last 12 weeks'],['all','All time'],['custom','Custom']].map(([id,label])=>
        `<button class="reportPresetBtn pill ${reportPreset===id?'active':''}" data-preset="${id}" style="padding:6px 12px;">${label}</button>`
      ).join('')}
    </div>
    ${reportPreset==='custom' ? `
    <div class="row2">
      <div class="field"><label>From</label><div style="overflow:hidden;border-radius:7px;"><input type="date" id="reportFromInput" value="${reportCustomFrom||range.from}" style="border-radius:7px;"></div></div>
      <div class="field"><label>To</label><div style="overflow:hidden;border-radius:7px;"><input type="date" id="reportToInput" value="${reportCustomTo||range.to}" style="border-radius:7px;"></div></div>
    </div>` : ''}
    <div style="font-size:11px;color:var(--text-faint);margin-top:8px;">${formatAU(range.from)} → ${formatAU(range.to)} (${r.rangeDays} days)</div>
  </div>
  <div style="display:flex;gap:10px;margin-bottom:14px;">
    <button id="emailReportBtn" class="pill" style="flex:1;padding:11px;">&#128231; Email</button>
    <button id="pdfReportBtn" class="pill" style="flex:1;padding:11px;">&#128196; Export PDF</button>
  </div>`;

  html += buildReportSectionsHtml(r);

  main.innerHTML = html;
  document.getElementById('reportDoneBtn').onclick = ()=>renderProgress(main);
  document.getElementById('emailReportBtn').onclick = ()=>emailReport(r);
  document.getElementById('pdfReportBtn').onclick = async ()=>{
    const btn = document.getElementById('pdfReportBtn');
    btn.textContent = 'Generating…'; btn.disabled = true;
    await exportReportPDF(r);
    btn.textContent = '📄 Export PDF'; btn.disabled = false;
  };
  document.getElementById('autoReportToggleBtn').onclick = ()=>{
    settings.autoReportEnabled = !settings.autoReportEnabled;
    saveSettings();
    renderReport(main);
  };
  main.querySelectorAll('.reportPresetBtn').forEach(btn=>{
    btn.onclick = ()=>{ reportPreset = btn.dataset.preset; renderReport(main); };
  });
  const fromInput = document.getElementById('reportFromInput');
  const toInput = document.getElementById('reportToInput');
  if(fromInput) fromInput.onchange = e=>{ reportCustomFrom = e.target.value; renderReport(main); };
  if(toInput) toInput.onchange = e=>{ reportCustomTo = e.target.value; renderReport(main); };
}

function renderProgress(main){
  if(progressCleanupMode){ renderExerciseCleanup(main); return; }
  if(progressReportMode){ renderReport(main); return; }
  const options = groupedExerciseOptions();
  if(!progressGroupKey || !options.some(o=>o.key===progressGroupKey)){
    const hipThrust = options.find(o=>o.key==='hip thrust');
    progressGroupKey = hipThrust ? hipThrust.key : (options[0] && options[0].key);
  }
  const data = sessions.filter(s=>(s.exercises||[]).some(e=>canonicalKey(e.name)===progressGroupKey))
    .map(s=>{ const ex = s.exercises.find(e=>canonicalKey(e.name)===progressGroupKey); return {date:s.date, weight: topWeight(ex)}; })
    .filter(d=>d.weight!==null).sort((a,b)=>a.date.localeCompare(b.date));
  const latest = data.length ? data[data.length-1].weight : null;
  const best = data.length ? Math.max(...data.map(d=>d.weight)) : null;
  const streak = computeCurrentStreak();

  const currentLabel = (options.find(o=>o.key===progressGroupKey)||{}).label || '';
  const activeGoal = goals.find(g=>g.key===progressGroupKey && !g.achieved);
  const achievedGoal = !activeGoal
    ? goals.filter(g=>g.key===progressGroupKey && g.achieved).sort((a,b)=>(b.achievedDate||'').localeCompare(a.achievedDate||''))[0]
    : null;
  let goalHtml;
  if(activeGoal){
    const pct = best!==null ? Math.max(4, Math.min(100, Math.round((best/activeGoal.targetWeight)*100))) : 4;
    goalHtml = `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <span style="font-family:var(--font-mono);font-size:10px;color:var(--text-faint);text-transform:uppercase;letter-spacing:0.04em;">Goal</span>
        <button id="goalEditBtn" style="background:none;border:none;color:var(--steel);font-size:11px;font-family:var(--font-mono);">Edit</button>
      </div>
      <div style="font-family:var(--font-display);font-weight:600;font-size:15px;margin-bottom:8px;">${fmtWeight(activeGoal.targetWeight)} × ${activeGoal.targetReps}</div>
      <div style="height:6px;background:var(--border);border-radius:3px;overflow:hidden;">
        <div style="height:100%;width:${pct}%;background:var(--brass);"></div>
      </div>
    </div>`;
  } else if(achievedGoal){
    goalHtml = `<div style="background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px;margin-bottom:14px;">
      <div style="font-size:12px;color:var(--sage);margin-bottom:8px;">🎉 Hit ${fmtWeight(achievedGoal.targetWeight)} × ${achievedGoal.targetReps} on ${formatAU(achievedGoal.achievedDate)}</div>
      <button id="goalEditBtn" style="background:none;border:none;color:var(--brass);font-size:12px;font-family:var(--font-mono);padding:0;">+ Set new goal</button>
    </div>`;
  } else {
    goalHtml = `<button id="goalEditBtn" style="width:100%;background:var(--surface-2);border:1px dashed var(--border);color:var(--text-dim);border-radius:10px;padding:12px;font-size:13px;margin-bottom:14px;">+ Set a goal for ${escapeHtml(currentLabel)}</button>`;
  }

  main.innerHTML = `
    <div class="card" style="margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <span class="section-label" style="margin:0;">Streak &amp; adherence</span>
        <span style="font-family:var(--font-display);font-weight:700;font-size:15px;color:var(--brass);">&#128293; ${streak} day${streak!==1?'s':''}</span>
      </div>
      <div id="adherenceChart"></div>
      <div id="adherenceDetail" style="margin-top:10px;"></div>
    </div>
    <div class="field" style="margin-bottom:8px;"><label>Lift</label>
      <select id="progressSelect">${options.map(o=>`<option value="${escapeAttr(o.key)}" ${o.key===progressGroupKey?'selected':''}>${escapeHtml(o.label)}</option>`).join('')}</select>
    </div>
    <button id="openCleanupBtn" style="background:none;border:none;color:var(--steel);font-size:11px;font-family:var(--font-mono);padding:0;margin-bottom:8px;">Too many similar names in that list? Clean up exercise names</button>
    <button id="openReportBtn" style="background:none;border:none;color:var(--brass);font-size:11px;font-family:var(--font-mono);padding:0;margin-bottom:14px;">&#128202; Generate a report</button>
    <div class="statgrid">
      <div class="stat"><div class="l">Latest top set</div><div class="v">${latest!==null?latest+'kg':'—'}</div></div>
      <div class="stat"><div class="l">&#127942; Best logged (PR)</div><div class="v" style="color:var(--brass);">${best!==null?best+'kg':'—'}</div></div>
    </div>
    ${goalHtml}
    <div class="chartwrap" id="progressChart"></div>
  `;
  document.getElementById('progressSelect').onchange = e=>{ progressGroupKey = e.target.value; renderProgress(main); };
  document.getElementById('openCleanupBtn').onclick = ()=>{ progressCleanupMode = true; renderProgress(main); };
  document.getElementById('openReportBtn').onclick = ()=>{ progressReportMode = true; renderProgress(main); };
  document.getElementById('goalEditBtn').onclick = ()=>openGoalForm(progressGroupKey, currentLabel);
  renderLineChart(document.getElementById('progressChart'), data, 'var(--brass)', '#4CA893');
  const weeks = computeWeeklyAdherence(8);
  renderAdherenceBarChart(document.getElementById('adherenceChart'), weeks);
  renderAdherenceDetail(weeks);
}

// ---------- BIG LIFTS VIEW ----------
// Lifts shown in Big lifts / reports: exercises marked Hero in the program.
// Programs imported from notes carry no Hero flags, so with none marked we
// fall back to the six most-logged exercises instead of showing nothing.
function getTrackedLifts(){
  const groups = new Map();
  Object.values(PLAN).forEach(d=>{ (d.exercises||[]).forEach(e=>{
    if(e.hero && e.name && e.name.trim()){
      const key = canonicalKey(e.name);
      if(key && !groups.has(key)) groups.set(key, e.name);
    }
  }); });
  if(groups.size) return groups;
  const counts = new Map();
  sessions.forEach(sn=>(sn.exercises||[]).forEach(ex=>{
    if(!ex.name || !ex.name.trim() || topWeight(ex)===null) return;
    const key = canonicalKey(ex.name);
    if(!key) return;
    const c = counts.get(key) || { n:0, label: ex.name.trim() };
    c.n++; counts.set(key, c);
  }));
  [...counts.entries()].sort((a,b)=>b[1].n-a[1].n).slice(0,6).forEach(([k,v])=>groups.set(k, v.label));
  return groups;
}
function renderBigLifts(main){
  const heroGroups = getTrackedLifts();
  main.innerHTML = `<div class="section-label">Your big lifts over time</div><div id="biglifts-body"></div>`;
  const body = document.getElementById('biglifts-body');
  if(heroGroups.size === 0){
    body.innerHTML = `<div class="emptystate">Log a few weighted sessions and your most-trained lifts will appear here. (Marking an exercise "Hero" in Edit Program pins it.)</div>`;
    return;
  }
  const palette = ['#C49A45','#6E93AC','#8A9A79','#C15C33','#9B7EDE','#C97F9A'];
  const sorted = [...sessions].sort((a,b)=>a.date.localeCompare(b.date));
  let i = 0;
  heroGroups.forEach((label, key)=>{
    const color = palette[i++ % palette.length];
    const data = sorted.map(s=>{
      const ex = (s.exercises||[]).find(e=>canonicalKey(e.name)===key);
      if(!ex) return null;
      const w = topWeight(ex);
      return w!==null ? {date:s.date, weight:w} : null;
    }).filter(Boolean);
    const first = data[0]?.weight, last = data[data.length-1]?.weight;
    const best = data.length ? Math.max(...data.map(d=>d.weight)) : null;
    const delta = (first!==undefined && last!==undefined) ? Math.round((last-first)*100)/100 : null;
    const div = document.createElement('div');
    div.className = 'chartwrap';
    div.innerHTML = `
      <div class="liftheader">
        <div><div class="liftname">${escapeHtml(label)}</div></div>
        <div>
          <div class="liftvalue" style="color:${color};">${last!==undefined?last+'kg':'—'}</div>
          <div class="liftnote" style="text-align:right;">Latest${best!==null&&best!==last?` · 🏆 PR ${best}kg`:''}</div>
          ${delta!==null?`<div class="liftdelta" style="color:${delta>0?'var(--sage)':delta<0?'var(--rust)':'var(--text-faint)'};">${delta>0?'+':''}${delta}kg since ${formatAU(data[0].date)}</div>`:''}
        </div>
      </div>
      <div class="chart-slot"></div>
    `;
    body.appendChild(div);
    renderLineChart(div.querySelector('.chart-slot'), data, color, color, true);
  });
}

// ---------- SVG line chart ----------
function renderLineChart(container, data, colorVar, colorHex, small){
  if(!data || data.length < 2){
    container.innerHTML = `<div class="chartempty">${!data||data.length===0?'No sets logged for this lift yet':'Log one more session to see a trend'}</div>`;
    return;
  }
  const w = 600, h = small ? 140 : 220, padL = 36, padR = 10, padT = 14, padB = 22;
  const weights = data.map(d=>d.weight);
  const minW = Math.min(...weights), maxW = Math.max(...weights);
  const range = (maxW - minW) || 1;
  const yFor = v => padT + (1 - (v - minW + range*0.1) / (range*1.2)) * (h - padT - padB);
  const xFor = i => padL + (i/(data.length-1)) * (w - padL - padR);
  let path = data.map((d,i)=>`${i===0?'M':'L'} ${xFor(i).toFixed(1)} ${yFor(d.weight).toFixed(1)}`).join(' ');
  let dots = data.map((d,i)=>`<circle cx="${xFor(i).toFixed(1)}" cy="${yFor(d.weight).toFixed(1)}" r="3" fill="${colorHex}"/>`).join('');
  let gridlines = '';
  for(let i=0;i<=2;i++){
    const y = padT + i*(h-padT-padB)/2;
    gridlines += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w-padR}" y2="${y.toFixed(1)}" stroke="#333438" stroke-width="1" stroke-dasharray="3,3"/>`;
  }
  const firstLabel = formatAU(data[0].date).slice(0,5);
  const lastLabel = formatAU(data[data.length-1].date).slice(0,5);
  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    ${gridlines}
    <text x="${padL}" y="${padT-2}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace">${maxW}kg</text>
    <text x="${padL}" y="${h-padB+12}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace">${minW}kg</text>
    <path d="${path}" fill="none" stroke="${colorHex}" stroke-width="2"/>
    ${dots}
    <text x="${padL}" y="${h-4}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace">${firstLabel}</text>
    <text x="${w-padR}" y="${h-4}" fill="#67655F" font-size="9" font-family="IBM Plex Mono, monospace" text-anchor="end">${lastLabel}</text>
  </svg>`;
}

const EXERCISE_LIBRARY = {"Squat pattern":["Barbell Back Squat","Barbell Front Squat","Goblet Squat","Lunges","Bulgarian Split Squat","Hack Squats","Leg Press","Pendulum Squat","Glute cable step up","Smith Machine Back Squats","Deficit DB step back lunge","Sissy squats","Front heel elevated split squat","Smith Split Squats","DB Sumo squat","Heel elevated goblet squat","DB Static split squat","Supported Bulgarian split squat","Paused Back Squats","Machine Bulgarian Split Squat","Sissy squat holding on","DB heel elevated front squat","Smith deficit step back lunge","DB Curtsey lunge","Landmine Sumo Squat","Tap'n'go BB back squat","Contralateral front foot elevated glute bias split squat","Step forward DB lunge","Contralateral bulgarian split squat"],"Hinging":["Deadlift","BB Romanian Deadlift","Barbell Hip Thrust","Kas Glute Bridge","45 Degree Extension","DB Romanian Deadlift","Glute Ham Raise","Smith machine RDL","Machine RDL","b-stance DB RDL","Glute drive machine","Barbell Good Mornings","Single Leg Hip Thrust","B-Stance Barbell Hip thrust","Stiff Leg Deadlift","Single leg supported RDL","Reverse hyperextension","B-Stance BB Glute Bridge","Single Leg Cable RDL","DB Step Down","DB Stiff Leg Deadlift"],"Isolation (lower)":["Supine Bench Hamstring Curl","Seated Calf Raises","Seated Hamstring Curl Machine","Standing Calf Raise Machine","Leg Extensions","Glute medius cable kickback","Abduction machine","Cable abduction and adduction","Standing smith machine calf raises","Machine Adduction","Single Leg Leg Extensions","Single Leg Seated Hamstring Curls","Glute max kickback","Bench Adductions","Single leg swissball hamstring curls","Glute max kickback with bench support","Cuffed cable hamstring curls","Single leg supine hamstring curl","Standing single leg cable hamstring curls","Standing single leg machine hamstring curls","B-Stance goblet squats","Glute max Kickback Machine","Seated cable hip adductions with plate","Banded reverse nordic","Smith machine calf raise with plate","Single leg machine calf raises","Lying Hamstring Curls"],"Pulling":["Lat Focused Neutral Grip Pulldown","Bent over barbell row","Single arm DB Rows","Prone grip seated cable row","Upper back bench supported rows","Lat Pulldown Variations","Chest Supported T Bar Row","Hammer Strength Iso Pulldown","Half Kneeling Lat pulldown","Machine Pull-Ups","Upper Back Bench Supported DB Rows","High machine row","Smith Machine Bent Over Rows","Inverted rows","Neutral Grip Cable rows","Wide grip lat pulldowns","T-Bar Rows","T-Bar Rows (Chest supported)","Single Arm bench supported neutral grip pulldowns","Banded Pull-Ups","Chest Supported Neutral Grip machine rows","Bench supported DB Rear delt row","Machine overhand seated horizontal row","Dual bent over DB Rows","Seated neutral Grip Cable rows","Low row machine","Alternating dual DB Row","Single arm neutral grip Lat pulldown","Setup for bench supported DB Rows","Isolateral seated horizontal neutral grip row","Unilateral chest supported cable row"],"Upper pressing":["Barbell Bench Press","DB Flat Bench Press","DB Incline Bench Press","Mid-grip push up","Converging Chest Press Machine","Incline Smith Machine Chest Press","Machine Shoulder Press","Machine Pec Fly","DB Seated Shoulder Press","Seated Machine Chest Press","Barbell z-press","Close grip bench press","Barbell military press","Machine Assisted Dips","Standing Landmine press","Smith machine flat bench press","Half kneeling landmine press","Seated Cable chest press","Standing Machine Shoulder Press","Machine incline press","Plate loaded incline Press","High incline DB Bench Press","Plate loaded seated shoulder press machine","Smith machine shoulder press"],"Isolation (upper)":["Rear delt cable fly","Bicep Curls","Single Arm Lying DB Tricep Extensions","Straight arm cable pullovers","Cable Lateral Raise","Cross body Tricep Extensions","Straight Bar Cable Tricep Pushdowns","DB Lateral Raise","Rear delt machine fly","Machine Lateral Raise","Dual Cable Tricep Extension","Lying Incline Cuffed Lateral Raise","Cable facing away bicep curls","Single Arm Preacher Curl","Pec Dec Fly","Rope cable facepull","EZ Bar Skullcrusher","Supinating DB Curls","Cable Mid Pec Fly","DB rear delt fly","DB Y raises","Dual Cable side raises","DB Single Arm Side Raises","Straight Bar Cable Bicep Curls","Copenhagen planks","Deadball slams","Rope Cable pressdowns","Bench supported DB Side raises","Katana Extensions","DB hammer Curls","EZ Bar upright rows","Poliquin Raises","Pallof Press","DB Pec Fly","Swissball ab pike","Cable rope overhead tricep extensions","Cable rope ab crunches","Single arm supported cable crossbody tricep extensions","KB Pull Through","DB reverse fly","Single Arm Rear delt fly","Cable upright row","Machine Bicep Curl","Incline Bench DB Bicep Curls","Deadbug","Lying Leg Raises","Single arm side raises","Reverse crunch","High cable curl (straight bar)","Single Arm Overhead tricep extensions","Bench supported DB Rear Delt fly","Plate loaded crunches","EZ Bar Bicep Curls","Cable lateral raise with wrist height pulley","Abs V-Ups","Crucifix raise (D handle)","Crucifix raise (cuffs)","Machine tricep extensions","Decline bench situps","Cable rope tricep pressdowns","Seated DB lateral Raise","Captains chair leg raise","Single arm Katana extension","Alternating DB Front Raise","DB Skullcrusher","DB tricep extension cross-body supported","Single arm rear delt cable fly","Standing cable oblique twists","Decline reverse crunches","Side plank","Loaded Deadbug","Bench supported DB Front Raise","Cable Oblique Twist","Double loaded deadbug","Machine Preacher Curl","Cable rope Hammer Curls","Burpee","Mountain Climbers","Toe Tap","Standing DB Tricep Extension","Machine hammer curl","Single arm cable tricep extensions","Preloaded BB Preacher Curl","Dual Cuff cable side raises","Plank","Foam roller DB bicep curls"],"Mobility & warm-up":["Banded Around the Worlds","Bottom Under Press","Lat Stretch","Thoracic Extension","Half kneeling Thoracic Rotation","Spiderman","Knee Hug","Inchworm","Single Leg RDL","Ankle Mobility Knee Drive Lunge","90/90 hip mobility"]};

let libraryCategoryFilter = 'all';
function renderLibraryTab(main){
  const cats = Object.keys(EXERCISE_LIBRARY);
  const totalCount = cats.reduce((a,c)=>a+EXERCISE_LIBRARY[c].length, 0);
  let html = `<div class="section-label">Exercise library — ${totalCount} exercises</div>
  <input type="text" id="libTabSearchInput" autocomplete="off" placeholder="Search exercises…" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:10px;font-size:14px;margin-bottom:12px;">
  <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;" id="libTabCatChips">
    <button class="libTabCatChip" data-cat="all" style="background:${libraryCategoryFilter==='all'?'var(--brass)':'var(--surface-2)'};color:${libraryCategoryFilter==='all'?'#0A1F1A':'var(--text-dim)'};border:1px solid var(--border);border-radius:20px;padding:6px 12px;font-size:12px;">All</button>
    ${cats.map(c=>`<button class="libTabCatChip" data-cat="${escapeAttr(c)}" style="background:${libraryCategoryFilter===c?'var(--brass)':'var(--surface-2)'};color:${libraryCategoryFilter===c?'#0A1F1A':'var(--text-dim)'};border:1px solid var(--border);border-radius:20px;padding:6px 12px;font-size:12px;">${escapeHtml(c)}</button>`).join('')}
  </div>
  <div id="libTabResults"></div>`;
  main.innerHTML = html;

  function renderResults(filter){
    const q = (filter||'').trim().toLowerCase();
    const resultsEl = document.getElementById('libTabResults');
    let rhtml = '';
    let shown = 0;
    cats.forEach(cat=>{
      if(libraryCategoryFilter !== 'all' && libraryCategoryFilter !== cat) return;
      const items = EXERCISE_LIBRARY[cat].filter(name=>!q || name.toLowerCase().includes(q));
      if(items.length === 0) return;
      shown += items.length;
      rhtml += `<div class="card">
        <div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:var(--brass);margin-bottom:8px;">${escapeHtml(cat)} <span style="color:var(--text-faint);">· ${items.length}</span></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">
          ${items.map(name=>`<span style="background:var(--surface-2);border:1px solid var(--border);color:var(--text);font-size:12px;padding:6px 12px;border-radius:20px;">${escapeHtml(name)}</span>`).join('')}
        </div>
      </div>`;
    });
    if(shown === 0) rhtml = `<div class="emptystate">No exercises match your search.</div>`;
    resultsEl.innerHTML = rhtml;
  }
  renderResults('');
  document.getElementById('libTabSearchInput').oninput = e=>renderResults(e.target.value);
  main.querySelectorAll('.libTabCatChip').forEach(b=>{
    b.onclick = ()=>{ libraryCategoryFilter = b.dataset.cat; renderLibraryTab(main); };
  });
}

function renderExerciseLibrary(main, dayKey, swapIndex){
  const plan = currentEditorPlan();
  const cats = Object.keys(EXERCISE_LIBRARY);
  const swapping = swapIndex !== undefined && swapIndex !== null;
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
    <div class="section-label" style="margin:0;">${swapping ? 'Swap exercise' : 'Exercise library'}</div>
    <button id="closeLibraryBtn" style="background:none;border:none;color:var(--text-faint);font-family:var(--font-mono);font-size:11px;">Close</button>
  </div>
  ${swapping ? `<div style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">Replacing "${escapeHtml(plan[dayKey].exercises[swapIndex].name)}" — target and Hero flag stay as they are, just the exercise changes.</div>` : ''}
  <input type="text" id="libSearchInput" autocomplete="off" placeholder="Search exercises…" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:10px;font-size:14px;margin-bottom:14px;">
  <div id="libResults"></div>`;
  main.innerHTML = html;
  function renderResults(filter){
    const q = (filter||'').trim().toLowerCase();
    const resultsEl = document.getElementById('libResults');
    let rhtml = '';
    cats.forEach(cat=>{
      const items = EXERCISE_LIBRARY[cat].filter(name=>!q || name.toLowerCase().includes(q));
      if(items.length === 0) return;
      rhtml += `<div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:var(--text-faint);margin-top:10px;margin-bottom:6px;">${cat.toUpperCase()}</div><div style="display:flex;flex-wrap:wrap;gap:6px;">`;
      items.forEach(name=>{
        rhtml += `<button class="libExerciseBtn" data-name="${escapeAttr(name)}" style="background:var(--surface-2);border:1px solid var(--border);color:var(--text-dim);font-size:12px;padding:6px 12px;border-radius:20px;">${escapeHtml(name)}</button>`;
      });
      rhtml += `</div>`;
    });
    if(!rhtml) rhtml = `<div class="emptystate">No matches — try a different search, or add it as a custom exercise.</div>`;
    resultsEl.innerHTML = rhtml;
    resultsEl.querySelectorAll('.libExerciseBtn').forEach(b=>{
      b.onclick = ()=>{
        if(swapping){
          plan[dayKey].exercises[swapIndex].name = b.dataset.name;
        } else {
          plan[dayKey].exercises.push({ name: b.dataset.name, target:'', hero:false });
        }
        if(editorMode !== 'template') savePlan();
        renderProgramEditor(main);
      };
    });
  }
  renderResults('');
  document.getElementById('closeLibraryBtn').onclick = ()=>renderProgramEditor(main);
  document.getElementById('libSearchInput').oninput = e=>renderResults(e.target.value);
}

// ---------- PROGRAM VIEW ----------
// ---------- IMPORT PROGRAM FROM NOTES ----------
let programImportPreview = [];
function guessDayKeyFromTitle(title){
  const low = title.toLowerCase();
  return DAY_ORDER.find(d=>low.includes(d.toLowerCase())) || null;
}
function parseProgramExerciseLine(line){
  const clean = line.replace(/^[-•*]\s*/, '').trim();
  if(!clean) return null;
  const targetRe = /(\d+\s*[x×]\s*[\d\-–]+(?:\s*reps?)?)/i;
  const tm = targetRe.exec(clean);
  let name, target = '';
  if(tm){
    target = tm[0].replace(/\s+/g,'').replace('×','x');
    name = (clean.slice(0,tm.index) + clean.slice(tm.index+tm[0].length)).replace(/^[-:,\s]+|[-:,\s]+$/g,'').trim();
  } else {
    name = clean;
  }
  if(!name) return null;
  return { name, target, hero:false };
}
function parseProgramText(text){
  const blocks = text.split(/\n\s*\n/);
  const results = [];
  blocks.forEach(block=>{
    const lines = block.split('\n').map(l=>l.trim()).filter(Boolean);
    if(lines.length === 0) return;
    const title = lines[0];
    const exercises = lines.slice(1).map(parseProgramExerciseLine).filter(Boolean);
    if(exercises.length === 0) return;
    results.push({ id: uid(), title, dayKey: guessDayKeyFromTitle(title), exercises, skip:false });
  });
  return results;
}
function loadExternalScript(src){
  return new Promise((resolve, reject)=>{
    if(document.querySelector(`script[src="${src}"]`)){ resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = ()=>resolve();
    s.onerror = ()=>reject(new Error('Failed to load a required library — check your connection'));
    document.head.appendChild(s);
  });
}
async function extractTextFromProgramFile(file){
  const name = file.name.toLowerCase();
  if(name.endsWith('.pdf')){
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    let text = '';
    for(let i=1;i<=pdf.numPages;i++){
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      text += content.items.map(it=>it.str).join(' ') + '\n\n';
    }
    return text;
  }
  if(name.endsWith('.docx')){
    await loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js');
    const buf = await file.arrayBuffer();
    const result = await window.mammoth.extractRawText({ arrayBuffer: buf });
    return result.value;
  }
  return await file.text();
}
function renderProgramImportForm(main){
  main.innerHTML = `
    <div class="section-label">Import program from notes</div>
    <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:12px;">
      Paste a program from somewhere else — a coach's notes, an old template. Start each day with a title on its own line (day name helps but isn't required, e.g. "Monday — Upper" or just "Upper"), then list exercises underneath, one per line. Separate days with a blank line.
      Stuck for content? Ask Claude in chat to write a program in exactly this format and paste the reply in below.
    </div>
    <input type="file" id="programDocInput" accept=".pdf,.docx,.txt,.md" style="display:none;">
    <button id="programDocBtn" class="pill" style="width:100%;padding:11px;border-style:dashed;margin-bottom:12px;">&#128196; Or upload a document (PDF / Word / text)</button>
    <textarea id="programImportTextarea" rows="12" placeholder="Monday — Upper
Bench press 3x8-10
Lat pulldown 3x10-12

Wednesday — Lower
Squat 4x6-8
Leg curl 3x10-12" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:10px;font-family:var(--font-mono);font-size:13px;margin-bottom:12px;box-sizing:border-box;"></textarea>
    <div style="display:flex;gap:10px;">
      <button id="cancelProgramImportBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Cancel</button>
      <button id="parseProgramImportBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Parse notes</button>
    </div>
  `;
  document.getElementById('cancelProgramImportBtn').onclick = ()=>renderProgram(main);
  document.getElementById('programDocBtn').onclick = ()=>document.getElementById('programDocInput').click();
  document.getElementById('programDocInput').onchange = async e=>{
    const file = e.target.files[0];
    if(!file) return;
    const btn = document.getElementById('programDocBtn');
    btn.textContent = 'Reading document…';
    btn.disabled = true;
    try{
      const text = await extractTextFromProgramFile(file);
      document.getElementById('programImportTextarea').value = text.trim();
      showToast('Text extracted — review it below, then Parse notes');
    }catch(err){
      showToast(err.message || "Couldn't read that file");
    }
    btn.textContent = '📄 Or upload a document (PDF / Word / text)';
    btn.disabled = false;
  };
  document.getElementById('parseProgramImportBtn').onclick = ()=>{
    const text = document.getElementById('programImportTextarea').value;
    programImportPreview = parseProgramText(text);
    renderProgramImportPreview(main);
  };
}
function renderProgramImportPreview(main){
  if(programImportPreview.length === 0){
    main.innerHTML = `<div class="emptystate">Couldn't find any days with exercises in that text. Make sure each day has a title line followed by exercise lines, with a blank line between days.</div>
      <button id="backToProgramImportBtn" class="pill active" style="width:100%;padding:11px;margin-top:12px;">Try again</button>`;
    document.getElementById('backToProgramImportBtn').onclick = ()=>renderProgramImportForm(main);
    return;
  }
  let html = `<div class="section-label">Found ${programImportPreview.length} day${programImportPreview.length>1?'s':''}</div>
    <div style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">Assign each to a day of your week. Importing will replace that day's current exercise list — set to "Don't import" to skip one.</div>`;
  programImportPreview.forEach((blk,i)=>{
    html += `<div class="card">
      <div style="font-family:var(--font-display);font-weight:600;font-size:14px;margin-bottom:6px;">${escapeHtml(blk.title)}</div>
      <div style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">${blk.exercises.map(e=>escapeHtml(e.name)+(e.target?` (${escapeHtml(e.target)})`:'')).join(', ')}</div>
      <div class="field" style="max-width:220px;"><label>Import into</label>
        <select class="programImportDaySelect" data-idx="${i}">
          <option value="" ${!blk.dayKey?'selected':''}>Don't import</option>
          ${DAY_ORDER.map(d=>`<option value="${d}" ${blk.dayKey===d?'selected':''}>${d} — currently: ${escapeAttr(PLAN[d].label)}</option>`).join('')}
        </select>
      </div>
    </div>`;
  });
  const assignedDays = programImportPreview.filter(b=>b.dayKey).map(b=>b.dayKey);
  const dupes = assignedDays.filter((d,i)=>assignedDays.indexOf(d)!==i);
  if(dupes.length){
    html += `<div style="background:var(--rust-dim);border:1px solid var(--rust-dim);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:var(--rust);">
      More than one day is assigned to the same slot (${[...new Set(dupes)].join(', ')}) — only the last one will be kept.
    </div>`;
  }
  const includeCount = new Set(assignedDays).size;
  html += `<div class="field" style="margin-bottom:10px;"><label>Template name (only needed if saving as a template)</label>
    <input type="text" id="importTemplateName" autocomplete="off" placeholder="e.g. Glute-focus 4-day"></div>
  <div style="display:flex;gap:10px;margin-top:4px;flex-wrap:wrap;">
    <button id="cancelProgramImportBtn2" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Cancel</button>
    <button id="commitProgramImportBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Apply ${includeCount} day${includeCount!==1?'s':''} now</button>
    <button id="saveAsTemplateImportBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--brass);background:none;color:var(--brass);font-family:var(--font-display);font-weight:600;font-size:13px;">Save as template instead</button>
  </div>`;
  main.innerHTML = html;
  main.querySelectorAll('.programImportDaySelect').forEach(sel=>{
    sel.onchange = e=>{ programImportPreview[sel.dataset.idx].dayKey = e.target.value || null; renderProgramImportPreview(main); };
  });
  document.getElementById('cancelProgramImportBtn2').onclick = ()=>{ programImportPreview=[]; renderProgram(main); };
  document.getElementById('commitProgramImportBtn').onclick = ()=>{
    const toApply = programImportPreview.filter(b=>b.dayKey);
    toApply.forEach(blk=>{
      PLAN[blk.dayKey].type = 'lift';
      PLAN[blk.dayKey].exercises = blk.exercises.map(e=>({ name:e.name, target:e.target, hero:false }));
    });
    savePlan();
    syncPlanToActiveTemplate();
    showToast(`Imported ${new Set(toApply.map(b=>b.dayKey)).size} day${new Set(toApply.map(b=>b.dayKey)).size!==1?'s':''} into your program`);
    programImportPreview = [];
    renderProgram(main);
  };
  document.getElementById('saveAsTemplateImportBtn').onclick = ()=>{
    const name = document.getElementById('importTemplateName').value.trim();
    if(!name){ showToast('Give the template a name first'); return; }
    const toApply = programImportPreview.filter(b=>b.dayKey);
    if(toApply.length === 0){ showToast('Assign at least one day first'); return; }
    const newPlan = {};
    DAY_ORDER.forEach(k=>{
      const blk = toApply.find(b=>b.dayKey===k);
      if(blk){
        newPlan[k] = { label: blk.title, type: 'lift', exercises: blk.exercises.map(e=>({ name:e.name, target:e.target, hero:false })) };
      } else {
        newPlan[k] = { label: 'Rest', type: 'rest', desc: '' };
      }
    });
    templates.push({ id: uid(), name, createdDate: todayISO(), plan: newPlan });
    saveTemplates();
    showToast(`Saved "${name}" as a template — apply it from Templates whenever you want`);
    programImportPreview = [];
    renderProgram(main);
  };
}

// ---------- TRAINING-BLOCK TEMPLATES ----------
const TEMPLATES_KEY = 'core-performance-templates';
let templates = [];
function loadTemplates(){
  try{
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if(raw) templates = JSON.parse(raw);
  }catch(e){ templates = []; }
}
function saveTemplates(){
  try{ localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates)); }
  catch(e){ showToast("Couldn't save template"); }
}
function templateDaySummary(plan){
  const liftDays = DAY_ORDER.filter(k=>plan[k] && plan[k].type==='lift').length;
  const cardioDays = DAY_ORDER.filter(k=>plan[k] && plan[k].type==='cardio').length;
  const restDays = DAY_ORDER.filter(k=>plan[k] && plan[k].type==='rest').length;
  return `${liftDays} lift · ${cardioDays} cardio · ${restDays} rest`;
}
function renderTemplatesScreen(main){
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
    <span class="section-label" style="margin:0;">Training-block templates</span>
    <button id="templatesDoneBtn" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;">DONE</button>
  </div>
  <div style="font-size:12px;color:var(--text-dim);line-height:1.5;margin-bottom:14px;">
    Save your current program as a reusable starting point for future blocks, or load a saved one to replace what's active now.
  </div>
  <div class="card" style="margin-bottom:14px;">
    <div class="section-label">Save current program</div>
    <div class="field" style="margin-bottom:10px;"><label>Template name</label>
      <input type="text" id="templateNameInput" autocomplete="off" placeholder="e.g. Hypertrophy block v2">
    </div>
    <button id="saveTemplateBtn" style="width:100%;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Save as template</button>
  </div>
  <div class="section-label">Saved templates</div>`;
  if(templates.length === 0){
    html += `<div class="emptystate">No templates saved yet.</div>`;
  } else {
    [...templates].sort((a,b)=>b.createdDate.localeCompare(a.createdDate)).forEach(t=>{
      html += `<div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">
          <div>
            <div style="font-family:var(--font-display);font-weight:600;font-size:14px;">${escapeHtml(t.name)}</div>
            <div style="font-size:11px;color:var(--text-faint);font-family:var(--font-mono);margin-top:2px;">Saved ${formatAU(t.createdDate)} · ${templateDaySummary(t.plan)}</div>
          </div>
        </div>
        <div style="display:flex;gap:10px;">
          <button class="editTemplateBtn" data-id="${t.id}" style="flex:1;padding:9px;border-radius:8px;border:1px solid var(--brass);background:none;color:var(--brass);font-family:var(--font-mono);font-weight:600;font-size:12px;">Edit</button>
          <button class="applyTemplateBtn" data-id="${t.id}" style="flex:1;padding:9px;border-radius:8px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-mono);font-weight:600;font-size:12px;">Apply</button>
          <button class="deleteTemplateBtn" data-id="${t.id}" style="padding:9px 14px;border-radius:8px;border:1px solid var(--rust);background:none;color:var(--rust);font-family:var(--font-mono);font-size:12px;">Delete</button>
        </div>
      </div>`;
    });
  }
  main.innerHTML = html;
  document.getElementById('templatesDoneBtn').onclick = ()=>renderProgram(main);
  main.querySelectorAll('.editTemplateBtn').forEach(btn=>{
    btn.onclick = ()=>{
      editorMode = 'template';
      editingTemplateId = btn.dataset.id;
      renderProgramEditor(main);
    };
  });
  document.getElementById('saveTemplateBtn').onclick = ()=>{
    const name = document.getElementById('templateNameInput').value.trim();
    if(!name){ showToast('Give the template a name first'); return; }
    const newT = { id: uid(), name, createdDate: todayISO(), plan: JSON.parse(JSON.stringify(PLAN)) };
    templates.push(newT);
    saveTemplates();
    setActiveTemplate(newT.id);
    showToast('Template saved and linked to your program');
    renderTemplatesScreen(main);
  };
  main.querySelectorAll('.applyTemplateBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const t = templates.find(x=>x.id===btn.dataset.id);
      if(!t) return;
      if(!confirm(`Apply "${t.name}"? This replaces your entire current program (all days and exercises). Your logged history isn't affected.`)) return;
      applyTemplateToPlan(t);
      showToast(`Applied "${t.name}" — now your active template`);
      renderProgram(main);
    };
  });
  main.querySelectorAll('.deleteTemplateBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const t = templates.find(x=>x.id===btn.dataset.id);
      if(!t) return;
      if(!confirm(`Delete template "${t.name}"? This can't be undone.`)) return;
      templates = templates.filter(x=>x.id!==btn.dataset.id);
      if(settings.activeTemplateId === btn.dataset.id) setActiveTemplate(null);
      saveTemplates();
      renderTemplatesScreen(main);
    };
  });
}

function renderProgram(main){
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
    <div class="section-label" style="margin:0;">Weekly split</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <button id="templatesBtn" class="pill" style="padding:6px 14px;">Templates</button>
      <button id="importProgramBtn" class="pill" style="padding:6px 14px;">Import from notes</button>
      <button id="editProgramBtn" class="pill active" style="padding:6px 14px;">Edit program</button>
    </div>
  </div>`;
  const linked = activeTemplate();
  html += linked
    ? `<div class="card" style="border-color:var(--brass);margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
        <div style="font-size:12px;color:var(--text-dim);line-height:1.4;">Linked to template <b style="color:var(--text);">${escapeHtml(linked.name)}</b> — edits here update it too.</div>
        <button id="unlinkTemplateBtn" style="background:none;border:1px solid var(--border);color:var(--text-faint);border-radius:6px;padding:6px 10px;font-family:var(--font-mono);font-size:11px;flex-shrink:0;">Unlink</button>
      </div>`
    : `<div style="font-size:11px;color:var(--text-faint);margin-bottom:12px;">Not linked to a template. Apply one under Templates to edit it directly from here.</div>`;
  DAY_ORDER.forEach(k=>{
    const d = PLAN[k];
    let sub;
    if(d.type==='lift'){
      const exList = (d.exercises||[]).filter(e=>e.name);
      sub = exList.length ? exList.map(e=>{
        const dl = computeDeloadTarget(e.target);
        const dw = computeDeloadWeightSuggestion(e.name);
        return `<div style="margin-top:3px;">${escapeHtml(e.name)}${e.target?` <span style="color:var(--text-faint);">${escapeHtml(e.target)}</span>`:''}${dl?` <span style="color:var(--steel);">· deload ${escapeHtml(dl)}${dw!==null?` (${fmtWeight(dw)})`:''}</span>`:''}</div>`;
      }).join('') : 'No exercises added yet';
    } else {
      sub = escapeHtml(d.desc||'');
    }
    html += `<div class="progrow" style="margin-bottom:6px;align-items:flex-start;">
      <div><div class="wk">${k.toUpperCase()}</div><div class="ph">${escapeHtml(d.label)}</div>
      <div style="font-size:11px;color:var(--text-faint);margin-top:2px;max-width:260px;">${sub}</div>
      </div>
      <span class="pill" style="background:none;flex-shrink:0;">${d.type.toUpperCase()}</span>
    </div>`;
  });
  html += `<div class="section-label" style="margin-top:18px;">12-week structure</div><div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;">`;
  PHASES.forEach(p=>{
    html += `<div class="card" style="flex:0 0 auto;padding:10px 14px;margin-bottom:0;"><div class="wk">WK ${p.weeks}</div><div class="ph" style="color:${p.label==='Deload'?'var(--steel)':'var(--text)'};">${p.label}</div></div>`;
  });
  html += `</div>`;
  html += `<div style="font-size:11px;color:var(--text-faint);margin-bottom:18px;">Each lift's deload version (Wk 4, Wk 8, or an adaptive deload week) shows as reference right next to its normal target under "Weekly split," so the two always match up.</div>`;
  html += `<div class="section-label">Progression rules</div>`;
  RULES.forEach((r,i)=>{
    html += `<div class="rulerow"><span class="n">${String(i+1).padStart(2,'0')}</span><span class="t">${r}</span></div>`;
  });
  main.innerHTML = html;
  const unlinkBtn = document.getElementById('unlinkTemplateBtn');
  if(unlinkBtn) unlinkBtn.onclick = ()=>{ setActiveTemplate(null); showToast('Unlinked'); renderProgram(main); };
  document.getElementById('editProgramBtn').onclick = ()=>{ editingProgram = true; editorMode = 'live'; editingTemplateId = null; renderProgramEditor(main); };
  document.getElementById('importProgramBtn').onclick = ()=>renderProgramImportForm(main);
  document.getElementById('templatesBtn').onclick = ()=>renderTemplatesScreen(main);
}

function renderProgramEditor(main){
  const plan = currentEditorPlan();
  const headerLabel = editorMode==='template'
    ? `Edit template: ${escapeHtml((templates.find(t=>t.id===editingTemplateId)||{}).name||'')}`
    : 'Edit program';
  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:8px;">
    <div class="section-label" style="margin:0;">${headerLabel}</div>
    <button id="doneEditingBtn" class="pill active" style="padding:6px 14px;flex-shrink:0;">Done</button>
  </div>`;
  DAY_ORDER.forEach(k=>{
    const d = plan[k];
    html += `<div class="card">
      <div class="section-label">${k.toUpperCase()}</div>
      <div class="row2" style="margin-bottom:10px;">
        <div class="field"><label>Type</label>
          <select class="dayTypeSelect" data-day="${k}">
            <option value="rest" ${d.type==='rest'?'selected':''}>Rest</option>
            <option value="cardio" ${d.type==='cardio'?'selected':''}>Cardio</option>
            <option value="lift" ${d.type==='lift'?'selected':''}>Lift</option>
          </select>
        </div>
        <div class="field"><label>Label</label><input type="text" class="dayLabelInput" autocomplete="off" data-day="${k}" value="${escapeAttr(d.label)}"></div>
      </div>`;
    if(d.type !== 'lift'){
      html += `<div class="field"><label>Description</label><input type="text" class="dayDescInput" autocomplete="off" data-day="${k}" value="${escapeAttr(d.desc||'')}" placeholder="e.g. easy 5k, rest, mobility"></div>`;
    } else {
      html += `<div class="section-label" style="margin-top:10px;">Exercises</div>`;
      (d.exercises||[]).forEach((ex,i)=>{
        const dl = computeDeloadTarget(ex.target);
        const dw = computeDeloadWeightSuggestion(ex.name);
        const dlText = dl ? `Deload: ${dl}${dw!==null?` — try ${fmtWeight(dw)}`:''}` : '';
        html += `<div style="margin-bottom:6px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <input class="exNameEdit" autocomplete="off" data-day="${k}" data-exidx="${i}" value="${escapeAttr(ex.name)}" placeholder="Exercise name" style="flex:1;min-width:0;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:6px;padding:7px 8px;font-size:13px;">
            <input class="exTargetEdit" autocomplete="off" data-day="${k}" data-exidx="${i}" value="${escapeAttr(ex.target||'')}" placeholder="3x8-10" style="width:66px;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:6px;padding:7px 6px;font-size:12px;font-family:var(--font-mono);">
            <button class="heroToggleBtn" data-day="${k}" data-exidx="${i}" style="background:none;border:1px solid ${ex.hero?'var(--rust)':'var(--border)'};color:${ex.hero?'var(--rust)':'var(--text-faint)'};border-radius:6px;padding:6px 7px;font-size:10px;font-family:var(--font-mono);flex-shrink:0;">HERO</button>
            <button class="removeExEdit" data-day="${k}" data-exidx="${i}" style="background:none;border:none;color:var(--text-faint);font-size:15px;flex-shrink:0;">&times;</button>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:3px;margin-left:2px;">
            <div class="exDeloadPreview" data-day="${k}" data-exidx="${i}" style="font-size:10px;color:var(--steel);font-family:var(--font-mono);">${escapeHtml(dlText)}</div>
            <button class="swapExBtn" data-day="${k}" data-exidx="${i}" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:10px;padding:0;">&#8646; Swap exercise</button>
          </div>
        </div>`;
      });
      html += `<div style="display:flex;gap:14px;margin-top:2px;">
        <button class="addExEdit" data-day="${k}" style="background:none;border:none;color:var(--steel);font-family:var(--font-mono);font-size:11px;">+ Add custom</button>
        <button class="browseLibBtn" data-day="${k}" style="background:none;border:none;color:var(--brass);font-family:var(--font-mono);font-size:11px;">+ Browse library</button>
      </div>`;
    }
    html += `</div>`;
  });
  main.innerHTML = html;
  wireProgramEditor(main);
}

function wireProgramEditor(main){
  const plan = currentEditorPlan();
  document.getElementById('doneEditingBtn').onclick = ()=>finishEditingPlan(main);
  main.querySelectorAll('.dayTypeSelect').forEach(sel=>{
    sel.onchange = e=>{
      const day = sel.dataset.day;
      plan[day].type = e.target.value;
      if(e.target.value==='lift' && !plan[day].exercises) plan[day].exercises = [];
      renderProgramEditor(main);
    };
  });
  main.querySelectorAll('.dayLabelInput').forEach(inp=>{ inp.oninput = e=>{ plan[inp.dataset.day].label = e.target.value; }; });
  main.querySelectorAll('.dayDescInput').forEach(inp=>{ inp.oninput = e=>{ plan[inp.dataset.day].desc = e.target.value; }; });
  main.querySelectorAll('.exNameEdit').forEach(inp=>{ inp.oninput = e=>{ plan[inp.dataset.day].exercises[inp.dataset.exidx].name = e.target.value; }; });
  main.querySelectorAll('.exTargetEdit').forEach(inp=>{
    inp.oninput = e=>{
      plan[inp.dataset.day].exercises[inp.dataset.exidx].target = e.target.value;
      const preview = main.querySelector(`.exDeloadPreview[data-day="${inp.dataset.day}"][data-exidx="${inp.dataset.exidx}"]`);
      if(preview){
        const dl = computeDeloadTarget(e.target.value);
        const exName = plan[inp.dataset.day].exercises[inp.dataset.exidx].name;
        const dw = computeDeloadWeightSuggestion(exName);
        preview.textContent = dl ? `Deload: ${dl}${dw!==null?` — try ${fmtWeight(dw)}`:''}` : '';
      }
    };
  });
  main.querySelectorAll('.heroToggleBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const day = btn.dataset.day, idx = btn.dataset.exidx;
      plan[day].exercises[idx].hero = !plan[day].exercises[idx].hero;
      renderProgramEditor(main);
    };
  });
  main.querySelectorAll('.removeExEdit').forEach(btn=>{
    btn.onclick = ()=>{
      const day = btn.dataset.day, idx = parseInt(btn.dataset.exidx);
      plan[day].exercises.splice(idx,1);
      renderProgramEditor(main);
    };
  });
  main.querySelectorAll('.addExEdit').forEach(btn=>{
    btn.onclick = ()=>{
      const day = btn.dataset.day;
      if(!plan[day].exercises) plan[day].exercises=[];
      plan[day].exercises.push({name:'', target:'', hero:false});
      renderProgramEditor(main);
    };
  });
  main.querySelectorAll('.browseLibBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const day = btn.dataset.day;
      if(!plan[day].exercises) plan[day].exercises=[];
      renderExerciseLibrary(main, day);
    };
  });
  main.querySelectorAll('.swapExBtn').forEach(btn=>{
    btn.onclick = ()=>{
      renderExerciseLibrary(main, btn.dataset.day, parseInt(btn.dataset.exidx, 10));
    };
  });
}

// ---------- utils ----------
function escapeHtml(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function escapeAttr(s){ return escapeHtml(s); }

// ---------- init ----------
function daysSinceLastBackup(){
  if(!settings.lastBackupAt) return null;
  return Math.floor((new Date(todayISO()) - new Date(settings.lastBackupAt)) / 86400000);
}
function renderBackupReminder(){
  const el = document.getElementById('backupReminderBanner');
  if(!el) return;
  const days = daysSinceLastBackup();
  if(days === null){
    el.innerHTML = `<div style="background:var(--rust-dim);border:1px solid var(--rust-dim);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:var(--rust);">You haven't downloaded a backup yet — worth doing now.</div>`;
  } else if(days >= 7){
    el.innerHTML = `<div style="background:var(--rust-dim);border:1px solid var(--rust-dim);border-radius:8px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:var(--rust);">It's been ${days} days since your last backup (${formatAU(settings.lastBackupAt)}) — worth downloading a fresh one.</div>`;
  } else {
    el.innerHTML = `<div style="font-size:11px;color:var(--text-faint);margin-bottom:12px;">Last backup: ${formatAU(settings.lastBackupAt)} (${days} day${days!==1?'s':''} ago)</div>`;
  }
}
function renderDeloadOverridesSection(){
  const el = document.getElementById('deloadOverridesSection');
  if(!el) return;
  const boundaries = computeWeekBoundaries();
  const natural4 = new Date(new Date(settings.startDate+'T00:00:00').getTime() + 21*86400000);
  const natural8 = new Date(new Date(settings.startDate+'T00:00:00').getTime() + 49*86400000);
  const overrides = settings.deloadStartOverrides || {};
  function row(weekNum, naturalDate, actualDate){
    const naturalISO = dateToISO(naturalDate);
    const actualISO = dateToISO(actualDate);
    const isOverridden = !!overrides[weekNum];
    return `
      <div style="margin-bottom:14px;">
        <div style="font-size:12px;color:var(--text-dim);margin-bottom:4px;">Deload ${weekNum===4?'1':'2'} (normally Week ${weekNum}, ${formatAU(naturalISO)})</div>
        <div style="display:flex;gap:8px;align-items:center;">
          <div style="overflow:hidden;border-radius:8px;flex:1;"><input type="date" class="deloadOverrideInput" data-week="${weekNum}" value="${actualISO}" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;box-sizing:border-box;"></div>
          ${isOverridden ? `<button class="clearDeloadOverrideBtn" data-week="${weekNum}" style="background:none;border:1px solid var(--border);color:var(--text-faint);border-radius:8px;padding:9px 10px;font-family:var(--font-mono);font-size:11px;flex-shrink:0;">Reset</button>` : ''}
        </div>
      </div>`;
  }
  el.innerHTML = `
    <h3 style="font-size:14px;">Deload timing</h3>
    <p>Push a deload back (or move it earlier) by changing its actual start date — everything after it shifts to match, nothing before it is affected.</p>
    ${row(4, natural4, new Date(boundaries[3].getTime()))}
    ${row(8, natural8, new Date(boundaries[7].getTime()))}
  `;
  el.querySelectorAll('.deloadOverrideInput').forEach(inp=>{
    inp.onchange = e=>{
      const week = parseInt(inp.dataset.week, 10);
      if(!settings.deloadStartOverrides) settings.deloadStartOverrides = {};
      settings.deloadStartOverrides[week] = e.target.value;
      saveSettings();
      renderDeloadOverridesSection();
      renderAll();
      showToast(`Deload ${week===4?'1':'2'} moved to ${formatAU(e.target.value)}`);
    };
  });
  el.querySelectorAll('.clearDeloadOverrideBtn').forEach(btn=>{
    btn.onclick = ()=>{
      const week = parseInt(btn.dataset.week, 10);
      if(settings.deloadStartOverrides) delete settings.deloadStartOverrides[week];
      saveSettings();
      renderDeloadOverridesSection();
      renderAll();
      showToast(`Deload ${week===4?'1':'2'} reset to its normal date`);
    };
  });
}
document.getElementById('settingsBtn').onclick = ()=>{
  document.getElementById('startDateInput').value = settings.startDate;
  document.getElementById('reminderToggle').checked = !!settings.reminderEnabled;
  document.getElementById('reminderTimeInput').value = settings.reminderTime || '19:00';
  renderBackupReminder();
  renderDeloadOverridesSection();
  document.getElementById('settingsOverlay').classList.add('show');
};
document.getElementById('reminderToggle').onchange = async e=>{
  const on = e.target.checked;
  if(on && 'Notification' in window && Notification.permission === 'default'){
    try{ await Notification.requestPermission(); }catch(err){}
  }
  settings.reminderEnabled = on;
  saveSettings();
  if(on && 'Notification' in window && Notification.permission !== 'granted'){
    showToast('Notifications are off for this app — you\'ll see an in-app reminder only', 3500);
  } else {
    showToast(on ? 'Daily reminder on' : 'Daily reminder off');
  }
  await registerPushServiceWorker();
  rescheduleDailyReminders();
  renderAll();
};
document.getElementById('testNotifBtn').onclick = async ()=>{
  if(!('Notification' in window)){ showToast('Notifications not supported here — open from the Home Screen icon', 4000); return; }
  if(Notification.permission === 'default'){ try{ await Notification.requestPermission(); }catch(err){} }
  if(Notification.permission !== 'granted'){ showToast('Notifications are blocked — allow them in your phone settings for this app', 4500); return; }
  await registerPushServiceWorker();
  const id = await scheduleBackgroundRestAlarm(5, 'Test notification', 'It works — push notifications are set up.');
  showToast(id ? 'Sent — close the app and wait ~5 seconds' : 'Could not reach the notification server', 4000);
};
document.getElementById('reminderTimeInput').onchange = e=>{
  if(!e.target.value) return;
  settings.reminderTime = e.target.value;
  saveSettings();
  rescheduleDailyReminders();
  renderAll();
};
document.getElementById('reviewProgramBtn').onclick = ()=>{
  document.getElementById('completeOverlay').classList.remove('show');
  settings.completeAcknowledged = true;
  saveSettings();
  view = 'program';
  renderAll();
};
document.getElementById('dismissCompleteBtn').onclick = ()=>{
  settings.completeAcknowledged = true;
  saveSettings();
  document.getElementById('completeOverlay').classList.remove('show');
};
document.getElementById('startNewBlockBtn').onclick = ()=>{
  const v = document.getElementById('newBlockDateInput').value;
  if(!v){ showToast('Pick a date first'); return; }
  settings.startDate = v;
  settings.completeAcknowledged = false;
  // Old block's deferred-deload dates and adaptive deload belong to the old
  // block. Left in place, they drag the new block's week 4/8 back to old
  // dates, so the new block still computed as "Complete" and the overlay
  // popped straight back up.
  settings.deloadStartOverrides = {};
  settings.adaptiveDeloadStart = null;
  saveSettings();
  const tid = document.getElementById('newBlockTemplateSelect').value;
  const tmpl = tid ? templates.find(x=>x.id===tid) : null;
  if(tmpl){
    applyTemplateToPlan(tmpl);
  }
  document.getElementById('completeOverlay').classList.remove('show');
  renderAll();
  if(getPhaseForDate(todayISO()).phase === 'Complete'){
    showToast('That start date is over 12 weeks ago — pick a more recent one', 3500);
  } else {
    showToast('New block started — week 1 begins ' + formatAU(v));
  }
};

document.getElementById('cancelSettings').onclick = ()=>document.getElementById('settingsOverlay').classList.remove('show');
document.getElementById('saveSettings').onclick = ()=>{
  const v = document.getElementById('startDateInput').value;
  if(v){
    if(v !== settings.startDate){ settings.deloadStartOverrides = {}; settings.adaptiveDeloadStart = null; settings.completeAcknowledged = false; }
    settings.startDate = v; saveSettings(); renderAll(); showToast('Start date updated');
  }
  document.getElementById('settingsOverlay').classList.remove('show');
};

document.getElementById('exportDataBtn').onclick = ()=>{
  const backup = {
    exportedAt: new Date().toISOString(),
    app: 'core-performance',
    sessions, cycleEntries, settings, PLAN, goals, readinessEntries, measureEntries, templates, habits, exerciseGroups,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `core-performance-backup-${todayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
  settings.lastBackupAt = todayISO();
  saveSettings();
  renderBackupReminder();
  showToast('Backup downloaded');
};

document.getElementById('importDataBtn').onclick = ()=>{
  document.getElementById('importFileInput').click();
};
document.getElementById('importFileInput').onchange = (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = ()=>{
    try{
      const backup = JSON.parse(reader.result);
      if(!backup || !Array.isArray(backup.sessions)){ showToast('That file doesn\'t look like a valid backup'); return; }
      const existingDates = new Set(sessions.map(s=>s.date));
      const toAdd = backup.sessions.filter(s=>!existingDates.has(s.date));
      sessions = [...sessions, ...toAdd];
      saveData();
      if(backup.PLAN && typeof backup.PLAN === 'object'){
        PLAN = backup.PLAN;
        savePlan();
      }
      if(backup.settings && typeof backup.settings === 'object'){
        settings = {...settings, ...backup.settings};
        saveSettings();
      }
      if(Array.isArray(backup.cycleEntries)){
        const existingCycleDates = new Set(cycleEntries.map(c=>c.date));
        const cycleToAdd = backup.cycleEntries.filter(c=>!existingCycleDates.has(c.date));
        cycleEntries = [...cycleEntries, ...cycleToAdd];
        saveCycleData();
      }
      if(Array.isArray(backup.goals)){
        const existingGoalIds = new Set(goals.map(g=>g.id));
        const goalsToAdd = backup.goals.filter(g=>!existingGoalIds.has(g.id));
        goals = [...goals, ...goalsToAdd];
        saveGoals();
      }
      if(Array.isArray(backup.readinessEntries)){
        const existingReadinessDates = new Set(readinessEntries.map(r=>r.date));
        const readinessToAdd = backup.readinessEntries.filter(r=>!existingReadinessDates.has(r.date));
        readinessEntries = [...readinessEntries, ...readinessToAdd];
        saveReadinessData();
      }
      if(Array.isArray(backup.measureEntries)){
        const existingMeasureDates = new Set(measureEntries.map(m=>m.date));
        const measureToAdd = backup.measureEntries.filter(m=>!existingMeasureDates.has(m.date));
        measureEntries = [...measureEntries, ...measureToAdd];
        saveMeasureData();
      }
      if(Array.isArray(backup.templates)){
        const existingTemplateIds = new Set(templates.map(t=>t.id));
        const templatesToAdd = backup.templates.filter(t=>!existingTemplateIds.has(t.id));
        templates = [...templates, ...templatesToAdd];
        saveTemplates();
      }
      if(Array.isArray(backup.habits)){
        backup.habits.forEach(bh=>{
          const existing = habits.find(h=>h.id===bh.id);
          if(existing){
            const merged = new Set([...(existing.completions||[]), ...(bh.completions||[])]);
            existing.completions = [...merged];
          } else {
            habits.push(bh);
          }
        });
        saveHabits();
      }
      if(Array.isArray(backup.exerciseGroups)){
        backup.exerciseGroups.forEach(bg=>{
          if(bg.names && bg.names.length) linkExerciseNames(bg.names);
        });
      }
      document.getElementById('settingsOverlay').classList.remove('show');
      renderAll();
      const extras = [];
      if(backup.PLAN) extras.push('program');
      if(backup.settings) extras.push('settings');
      showToast(`Restored ${toAdd.length} session${toAdd.length!==1?'s':''}${extras.length?` + ${extras.join(' & ')}`:''} from backup`);
    }catch(err){
      showToast('Could not read that backup file');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
};

document.getElementById('confirmReset').onclick = ()=>{
  localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(IMPORT_FLAG);
  document.getElementById('settingsOverlay').classList.remove('show');
  loadData(); renderAll();
};

// ---------- GOALS ----------
function ensureGoalOverlay(){
  let ov = document.getElementById('goalFormOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'goalFormOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);display:none;align-items:flex-end;justify-content:center;z-index:200;';
  ov.innerHTML = `
    <div style="background:var(--surface);border-radius:16px 16px 0 0;padding:20px;width:100%;max-width:480px;">
      <div style="font-family:var(--font-display);font-weight:600;font-size:16px;margin-bottom:4px;">Set a goal</div>
      <div id="goalFormExName" style="color:var(--text-faint);font-size:12px;margin-bottom:14px;font-family:var(--font-mono);"></div>
      <div style="display:flex;gap:10px;margin-bottom:10px;">
        <div style="flex:1;"><label style="font-size:11px;color:var(--text-faint);display:block;margin-bottom:4px;">Target weight (kg)</label>
          <input id="goalTargetWeight" type="number" step="0.5" inputmode="decimal" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;box-sizing:border-box;"></div>
        <div style="flex:1;"><label style="font-size:11px;color:var(--text-faint);display:block;margin-bottom:4px;">Target reps</label>
          <input id="goalTargetReps" type="number" inputmode="numeric" style="width:100%;background:var(--surface-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:9px;font-size:14px;box-sizing:border-box;"></div>
      </div>
      <div style="font-size:11px;color:var(--text-faint);margin-bottom:6px;">Open-ended — no deadline, we'll just flag it whenever you hit it.</div>
      <button id="goalRemoveBtn" style="display:none;background:none;border:none;color:var(--rust);font-size:12px;font-family:var(--font-mono);margin-bottom:12px;padding:0;">Remove this goal</button>
      <div style="display:flex;gap:10px;">
        <button id="goalCancelBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Cancel</button>
        <button id="goalSaveBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Save goal</button>
      </div>
    </div>
  `;
  document.body.appendChild(ov);
  document.getElementById('goalCancelBtn').onclick = ()=>{ ov.style.display='none'; };
  document.getElementById('goalRemoveBtn').onclick = ()=>{
    const key = ov.dataset.key;
    goals = goals.filter(g=>!(g.key===key && !g.achieved));
    saveGoals();
    ov.style.display='none';
    showToast('Goal removed');
    if(view==='progress') renderProgress(document.getElementById('mainContent'));
  };
  document.getElementById('goalSaveBtn').onclick = ()=>{
    const w = parseFloat(document.getElementById('goalTargetWeight').value);
    const r = parseInt(document.getElementById('goalTargetReps').value, 10);
    if(isNaN(w) || isNaN(r) || w<=0 || r<=0){ showToast('Enter a target weight and reps'); return; }
    const key = ov.dataset.key, label = ov.dataset.label;
    goals = goals.filter(g=>!(g.key===key && !g.achieved));
    goals.push({ id: uid(), key, label, targetWeight:w, targetReps:r, createdDate: todayISO(), achieved:false, achievedDate:null });
    saveGoals();
    ov.style.display='none';
    showToast('Goal set');
    if(view==='progress') renderProgress(document.getElementById('mainContent'));
  };
  return ov;
}
function openGoalForm(key, label){
  const ov = ensureGoalOverlay();
  ov.dataset.key = key; ov.dataset.label = label;
  document.getElementById('goalFormExName').textContent = label;
  const existing = goals.find(g=>g.key===key && !g.achieved);
  document.getElementById('goalTargetWeight').value = existing ? existing.targetWeight : '';
  document.getElementById('goalTargetReps').value = existing ? existing.targetReps : '';
  document.getElementById('goalRemoveBtn').style.display = existing ? 'block' : 'none';
  ov.style.display = 'flex';
}

function ensureCelebrationOverlay(){
  let ov = document.getElementById('celebrationOverlay');
  if(ov) return ov;
  ov = document.createElement('div');
  ov.id = 'celebrationOverlay';
  ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.7);display:none;align-items:center;justify-content:center;z-index:220;padding:20px;';
  ov.innerHTML = `
    <div style="background:var(--surface);border-radius:16px;padding:24px 20px;width:100%;max-width:420px;text-align:center;">
      <div style="font-size:34px;margin-bottom:6px;">🎉</div>
      <div style="font-family:var(--font-display);font-weight:600;font-size:17px;margin-bottom:10px;">Goal smashed!</div>
      <div id="celebrationBody" style="font-size:13px;color:var(--text-dim);margin-bottom:20px;line-height:1.6;"></div>
      <div style="display:flex;gap:10px;">
        <button id="celebrationCloseBtn" style="flex:1;padding:11px;border-radius:9px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);font-family:var(--font-display);font-weight:600;font-size:13px;">Nice</button>
        <button id="celebrationNewGoalBtn" style="flex:1;padding:11px;border-radius:9px;border:none;background:var(--brass);color:#0A1F1A;font-family:var(--font-display);font-weight:600;font-size:13px;">Set new goal</button>
      </div>
    </div>
  `;
  document.body.appendChild(ov);
  document.getElementById('celebrationCloseBtn').onclick = ()=>{ ov.style.display='none'; };
  return ov;
}
function showCelebration(achievedGoals){
  const ov = ensureCelebrationOverlay();
  document.getElementById('celebrationBody').innerHTML = achievedGoals.map(g=>
    `${escapeHtml(g.label)} — ${fmtWeight(g.targetWeight)} × ${g.targetReps}`
  ).join('<br>');
  document.getElementById('celebrationNewGoalBtn').onclick = ()=>{
    ov.style.display='none';
    const g = achievedGoals[0];
    openGoalForm(g.key, g.label);
  };
  ov.style.display = 'flex';
}

function checkGoalAchievements(loggedExercises, sessionDate){
  const achievedNow = [];
  loggedExercises.forEach(ex=>{
    const key = canonicalKey(ex.name);
    const activeGoal = goals.find(g=>g.key===key && !g.achieved);
    if(!activeGoal) return;
    const hit = ex.sets.some(s=>{
      const w = parseFloat(s.weight), r = parseInt(s.reps, 10);
      return !isNaN(w) && !isNaN(r) && w >= activeGoal.targetWeight && r >= activeGoal.targetReps;
    });
    if(hit){
      activeGoal.achieved = true;
      activeGoal.achievedDate = sessionDate;
      achievedNow.push(activeGoal);
    }
  });
  if(achievedNow.length) saveGoals();
  return achievedNow;
}

// persistent save bar (Log view only)
function ensureSaveBar(){
  let bar = document.getElementById('saveBar');
  if(!bar){
    bar = document.createElement('div');
    bar.id = 'saveBar'; bar.className = 'savebar';
    bar.innerHTML = `<div style="display:flex;gap:10px;max-width:520px;margin:0 auto;">
      <button class="savebtn" id="savePartialBtn" style="flex:1;width:auto;margin:0;background:var(--surface-2);color:var(--text);border:1px solid var(--border);">Save progress</button>
      <button class="savebtn" id="saveBtn" style="flex:1.4;width:auto;margin:0;">Complete workout</button>
    </div>`;
    document.body.appendChild(bar);
    document.getElementById('saveBtn').onclick = ()=>handleSave();
    document.getElementById('savePartialBtn').onclick = ()=>handleSave('partial');
  }
  bar.style.display = view === 'log' ? 'block' : 'none';
}

const _origRenderAll = renderAll;
renderAll = function(){ _origRenderAll(); ensureSaveBar(); };

loadSettings();
loadPlan();
resetLogForDay(plannedDayName(logState.date)); // now that PLAN and settings are loaded
loadData();
loadGoals();
loadCycleData();
loadReadinessData();
loadMeasureData();
loadTemplates();
loadHabits();
loadExerciseGroups();
loadDraft();
renderAll();
setTimeout(checkPartialPrompt, 500);
setTimeout(rescheduleDailyRemindersIfStale, 1500);
registerPushServiceWorker();
