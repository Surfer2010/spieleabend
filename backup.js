/* Spieleabend – gemeinsame Sicherungslogik für Startseite, Doppelkopf, DOG und Skyjo.
   Formate:
   - Datei eines Spiels:  JSON mit format 'doko' | 'dog-ergebnisliste' | 'skyjo'
   - Datei aller Spiele:  JSON {format:'spieleabend-backup', version:1, created, data:{<key>:<daten>}}
   - Text:                PREFIX1:<deflate+base64url>  (DOKO1, DOG1, SKYJO1, SPIELE1)
   Jede Seite kann jede dieser Formen lesen und nimmt sich ihren Teil. */
window.Backup = (() => {
  'use strict';
  const VERSION = '2.8.0', VERSION_DATE = '2026-12-26';
  const CHANGES = [
    ['2.8.0', 'Doppelkopf: Regelblatt direkt in der App, Zählweise separat einstellbar, neuer Überblick (Re/Kontra, Ansagen, Fuchs …). Alle Spiele: Spieler löschen mit Rückfrage.'],
    ['2.7.2', 'Doppelkopf: Regelblatt als PDF im Reiter Regeln.'],
    ['2.7.1', 'Doppelkopf: Verschmeiß-Regeln im Solo bestätigt.'],
    ['2.7.0', 'Doppelkopf: Verschmissen erfassen, Punkte nach Hausregel verteilt.'],
    ['2.6.0', 'Neues Spiel: Flip 7 mit ×2, Plus-Karten, Flip-7-Bonus, Ausscheiden und Spielende ab 200.'],
    ['2.5.1', 'Cloud-Einrichtung kompakter.'],
    ['2.5.0', 'Einheitliche Menüführung: alle Spiele mit Stand · Verlauf · + · Auswertung · Teilen. DOG komplett im neuen Stil, mit Spieler-Auswertung, Serien und Partnerbilanz.'],
    ['2.4.0', 'Profile mit eigener Farbe und eigener Sicherung. Gemeinsamer Familien-Block in der Cloud, den alle Handys automatisch abgleichen. Frühere Stände zurückholen. Update-Knopf.'],
    ['2.3.0', 'Cloud-Sicherung per QR-Code auf weiteren Handys einrichten.'],
    ['2.2.0', 'Skyjo: mehrere Spiele gleichzeitig offen und später fortsetzbar, vorzeitig beenden, Statistik zählt auch Runden offener Spiele.'],
    ['2.1.0', 'Doppelkopf: Auswertung aller Soli nach Art und aller Hochzeiten. OpenCloud-Sicherung einrichtbar. Versionsnummer sichtbar.'],
    ['2.0.0', 'Spieleabend mit Doppelkopf, DOG, Skyjo, Everdell und Dominion. Sicherung je Spiel und gesamt, Namen aus anderen Spielen übernehmen.'],
  ];
  const GAMES = {
    doko:  { key: 'doko.block.v1',        name: 'Doppelkopf', prefix: 'DOKO',  format: 'doko',              list: 'games',   one: 'Spiel',  many: 'Spiele'  },
    dog:   { key: 'dog-ergebnisliste-v1', name: 'DOG',        prefix: 'DOG',   format: 'dog-ergebnisliste', list: 'matches', one: 'Partie', many: 'Partien' },
    skyjo: { key: 'skyjo.v1',             name: 'Skyjo',      prefix: 'SKYJO', format: 'skyjo',             list: 'games',   one: 'Spiel',  many: 'Spiele'  },
    everdell: { key: 'everdell.v1',       name: 'Everdell',   prefix: 'EVERDELL', format: 'everdell',       list: 'games',   one: 'Partie', many: 'Partien' },
    flip7: { key: 'flip7.v1',             name: 'Flip 7',     prefix: 'FLIP7', format: 'flip7',             list: 'games',   one: 'Spiel',  many: 'Spiele'  },
    dominion: { key: 'dominion.v1',       name: 'Dominion',   prefix: 'DOMINION', format: 'dominion',       list: 'games',   one: 'Partie', many: 'Partien' },
  };
  const IDS = Object.keys(GAMES);
  const inFrame = (() => { try { return window.self !== window.top } catch (e) { return true } })();

  /* ---------- Profile ----------
     Jedes Profil hat eigene Spieldaten, eigene Sicherung und eigene Cloud-Einstellungen.
     Das Standardprofil ("default") nutzt die bisherigen Speicherschlüssel, andere ein Präfix p.<id>.
     Name, Farbe und Anzeigeart gelten nur auf diesem Handy. */
  const PROF_KEY = 'spieleabend.profiles';
  const PCOLORS = ['#1d2a5c', '#2f6b3a', '#b3362b', '#c8761e', '#7a2337', '#119aa8', '#8a4fc2', '#5b6374'];
  const STYLES = [['streifen', 'Streifen'], ['rahmen', 'Rahmen'], ['getoent', 'Getönt']];
  function profiles() {
    try { const p = JSON.parse(localStorage.getItem(PROF_KEY) || 'null'); if (p && Array.isArray(p.list) && p.list.length) { if (!p.list.some(x => x.id === p.active)) p.active = p.list[0].id; return p } } catch (e) {}
    return { active: 'default', list: [{ id: 'default', name: 'Familie', color: PCOLORS[0], style: 'streifen' }] };
  }
  function saveProfiles(p) { try { localStorage.setItem(PROF_KEY, JSON.stringify(p)); return true } catch (e) { return false } }
  function profile() { const p = profiles(); return p.list.find(x => x.id === p.active) || p.list[0] }
  function key(base, pid) { const id = pid || profile().id; return id === 'default' ? base : `p.${id}.${base}` }
  // alle Speicherschlüssel eines Profils (zum Löschen)
  function profileKeys(pid) { const pre = pid === 'default' ? null : `p.${pid}.`, out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (pre ? k.startsWith(pre) : false) out.push(k) } } catch (e) {} return out }
  const slug = t => String(t || '').trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, '-').replace(/^-+|-+$/g, '') || 'profil';

  /* ---------- Speicher ---------- */
  let quiet = false; // Schreibvorgänge des Abgleichs lösen keinen neuen Abgleich aus
  function read(id) { try { const d = JSON.parse(localStorage.getItem(key(GAMES[id].key)) || 'null'); return valid(id, d) ? d : null } catch (e) { return null } }
  function write(id, d) { const q = quiet; quiet = true; try { if (d) localStorage.setItem(key(GAMES[id].key), JSON.stringify(d)); else localStorage.removeItem(key(GAMES[id].key)); return true } catch (e) { return false } finally { quiet = q } }
  function lsGet(k) { try { return JSON.parse(localStorage.getItem(key(k)) || 'null') } catch (e) { return null } }
  function lsSet(k, v) { const q = quiet; quiet = true; try { if (v == null) localStorage.removeItem(key(k)); else localStorage.setItem(key(k), JSON.stringify(v)); return true } catch (e) { return false } finally { quiet = q } }

  /* ---------- Frühere Stände (lokal, je Profil, die letzten 6) ---------- */
  const SNAP = 'spieleabend.snaps';
  function snapshot(reason) {
    const data = {}; for (const id of IDS) { const d = read(id); if (d && !d.example) data[id] = d }
    if (!Object.keys(data).length) return;
    let list = lsGet(SNAP) || []; const j = JSON.stringify(data);
    if (list[0] && JSON.stringify(list[0].data) === j) return;
    list.unshift({ at: new Date().toISOString(), reason, data });
    for (let n = 6; n >= 1; n--) { list = list.slice(0, n); if (lsSet(SNAP, list)) return }
  }
  function snapshots() { return lsGet(SNAP) || [] }
  function restoreSnapshot(i) { const s = snapshots()[i]; if (!s) return false; snapshot('vor dem Zurückholen'); for (const id of IDS) write(id, s.data[id] || null); return true }
  function valid(id, d) { return !!d && Array.isArray(d.players) && Array.isArray(d[GAMES[id].list]) }
  function count(id, d) { const g = GAMES[id], n = d[g.list].length; return `${n} ${n === 1 ? g.one : g.many}, ${d.players.length} Spieler` }
  function clean(id, d) { const o = { ...d }; delete o.example; return o }

  /* ---------- Text-Codes ---------- */
  function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
  function unb64(s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u }
  async function pack(prefix, obj) {
    const json = JSON.stringify(obj);
    try { if ('CompressionStream' in window) { const st = new Blob([json]).stream().pipeThrough(new CompressionStream('deflate-raw')); return prefix + '1:' + b64(new Uint8Array(await new Response(st).arrayBuffer())) } } catch (e) {}
    return prefix + '0:' + b64(new TextEncoder().encode(json));
  }
  async function unpackCode(m) {
    let u = unb64(m[3]);
    if (m[2] === '1') {
      if (!('DecompressionStream' in window)) throw new Error('Dieser Browser kann den Code nicht entpacken. Bitte Chrome verwenden.');
      const st = new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw')); u = new Uint8Array(await new Response(st).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(u));
  }

  /* ---------- Lesen: liefert {created, data:{id:daten}} ---------- */
  async function parse(text) {
    text = String(text || '').trim();
    if (!text) throw new Error('Nichts eingefügt.');
    const m = text.replace(/\s+/g, '').match(/(SPIELE|DOKO|DOG|SKYJO|EVERDELL|DOMINION|FLIP7)([01]):([A-Za-z0-9_-]+)/);
    let obj, hint = null;
    if (m) { obj = await unpackCode(m); hint = { SPIELE: null, DOKO: 'doko', DOG: 'dog', SKYJO: 'skyjo', EVERDELL: 'everdell', DOMINION: 'dominion', FLIP7: 'flip7' }[m[1]] }
    else { try { obj = JSON.parse(text) } catch (e) { throw new Error('Keine Sicherung erkannt. Erwartet wird eine Sicherungsdatei oder ein Text, der mit DOKO1:, DOG1:, SKYJO1:, EVERDELL1:, DOMINION1:, FLIP71: oder SPIELE1: beginnt.') } }
    const out = { created: obj.created || obj.exportedAt || null, data: {} };
    if (obj && obj.format === 'spieleabend-backup' && obj.data) {
      for (const id of IDS) { const d = obj.data[GAMES[id].key]; if (d) { if (!valid(id, d)) throw new Error(`Die ${GAMES[id].name}-Daten in der Sicherung sind beschädigt.`); out.data[id] = d } }
    } else {
      const id = hint || IDS.find(i => obj && obj.format === GAMES[i].format) || (obj && Array.isArray(obj.matches) ? 'dog' : null);
      if (!id || !valid(id, obj)) throw new Error('Keine Sicherung erkannt.');
      out.data[id] = obj;
    }
    if (!Object.keys(out.data).length) throw new Error('Die Sicherung enthält keine Spiele.');
    return out;
  }

  /* ---------- Zusammenführen ---------- */
  // Spieler: gleiche ID oder gleicher Name gelten als dieselbe Person
  function mapPlayers(local, inc) {
    const map = {}; let added = 0;
    const gone = new Set([...(local.deleted || []), ...(inc.deleted || [])]);
    local.players = local.players.filter(q => !gone.has(q.id));
    for (const p of inc.players || []) {
      if (gone.has(p.id)) continue;
      if (local.players.some(q => q.id === p.id)) { map[p.id] = p.id; continue }
      const same = local.players.find(q => q.name.trim().toLowerCase() === String(p.name).trim().toLowerCase());
      if (same) map[p.id] = same.id; else { local.players.push({ id: p.id, name: p.name }); map[p.id] = p.id; added++ }
    }
    return { m: i => map[i] || i, added };
  }
  function mergeList(local, inc, listKey, conv) {
    const del = new Set([...(local.deleted || []), ...(inc.deleted || [])]); local.deleted = [...del];
    let add = 0, upd = 0;
    for (const x0 of inc[listKey] || []) {
      if (del.has(x0.id)) continue;
      const x = conv(x0), i = local[listKey].findIndex(y => y.id === x.id);
      if (i < 0) { local[listKey].push(x); add++ }
      else if ((x.upd || 0) > (local[listKey][i].upd || 0)) { local[listKey][i] = x; upd++ }
    }
    local[listKey] = local[listKey].filter(x => !del.has(x.id));
    return { add, upd };
  }
  const CONV = {
    doko: m => g => ({ ...g, players: g.players.map(m), re: g.re.map(m), hz: g.hz ? m(g.hz) : g.hz }),
    dog: m => x => ({ ...x, a: x.a.map(m), b: x.b.map(m) }),
    everdell: m => g => ({ ...g, players: g.players.map(m), scores: Object.fromEntries(Object.entries(g.scores || {}).map(([k, v]) => [m(k), v])), tie: Object.fromEntries(Object.entries(g.tie || {}).map(([k, v]) => [m(k), v])) }),
    dominion: m => g => ({ ...g, players: g.players.map(m), scores: Object.fromEntries(Object.entries(g.scores || {}).map(([k, v]) => [m(k), v])), tie: Object.fromEntries(Object.entries(g.tie || {}).map(([k, v]) => [m(k), v])) }),
    flip7: m => g => ({ ...g, players: g.players.map(m), rounds: (g.rounds || []).map(r => ({ ...r, scores: Object.fromEntries(Object.entries(r.scores || {}).map(([k, v]) => [m(k), v])) })) }),
    skyjo: m => g => ({ ...g, players: g.players.map(m), rounds: (g.rounds || []).map(r => ({ ...r, closer: r.closer ? m(r.closer) : null, scores: Object.fromEntries(Object.entries(r.scores || {}).map(([k, v]) => [m(k), v])) })) }),
  };
  // Ergebnis: {data, msg}. Lokale Beispieldaten werden einfach ersetzt.
  function merge(id, local, inc) {
    if (!local || local.example) return { data: clean(id, inc), msg: `${GAMES[id].name}: übernommen (${count(id, inc)})` };
    const out = JSON.parse(JSON.stringify(local));
    out.deleted = out.deleted || [];
    const { m, added } = mapPlayers(out, inc);
    const r = mergeList(out, inc, GAMES[id].list, CONV[id](m));
    if (inc.rules && (inc.rulesUpd || 0) > (out.rulesUpd || 0)) { out.rules = inc.rules; out.rulesUpd = inc.rulesUpd }
    return { data: out, msg: `${GAMES[id].name}: ${r.add} neu, ${r.upd} aktualisiert, ${added} neue Spieler` };
  }
  /* ---------- Spieler löschen ---------- */
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const inItem = (id, x, pid) => (id === 'dog' ? [...(x.a || []), ...(x.b || [])] : (x.players || [])).includes(pid);
  function playerItems(id, d, pid) { return (d[GAMES[id].list] || []).filter(x => inItem(id, x, pid)) }
  // Entfernt den Spieler samt seiner Spiele; alles landet in der Löschliste, damit Abgleich und Zusammenführen es nicht zurückholen.
  function removePlayer(id, d, pid) {
    snapshot('vor dem Löschen eines Spielers');
    const L = GAMES[id].list, gone = playerItems(id, d, pid).map(x => x.id);
    d[L] = d[L].filter(x => !gone.includes(x.id));
    d.players = d.players.filter(p => p.id !== pid);
    d.deleted = [...new Set([...(d.deleted || []), ...gone, pid])];
    return gone.length;
  }
  // Knopf bzw. Rückfrage; die Seite reagiert auf data-act askDelP / delP / noDelP
  function delPlayerUI(id, d, pid, asking) {
    if (!pid) return '';
    const p = d.players.find(x => x.id === pid); if (!p) return '';
    const n = playerItems(id, d, pid).length, nm = esc(p.name), w = [GAMES[id].one, GAMES[id].many.replace(/e$/, 'en')];
    if (!asking) return `<div class="row"><button class="btn small danger" data-act="askDelP">Spieler löschen</button></div>`;
    return `<div class="delp stack" style="border:1px solid var(--danger,#b3261e);border-radius:12px;padding:10px;gap:8px">
      <span class="warn"><b>${nm}</b> löschen?${n ? ` ${nm} kommt in <b>${n} ${n === 1 ? w[0] : w[1]}</b> vor. ${n === 1 ? 'Es wird' : 'Sie werden'} mit gelöscht, das ändert auch Stand und Statistik der anderen.` : ' Kein Eintrag ist betroffen.'}</span>
      <span class="help" style="margin:0">Rückgängig machen geht über die Startseite unter „Frühere Stände“.</span>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn small danger" data-act="delP">${n ? `Ja, mit ${n} ${n === 1 ? w[0] : w[1]} löschen` : 'Ja, löschen'}</button><button class="btn small" data-act="noDelP">Abbrechen</button></div></div>`;
  }
  function replace(id, inc) { return { data: clean(id, inc), msg: `${GAMES[id].name}: ersetzt (${count(id, inc)})` } }

  /* ---------- Erzeugen ---------- */
  function gameFile(id, d) { return { format: GAMES[id].format, version: 1, app: 'Spieleabend ' + VERSION, created: new Date().toISOString(), ...clean(id, d) } }
  function allFile() {
    const data = {};
    for (const id of IDS) { const d = read(id); if (d && !d.example) data[GAMES[id].key] = clean(id, d) }
    return { format: 'spieleabend-backup', version: 1, app: 'Spieleabend ' + VERSION, profile: profile().name, created: new Date().toISOString(), data };
  }
  const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}` };

  // Datei: auf dem Handy über das Teilen-Menü (Drive, Dateien, WhatsApp, OpenCloud …), sonst Download
  async function saveFile(name, obj) {
    const file = new File([JSON.stringify(obj, null, 1)], name, { type: 'application/json' });
    if (inFrame) return { ok: false, msg: 'In der Vorschau geht nur „Als Text kopieren“.' };
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return { ok: true, msg: 'Sicherung geteilt' } }
    } catch (e) { if (e.name === 'AbortError') return { ok: false, msg: '' } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return { ok: true, msg: 'Gespeichert: ' + name };
  }
  async function copyText(text, fallbackEl) {
    try { await navigator.clipboard.writeText(text); return 'Kopiert. Z. B. per WhatsApp an dich selbst schicken.' }
    catch (e) { if (fallbackEl) { fallbackEl.value = text; fallbackEl.focus(); fallbackEl.select() } return 'Text markiert, bitte selbst kopieren.' }
  }

  // Namen aus den anderen Spielen, die es in diesem Spiel noch nicht gibt (Beispieldaten zählen nicht)
  function knownNames(id, players) {
    const have = new Set((players || []).map(p => String(p.name).trim().toLowerCase())), out = new Map();
    for (const o of IDS) { if (o === id) continue; const d = read(o); if (!d || d.example) continue;
      for (const p of d.players) { const k = String(p.name).trim().toLowerCase(); if (k && !have.has(k) && !out.has(k)) out.set(k, String(p.name).trim()) } }
    return [...out.values()].sort((a, b) => a.localeCompare(b, 'de'));
  }
  function knownChips(id, players, cls) {
    const names = knownNames(id, players); if (!names.length) return '';
    const e = x => x.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<div class="known"><span class="known-l">Aus anderen Spielen übernehmen:</span> ${names.map(n => `<button type="button" class="${cls || 'chip'}" data-act="addKnown" data-name="${e(n)}">+ ${e(n)}</button>`).join(' ')}</div>`;
  }
  /* ---------- OpenCloud / WebDAV ----------
     Zwei Wege:
     1. Öffentlicher Freigabe-Link eines Ordners mit Bearbeiten-Recht: https://cloud.example.de/s/<token>
        -> WebDAV unter <server>/dav/public-files/<token>/, Benutzer "public", Passwort = Link-Passwort (falls gesetzt)
     2. Beliebige WebDAV-Ordner-Adresse mit Benutzer und App-Passwort
     Der Server muss Anfragen von dieser App-Adresse erlauben (CORS). */
  const CLOUD_KEY = 'spieleabend.cloud';
  const cloud = {
    get() { return lsGet(CLOUD_KEY) },
    set(c) { lsSet(CLOUD_KEY, c || null) },
    resolve(c) {
      const url = String(c?.url || '').trim(); if (!/^https:\/\//i.test(url)) throw new Error('Bitte eine Adresse eingeben, die mit https:// beginnt.');
      const m = url.match(/^(https:\/\/[^/]+)(?:\/[^?#]*)?\/s\/([A-Za-z0-9_-]+)/);
      if (m) return { base: `${m[1]}/dav/public-files/${m[2]}/`, user: 'public', pass: c.pass || '', kind: 'Freigabe-Link' };
      return { base: url.endsWith('/') ? url : url + '/', user: c.user || '', pass: c.pass || '', kind: 'WebDAV' };
    },
    fileName(c) { const n = String(c?.device || 'handy').trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, '-').replace(/^-+|-+$/g, '') || 'handy'; return `spieleabend-${n}.json` },
    syncName(c) { return `spieleabend-block-${slug(c?.block || profile().name)}.json` },
    async raw(c, method, name, body, extra) {
      const r = this.resolve(c), headers = { ...(extra || {}) };
      if (r.user || r.pass) headers.Authorization = 'Basic ' + btoa(unescape(encodeURIComponent(r.user + ':' + r.pass)));
      if (inFrame) throw new Error('Im Vorschaufenster des Chats ist keine Verbindung möglich. Bitte in der installierten App nutzen.');
      try { return await fetch(r.base + (name ? encodeURIComponent(name) : ''), { method, headers, body, cache: 'no-store' }) }
      catch (e) { const er = new Error('Keine Verbindung zum Server. Internet prüfen. Wenn es sonst geht, muss der Server Anfragen von ' + location.origin + ' erlauben (CORS).'); er.network = true; throw er }
    },
    async etag(c, name) {
      const res = await this.raw(c, 'PROPFIND', name, '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>', { Depth: '0', 'Content-Type': 'application/xml' });
      if (res.status === 404) return null; if (!res.ok && res.status !== 207) return undefined;
      const x = new DOMParser().parseFromString(await res.text(), 'application/xml');
      return x.getElementsByTagNameNS('DAV:', 'getetag')[0]?.textContent || undefined;
    },
    // Gemeinsamer Block: holen, mit dem eigenen Stand zusammenführen, Ergebnis hochladen.
    // Schutz vor gleichzeitigem Schreiben über ETag (If-Match); bei Konflikt neu holen und wiederholen.
    async sync(c) {
      const name = this.syncName(c); let pulled = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        const g = await this.raw(c, 'GET', name);
        let remote = null, tag = null;
        if (g.status === 401 || g.status === 403) throw new Error(g.status === 401 ? 'Anmeldung abgelehnt: Passwort prüfen.' : 'Keine Berechtigung: der Link braucht das Recht „Bearbeiten“.');
        if (g.ok) { tag = g.headers.get('ETag'); const txt = await g.text(); if (txt.trim()) remote = await parse(txt); if (!tag) tag = await this.etag(c, name).catch(() => undefined) }
        else if (g.status !== 404) throw new Error('Der Server antwortet mit Fehler ' + g.status + '.');
        if (remote) {
          let changed = false;
          for (const id of IDS) { const inc = remote.data[id]; if (!inc) continue; const loc = read(id); const r = merge(id, loc, inc);
            if (JSON.stringify(r.data) !== JSON.stringify(loc)) { if (!changed) snapshot('vor dem Abgleich'); changed = true; write(id, r.data) } }
          if (changed) pulled = true;
        }
        const f = allFile();
        if (!Object.keys(f.data).length && !remote) return { pulled, pushed: false, msg: 'Noch nichts abzugleichen.' };
        const same = remote && IDS.every(id => JSON.stringify(f.data[GAMES[id].key] || null) === JSON.stringify(remote.data[id] ? clean(id, remote.data[id]) : null));
        if (same) return { pulled, pushed: false, msg: pulled ? 'Neuer Stand geladen.' : 'Alles aktuell.' };
        const cond = this.noCond ? {} : tag ? { 'If-Match': tag } : (g.status === 404 ? { 'If-None-Match': '*' } : {});
        let res;
        try { res = await this.raw(c, 'PUT', name, JSON.stringify(f), { ...cond, 'Content-Type': 'application/json' }) }
        catch (e) { if (e.network && Object.keys(cond).length && !this.noCond) { this.noCond = true; attempt--; continue } throw e }
        if (res.status === 412) continue; // jemand anderes war schneller: neu holen und zusammenführen
        if (!res.ok) throw new Error(res.status === 403 ? 'Keine Berechtigung: der Link braucht das Recht „Bearbeiten“.' : 'Hochladen fehlgeschlagen (Fehler ' + res.status + ').');
        return { pulled, pushed: true, msg: pulled ? 'Neuer Stand geladen und abgeglichen.' : 'Eigene Änderungen hochgeladen.' };
      }
      throw new Error('Gerade speichern mehrere Handys gleichzeitig. Bitte gleich noch einmal abgleichen.');
    },
    // Eigenen Stand als gemeinsamen Block erzwingen (nach dem Zurückholen eines früheren Stands)
    async push(c) { const res = await this.raw(c, 'PUT', this.syncName(c), JSON.stringify(allFile()), { 'Content-Type': 'application/json' }); if (!res.ok) throw new Error('Hochladen fehlgeschlagen (Fehler ' + res.status + ').'); return true },
    async req(c, method, name, body, extra) {
      const r = this.resolve(c), headers = { ...(extra || {}) };
      if (r.user || r.pass) headers.Authorization = 'Basic ' + btoa(unescape(encodeURIComponent(r.user + ':' + r.pass)));
      if (inFrame) throw new Error('Im Vorschaufenster des Chats ist keine Verbindung möglich. Bitte in der installierten App einrichten.');
      let res;
      try { res = await fetch(r.base + (name ? encodeURIComponent(name) : ''), { method, headers, body, cache: 'no-store' }) }
      catch (e) { throw new Error('Keine Verbindung zum Server. Adresse prüfen. Wenn sie stimmt, muss der Server Anfragen von ' + location.origin + ' erlauben (CORS).') }
      if (res.status === 401) throw new Error('Anmeldung abgelehnt: Passwort oder Benutzer prüfen.');
      if (res.status === 403) throw new Error('Keine Berechtigung. Der Freigabe-Link braucht das Recht „Bearbeiten“ bzw. Hochladen.');
      if (res.status === 404) throw new Error(name ? 'Datei nicht gefunden.' : 'Ordner nicht gefunden: Link oder Adresse prüfen.');
      if (!res.ok && res.status !== 207) throw new Error('Der Server antwortet mit Fehler ' + res.status + '.');
      return res;
    },
    async list(c) {
      const body = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getlastmodified/><d:getcontentlength/><d:resourcetype/></d:prop></d:propfind>';
      const res = await this.req(c, 'PROPFIND', '', body, { Depth: '1', 'Content-Type': 'application/xml' });
      const xml = new DOMParser().parseFromString(await res.text(), 'application/xml'), out = [];
      for (const r of xml.getElementsByTagNameNS('DAV:', 'response')) {
        const href = r.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent || '';
        const name = decodeURIComponent(href.replace(/\/+$/, '').split('/').pop() || '');
        if (!/\.json$/i.test(name) || r.getElementsByTagNameNS('DAV:', 'collection').length) continue;
        const lm = r.getElementsByTagNameNS('DAV:', 'getlastmodified')[0]?.textContent;
        out.push({ name, modified: lm ? new Date(lm).toISOString() : null, size: +(r.getElementsByTagNameNS('DAV:', 'getcontentlength')[0]?.textContent || 0) });
      }
      return out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
    },
    async test(c) { await this.req(c, 'PROPFIND', '', null, { Depth: '0' }); return 'Verbindung klappt (' + this.resolve(c).kind + ').' },
    async upload(c, obj) { const name = this.fileName(c); await this.req(c, 'PUT', name, JSON.stringify(obj, null, 1), { 'Content-Type': 'application/json' }); return name },
    async download(c, name) { const res = await this.req(c, 'GET', name); return await res.text() },
  };

  /* ---------- Automatischer Abgleich ---------- */
  const SYNC_LAST = 'spieleabend.syncLast';
  let syncing = null, syncTimer = null;
  function syncState() { return lsGet(SYNC_LAST) }
  async function runSync(reason) {
    const c = cloud.get(); if (!c || !c.sync || inFrame) return null;
    if (syncing) return syncing;
    syncing = (async () => {
      try { const r = await cloud.sync(c); lsSet(SYNC_LAST, { at: new Date().toISOString(), ok: true, msg: r.msg }); if (r.pulled) onPulled(); fire(r); return r }
      catch (e) { lsSet(SYNC_LAST, { at: new Date().toISOString(), ok: false, msg: e.message }); fire({ error: e.message }); return { error: e.message } }
      finally { syncing = null }
    })();
    return syncing;
  }
  function fire(r) { try { window.dispatchEvent(new CustomEvent('spieleabend:sync', { detail: r })) } catch (e) {} }
  // Auf Spielseiten: Hinweis, dass ein neuer Stand geladen wurde
  function onPulled() {
    if (document.body && document.body.dataset.syncPage === 'home') return;
    if (document.getElementById('sa-pulled')) return;
    const b = document.createElement('div'); b.id = 'sa-pulled';
    b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:60;background:#1b2130;color:#fff;border-radius:14px;padding:10px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between;font:600 14px system-ui,sans-serif;box-shadow:0 4px 16px #0005';
    b.innerHTML = '<span>Neuer Stand aus dem Familien-Block geladen.</span><button style="border:0;border-radius:999px;padding:8px 14px;font:700 14px system-ui;background:#fff;color:#1b2130">Anzeigen</button>';
    b.querySelector('button').onclick = () => location.reload();
    document.body.append(b);
  }
  // Jede Änderung an Spieldaten löst nach kurzer Pause einen Abgleich aus
  try {
    const orig = Storage.prototype.setItem, gameKeys = () => IDS.map(id => key(GAMES[id].key));
    Storage.prototype.setItem = function (k, v) {
      orig.call(this, k, v);
      if (!quiet && this === window.localStorage && gameKeys().includes(k)) { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync('änderung'), 2500) }
    };
  } catch (e) {}
  let lastVisible = Date.now();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastVisible > 60000) runSync('vordergrund'); if (document.visibilityState === 'hidden') lastVisible = Date.now() });

  /* ---------- Profil-Anzeige auf jeder Seite ---------- */
  function hexA(hex, a) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})` }
  function showProfile() {
    const P = profiles(), pr = profile(); if (P.list.length < 2) return;
    const col = pr.color || PCOLORS[0];
    const st = document.createElement('style');
    st.textContent = `.sa-stripe{position:fixed;left:0;right:0;top:0;height:calc(env(safe-area-inset-top,0px) + 6px);background:${col};z-index:70;pointer-events:none}
      .sa-frame{position:fixed;inset:0;box-shadow:inset 0 0 0 5px ${col};z-index:69;pointer-events:none}
      .sa-tint{position:fixed;inset:0;background:${hexA(col, .09)};z-index:68;pointer-events:none}
      .sa-chip{display:inline-flex;align-items:center;gap:6px;background:${col};color:#fff;border:1.5px solid #fff8;border-radius:999px;padding:2px 10px;font:700 12px system-ui,sans-serif;white-space:nowrap;vertical-align:middle;margin-left:8px;max-width:40vw;overflow:hidden;text-overflow:ellipsis}`;
    document.head.append(st);
    const add = c => { const d = document.createElement('div'); d.className = c; document.body.append(d) };
    add('sa-stripe'); if (pr.style === 'rahmen') add('sa-frame'); if (pr.style === 'getoent') add('sa-tint');
    const h1 = document.querySelector('header h1');
    if (h1) { const c = document.createElement('span'); c.className = 'sa-chip'; c.textContent = pr.name; h1.insertAdjacentElement('afterend', c) }
    let m = document.querySelector('meta[name=theme-color]'); if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.append(m) } m.content = col;
  }

  /* ---------- App-Update ---------- */
  const cmpV = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0) } return 0 };
  async function checkUpdate() {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('Versionsdatei nicht gefunden (Fehler ' + r.status + ').');
    const v = await r.json(); return { online: v.version, date: v.date, newer: cmpV(v.version, VERSION) > 0 };
  }
  async function doUpdate() {
    try { const regs = await navigator.serviceWorker?.getRegistrations?.() || []; await Promise.all(regs.map(r => r.unregister())) } catch (e) {}
    try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))) } catch (e) {}
    location.reload();
  }

  const start = () => { showProfile(); setTimeout(() => runSync('start'), 400) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  return { playerItems, removePlayer, delPlayerUI, profiles, saveProfiles, profile, key, profileKeys, PCOLORS, STYLES, slug, snapshot, snapshots, restoreSnapshot, runSync, syncState, checkUpdate, doUpdate, lsGet, lsSet, VERSION, VERSION_DATE, CHANGES, cloud, knownNames, knownChips, GAMES, IDS, inFrame, read, write, valid, count, parse, merge, replace, pack, gameFile, allFile, saveFile, copyText, stamp };
})();
