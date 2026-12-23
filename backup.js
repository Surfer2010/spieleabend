/* Spieleabend – gemeinsame Sicherungslogik für Startseite, Doppelkopf, DOG und Skyjo.
   Formate:
   - Datei eines Spiels:  JSON mit format 'doko' | 'dog-ergebnisliste' | 'skyjo'
   - Datei aller Spiele:  JSON {format:'spieleabend-backup', version:1, created, data:{<key>:<daten>}}
   - Text:                PREFIX1:<deflate+base64url>  (DOKO1, DOG1, SKYJO1, SPIELE1)
   Jede Seite kann jede dieser Formen lesen und nimmt sich ihren Teil. */
window.Backup = (() => {
  'use strict';
  const VERSION = '2.3.0', VERSION_DATE = '2026-12-23';
  const CHANGES = [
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
    dominion: { key: 'dominion.v1',       name: 'Dominion',   prefix: 'DOMINION', format: 'dominion',       list: 'games',   one: 'Partie', many: 'Partien' },
  };
  const IDS = Object.keys(GAMES);
  const inFrame = (() => { try { return window.self !== window.top } catch (e) { return true } })();

  /* ---------- Speicher ---------- */
  function read(id) { try { const d = JSON.parse(localStorage.getItem(GAMES[id].key) || 'null'); return valid(id, d) ? d : null } catch (e) { return null } }
  function write(id, d) { try { if (d) localStorage.setItem(GAMES[id].key, JSON.stringify(d)); else localStorage.removeItem(GAMES[id].key); return true } catch (e) { return false } }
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
    const m = text.replace(/\s+/g, '').match(/(SPIELE|DOKO|DOG|SKYJO|EVERDELL|DOMINION)([01]):([A-Za-z0-9_-]+)/);
    let obj, hint = null;
    if (m) { obj = await unpackCode(m); hint = { SPIELE: null, DOKO: 'doko', DOG: 'dog', SKYJO: 'skyjo', EVERDELL: 'everdell', DOMINION: 'dominion' }[m[1]] }
    else { try { obj = JSON.parse(text) } catch (e) { throw new Error('Keine Sicherung erkannt. Erwartet wird eine Sicherungsdatei oder ein Text, der mit DOKO1:, DOG1:, SKYJO1:, EVERDELL1:, DOMINION1: oder SPIELE1: beginnt.') } }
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
    for (const p of inc.players || []) {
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
    skyjo: m => g => ({ ...g, players: g.players.map(m), rounds: (g.rounds || []).map(r => ({ ...r, closer: r.closer ? m(r.closer) : null, scores: Object.fromEntries(Object.entries(r.scores || {}).map(([k, v]) => [m(k), v])) })) }),
  };
  // Ergebnis: {data, msg}. Lokale Beispieldaten werden einfach ersetzt.
  function merge(id, local, inc) {
    if (!local || local.example) return { data: clean(id, inc), msg: `${GAMES[id].name}: übernommen (${count(id, inc)})` };
    const out = JSON.parse(JSON.stringify(local));
    out.deleted = out.deleted || [];
    const { m, added } = mapPlayers(out, inc);
    const r = mergeList(out, inc, GAMES[id].list, CONV[id](m));
    return { data: out, msg: `${GAMES[id].name}: ${r.add} neu, ${r.upd} aktualisiert, ${added} neue Spieler` };
  }
  function replace(id, inc) { return { data: clean(id, inc), msg: `${GAMES[id].name}: ersetzt (${count(id, inc)})` } }

  /* ---------- Erzeugen ---------- */
  function gameFile(id, d) { return { format: GAMES[id].format, version: 1, app: 'Spieleabend ' + VERSION, created: new Date().toISOString(), ...clean(id, d) } }
  function allFile() {
    const data = {};
    for (const id of IDS) { const d = read(id); if (d && !d.example) data[GAMES[id].key] = clean(id, d) }
    return { format: 'spieleabend-backup', version: 1, app: 'Spieleabend ' + VERSION, created: new Date().toISOString(), data };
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
    get() { try { return JSON.parse(localStorage.getItem(CLOUD_KEY) || 'null') } catch (e) { return null } },
    set(c) { try { if (c) localStorage.setItem(CLOUD_KEY, JSON.stringify(c)); else localStorage.removeItem(CLOUD_KEY) } catch (e) {} },
    resolve(c) {
      const url = String(c?.url || '').trim(); if (!/^https:\/\//i.test(url)) throw new Error('Bitte eine Adresse eingeben, die mit https:// beginnt.');
      const m = url.match(/^(https:\/\/[^/]+)(?:\/[^?#]*)?\/s\/([A-Za-z0-9_-]+)/);
      if (m) return { base: `${m[1]}/dav/public-files/${m[2]}/`, user: 'public', pass: c.pass || '', kind: 'Freigabe-Link' };
      return { base: url.endsWith('/') ? url : url + '/', user: c.user || '', pass: c.pass || '', kind: 'WebDAV' };
    },
    fileName(c) { const n = String(c?.device || 'handy').trim().toLowerCase().replace(/[^a-z0-9äöüß_-]+/g, '-').replace(/^-+|-+$/g, '') || 'handy'; return `spieleabend-${n}.json` },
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

  return { VERSION, VERSION_DATE, CHANGES, cloud, knownNames, knownChips, GAMES, IDS, inFrame, read, write, valid, count, parse, merge, replace, pack, gameFile, allFile, saveFile, copyText, stamp };
})();
