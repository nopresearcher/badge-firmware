// RTV badge telemetry Worker (Cloudflare + D1).
// Endpoints:
//   POST /v1/beacon   {aid,fw,hw,batt_mv,batt_pct,up,boot,heap}  -> 204
//   POST /v1/score    {rc,ctf,rank,peers}                        -> 204
//   POST /v1/register {rc,handle}                                -> 200 {ok}
//   GET  /v1/stats                                               -> JSON aggregates (CORS)
//   GET  /                                                       -> minimal dashboard
// Stores no IP / UA / network. anon_id (telemetry) and reg_code (prizes) live in
// separate tables and are never joined, so fleet data stays non-identifying.

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", ...CORS } });
const now = () => Math.floor(Date.now() / 1000);
const clampInt = (v, lo, hi) => { v = parseInt(v); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; };
const isHex = (s, n) => typeof s === "string" && s.length === n && /^[0-9a-f]+$/.test(s);
const isCode = (s) => typeof s === "string" && /^[0-9A-HJ-NP-TV-Z]{6}$/.test(s);

async function body(req) {
  const len = +req.headers.get("content-length") || 0;
  if (len > 1024) return null;                 // beacons are tiny; reject anything large
  try { return await req.json(); } catch { return null; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (p === "/v1/beacon" && req.method === "POST") {
      const b = await body(req);
      if (!b || !isHex(b.aid, 32)) return json({ error: "bad aid" }, 400);
      await env.DB.prepare(
        "INSERT INTO beacons (aid,fw,hw,batt_mv,batt_pct,up,boot,heap,ts) VALUES (?,?,?,?,?,?,?,?,?)"
      ).bind(
        b.aid, String(b.fw || "").slice(0, 24), String(b.hw || "").slice(0, 16),
        clampInt(b.batt_mv, 0, 6000), clampInt(b.batt_pct, 0, 100),
        clampInt(b.up, 0, 2e9), clampInt(b.boot, 0, 1e7), clampInt(b.heap, 0, 2e9), now()
      ).run();
      return new Response(null, { status: 204, headers: CORS });
    }

    if (p === "/v1/score" && req.method === "POST") {
      const b = await body(req);
      if (!b || !isCode(b.rc)) return json({ error: "bad rc" }, 400);
      await env.DB.prepare("INSERT INTO scores (rc,ctf,rank,peers,ts) VALUES (?,?,?,?,?)")
        .bind(b.rc, clampInt(b.ctf, 0, 1e6), String(b.rank || "").slice(0, 16), clampInt(b.peers, 0, 1e7), now()).run();
      return new Response(null, { status: 204, headers: CORS });
    }

    if (p === "/v1/register" && req.method === "POST") {
      const b = await body(req);
      if (!b || !isCode(b.rc)) return json({ error: "bad rc" }, 400);
      let handle = String(b.handle || "").trim().slice(0, 24).replace(/[^\x20-\x7e]/g, "");
      if (handle.length < 2) return json({ error: "handle too short" }, 400);
      await env.DB.prepare("INSERT INTO registrations (rc,handle,ts) VALUES (?,?,?) ON CONFLICT(rc) DO UPDATE SET handle=excluded.handle, ts=excluded.ts")
        .bind(b.rc, handle, now()).run();
      return json({ ok: true, handle });
    }

    if (p === "/v1/stats" && req.method === "GET") {
      const day = now() - 86400;
      const latest = "SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY aid ORDER BY ts DESC) rn FROM beacons) WHERE rn=1";
      const versions = (await env.DB.prepare(`SELECT fw, COUNT(*) n FROM (${latest}) GROUP BY fw ORDER BY n DESC`).all()).results;
      const battery = (await env.DB.prepare(
        `SELECT (batt_pct/20)*20 bucket, COUNT(*) n FROM (${latest}) WHERE batt_pct IS NOT NULL GROUP BY bucket ORDER BY bucket`).all()).results;
      const active = (await env.DB.prepare(
        `SELECT COUNT(DISTINCT aid) total, COUNT(DISTINCT CASE WHEN ts>? THEN aid END) active24h FROM beacons`).bind(day).first();
      const board = (await env.DB.prepare(
        `SELECT r.handle, s.ctf, s.rank, s.peers FROM
           (SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY rc ORDER BY ts DESC) rn FROM scores) WHERE rn=1) s
           JOIN registrations r ON r.rc=s.rc ORDER BY s.ctf DESC, s.peers DESC LIMIT 20`).all()).results;
      return json({ updated: now(), versions, battery, badges: active, leaderboard: board });
    }

    if (p === "/claim") {
      return new Response(CLAIM, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (p === "/" ) {
      return new Response(DASH, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return new Response("not found", { status: 404 });
  },
};

const DASH = `<!doctype html><meta charset=utf-8><title>RTV Badge Telemetry</title>
<meta name=viewport content="width=device-width,initial-scale=1">
<style>body{font:15px/1.5 system-ui;margin:2rem;max-width:720px;color:#111}h1{font-size:1.3rem}
table{border-collapse:collapse;width:100%;margin:.5rem 0 1.5rem}td,th{border-bottom:1px solid #ddd;padding:.35rem .5rem;text-align:left}
.bar{background:#c1121f;height:1rem;border-radius:2px}</style>
<h1>RTV Badge Fleet</h1><div id=sum></div>
<h2>Firmware versions</h2><div id=ver></div>
<h2>Battery (latest per badge)</h2><div id=bat></div>
<h2>Leaderboard</h2><div id=lb></div>
<script>
const bar=(n,max)=>'<div class=bar style="width:'+(max?Math.round(100*n/max):0)+'%"></div>';
fetch('/v1/stats').then(r=>r.json()).then(d=>{
 sum.innerHTML='<p><b>'+d.badges.total+'</b> badges seen, <b>'+d.badges.active24h+'</b> active in 24h.</p>';
 let m=Math.max(1,...d.versions.map(v=>v.n));
 ver.innerHTML='<table>'+d.versions.map(v=>'<tr><td>'+(v.fw||'?')+'</td><td>'+v.n+'</td><td style=width:50%>'+bar(v.n,m)+'</td></tr>').join('')+'</table>';
 let bm=Math.max(1,...d.battery.map(b=>b.n));
 bat.innerHTML='<table>'+d.battery.map(b=>'<tr><td>'+b.bucket+'-'+(b.bucket+20)+'%</td><td>'+b.n+'</td><td style=width:50%>'+bar(b.n,bm)+'</td></tr>').join('')+'</table>';
 lb.innerHTML=d.leaderboard.length?'<table><tr><th>#</th><th>Handle</th><th>CTF</th><th>Rank</th><th>Met</th></tr>'+
   d.leaderboard.map((r,i)=>'<tr><td>'+(i+1)+'</td><td>'+r.handle+'</td><td>'+r.ctf+'</td><td>'+(r.rank||'')+'</td><td>'+(r.peers||0)+'</td></tr>').join('')+'</table>':'<p>No registered badges yet.</p>';
});
</script>`;


const CLAIM = `<!doctype html><meta charset=utf-8><title>Claim your RTV badge</title>
<meta name=viewport content="width=device-width,initial-scale=1">
<style>body{font:16px/1.6 system-ui;margin:2rem auto;max-width:420px;color:#111;padding:0 1rem}
input{font:inherit;padding:.5rem;width:100%;box-sizing:border-box;margin:.25rem 0 1rem}
button{font:inherit;padding:.6rem 1rem;background:#c1121f;color:#fff;border:0;border-radius:4px;cursor:pointer}
small{color:#555}</style>
<h1>Claim your badge</h1>
<p>Enter the <b>prize code</b> shown in your badge's Firmware menu and pick a handle for the leaderboard. A handle is a pseudonym \u2014 no real name or email needed.</p>
<label>Prize code<input id=rc maxlength=6 autocapitalize=characters placeholder="e.g. 7K2QF9"></label>
<label>Handle<input id=h maxlength=24 placeholder="e.g. nopresearcher"></label>
<button onclick=go()>Claim</button>
<p id=msg></p>
<p><small>We store only this code and handle for the leaderboard. Battery/version telemetry is separate and anonymous.</small></p>
<script>
function go(){
 const rc=document.getElementById('rc').value.trim().toUpperCase();
 const handle=document.getElementById('h').value.trim();
 fetch('/v1/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rc,handle})})
  .then(r=>r.json()).then(d=>{msg.textContent=d.ok?('Claimed as '+d.handle+' \u2714'):('Error: '+(d.error||'try again'));})
  .catch(()=>{msg.textContent='Network error';});
}
</script>`;
