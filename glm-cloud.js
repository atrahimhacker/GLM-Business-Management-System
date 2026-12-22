/* ============================================================
   GLM CLOUD: login ya Supabase + usawazishaji wa data
   Inaishi kwenye ukurasa mkuu; GLM Management na Mfumo wa Duka
   vinaitumia kupitia  parent.GLMCloud  na  parent.GLMSync.
   Ikiwa glm-config.js ni tupu, kila kitu kinabaki kwenye simu (local).
   ============================================================ */
(function () {
  var cfg = window.GLM_CLOUD || {};
  var configured = !!(cfg.url && cfg.anonKey);
  var hasLib = !!(window.supabase && window.supabase.createClient);
  var C = { configured: configured, enabled: configured && hasLib, client: null, profile: null, user: null, status: "local", lastSync: 0 };
  window.GLMCloud = C;

  function pill() { return document.getElementById("cloudPill"); }
  function setStatus(s) {
    C.status = s;
    var el = pill();
    if (!el) return;
    el.style.display = configured ? "" : "none";
    var map = { local: "Simu tu", off: "Hujaingia cloud", sync: "Inasawazisha...", ok: "Imesawazishwa", err: "Hakuna mtandao" };
    el.textContent = (s === "ok" ? "\u2601 " : s === "err" ? "\u26A0 " : s === "sync" ? "\u21BB " : "") + (map[s] || s);
    el.dataset.s = s;
    if (C.lastSync) el.title = "Mara ya mwisho: " + new Date(C.lastSync).toLocaleTimeString();
  }
  C.setStatus = setStatus;
  document.addEventListener("DOMContentLoaded", function () {
    setStatus(configured ? (C.enabled ? "off" : "err") : "local");
    var el = pill();
    if (el) el.onclick = function () { if (window.GLMSync) window.GLMSync.now(); };
  });

  /* ---------- hash fupi (kwa akiba ya login bila mtandao) ---------- */
  function h53(s) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function uuid() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function emailOf(u) {
    u = String(u || "").trim();
    return u.indexOf("@") > -1 ? u.toLowerCase() : u.toLowerCase() + "@glm.local";
  }
  function isNet(err) {
    var m = String((err && (err.message || err)) || "");
    return /fetch|network|failed|timeout|offline/i.test(m);
  }
  function friendly(err) {
    var m = String((err && err.message) || err || "Hitilafu");
    if (/invalid login/i.test(m)) return "Username/email au password si sahihi.";
    if (/already registered|already been registered/i.test(m)) return "Username au email hiyo imeshatumika.";
    if (/email.*confirm|not confirmed/i.test(m)) return 'Zima "Confirm email" kwenye Supabase (Authentication > Providers > Email).';
    if (/password.*(short|least|characters)/i.test(m)) return "Password iwe na angalau herufi 6 (sheria ya Supabase).";
    return m;
  }
  C.friendly = friendly;

  if (!C.enabled) {
    window.GLMSync = { register: function () {}, changed: function () {}, now: function () { return Promise.resolve(); } };
    /* Bila library (mfano hakuna mtandao mara ya kwanza): kuingia kunategemea akiba ya login ya awali. */
    C.offlineLogin = offlineLogin;
    return;
  }

  C.client = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: "glm_cloud_auth" },
  });
  var db = C.client;

  /* ---------- akiba ya login bila mtandao ---------- */
  function offKey() { return "glm_offline_users"; }
  function offGet() { try { return JSON.parse(localStorage.getItem(offKey()) || "{}"); } catch (e) { return {}; } }
  function offSave(u, p, who) {
    var m = offGet();
    m[emailOf(u)] = { h: h53("glm|" + p), role: who.role, name: who.name, id: who.id };
    try { localStorage.setItem(offKey(), JSON.stringify(m)); } catch (e) {}
  }
  function offlineLogin(u, p) {
    var e = offGet()[emailOf(u)];
    if (e && e.h === h53("glm|" + p)) return { role: e.role, name: e.name, id: e.id, offline: true };
    return null;
  }
  C.offlineLogin = offlineLogin;

  /* ---------- akaunti ---------- */
  async function loadProfile(uid) {
    var r = await db.from("glm_profiles").select("*").eq("user_id", uid).maybeSingle();
    if (r.error) throw r.error;
    return r.data;
  }
  async function onSignedIn(user) {
    C.user = user;
    C.profile = await loadProfile(user.id);
    if (!C.profile || C.profile.active === false) {
      await db.auth.signOut();
      C.user = null;
      C.profile = null;
      throw new Error("Akaunti hii haina ruhusa. Wasiliana na Admin.");
    }
    startSync();
    return { role: C.profile.role, name: C.profile.name, id: user.id };
  }
  C.hasAdmin = async function () {
    var r = await db.rpc("glm_has_admin");
    if (r.error) throw r.error;
    return !!r.data;
  };
  C.signIn = async function (u, p) {
    var r;
    try { r = await db.auth.signInWithPassword({ email: emailOf(u), password: p }); }
    catch (e) { var ne = new Error("Hakuna mtandao"); ne.network = true; throw ne; }
    if (r.error) {
      var e2 = new Error(friendly(r.error));
      e2.network = isNet(r.error);
      throw e2;
    }
    var who = await onSignedIn(r.data.user);
    offSave(u, p, who);
    return who;
  };
  C.signUpAdmin = async function (o) {
    var r = await db.auth.signUp({ email: String(o.email).trim().toLowerCase(), password: o.password });
    if (r.error) throw new Error(friendly(r.error));
    if (!r.data.session) throw new Error('Zima "Confirm email" kwenye Supabase (Authentication > Providers > Email), kisha jaribu tena.');
    var b = await db.rpc("glm_bootstrap", { p_name: o.name });
    if (b.error) { await db.auth.signOut(); throw new Error(friendly(b.error)); }
    var who = await onSignedIn(r.data.user);
    offSave(o.email, o.password, who);
    return who;
  };
  C.createStaff = async function (o) {
    var email = o.email ? String(o.email).trim().toLowerCase() : emailOf(o.username);
    var tmp = window.supabase.createClient(cfg.url, cfg.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "glm_tmp_" + Date.now() },
    });
    var r = await tmp.auth.signUp({ email: email, password: o.password });
    if (r.error) throw new Error(friendly(r.error));
    var uid = r.data && r.data.user && r.data.user.id;
    if (!uid) throw new Error("Akaunti haikuundwa.");
    if (r.data.user.identities && r.data.user.identities.length === 0) throw new Error("Username au email hiyo imeshatumika.");
    var ins = await db.from("glm_profiles").insert({
      user_id: uid, name: o.name, username: o.username || null, email: email, role: o.role === "Msimamizi" ? "manager" : "seller",
    });
    if (ins.error) throw new Error(friendly(ins.error));
    return uid;
  };
  C.setStaffPassword = async function (uid, pw) {
    var r = await db.rpc("glm_admin_set_password", { p_user: uid, p_password: pw });
    if (r.error) throw new Error(friendly(r.error));
  };
  C.deactivateStaff = async function (uid) {
    var r = await db.from("glm_profiles").update({ active: false }).eq("user_id", uid);
    if (r.error) throw new Error(friendly(r.error));
  };
  C.changeMyPassword = async function (pw) {
    var r = await db.auth.updateUser({ password: pw });
    if (r.error) throw new Error(friendly(r.error));
  };
  C.resetPassword = async function (email) {
    var r = await db.auth.resetPasswordForEmail(String(email || "").trim(), { redirectTo: location.origin + location.pathname });
    if (r.error) throw new Error(friendly(r.error));
  };
  C.signOutAll = async function () {
    try { await db.auth.signOut({ scope: "global" }); } catch (e) {}
    C.user = null; C.profile = null; stopSync(); setStatus("off");
  };
  try {
    db.auth.onAuthStateChange(function (ev) {
      if (ev !== "PASSWORD_RECOVERY") return;
      setTimeout(async function () {
        var pw = prompt("Weka password mpya (angalau herufi 6):");
        if (!pw) return;
        if (pw.length < 6) { alert("Password iwe na angalau herufi 6."); return; }
        var r = await db.auth.updateUser({ password: pw });
        if (r.error) alert(friendly(r.error)); else { alert("Password imebadilishwa. Ingia sasa."); try { await db.auth.signOut(); } catch (e) {} location.hash = ""; location.reload(); }
      }, 300);
    });
  } catch (e) {}
  C.signOut = async function () {
    try { await db.auth.signOut(); } catch (e) {}
    C.user = null;
    C.profile = null;
    stopSync();
    setStatus("off");
  };
  /* Rudisha kikao kilichopo (ukurasa ukifunguliwa upya) */
  C.ready = (async function () {
    try {
      var s = await db.auth.getSession();
      if (s.data && s.data.session) await onSignedIn(s.data.session.user);
      else setStatus("off");
    } catch (e) { setStatus(isNet(e) ? "err" : "off"); }
  })();

  /* ============================================================
     USAWAZISHAJI
     Kila rekodi ina _id (kitambulisho) na _u (mara ya mwisho kubadilishwa).
     Mabadiliko yanatumwa kwa rekodi moja moja; kufuta kunatuma "kaburi" (deleted).
     Rekodi mpya kutoka kwa wengine zinaunganishwa kwa _id; ya hivi karibuni inashinda.
     ============================================================ */
  var regs = {}, busy = {}, again = {}, timers = {}, poll = null, chan = null;

  function snapGet(ns) { try { return JSON.parse(localStorage.getItem("glm_snap_" + ns) || "{}"); } catch (e) { return {}; } }
  function snapSave(ns) { try { localStorage.setItem("glm_snap_" + ns, JSON.stringify(regs[ns].snap)); } catch (e) {} }
  function hash(o) { return h53(JSON.stringify(o)); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isAdminOnly(cfgr, a) { return (cfgr.adminOnly || []).indexOf(a) > -1; }
  function role() { return C.profile ? C.profile.role : ""; }

  function register(ns, c) {
    c.snap = snapGet(ns);
    regs[ns] = c;
    if (C.user) syncNs(ns);
  }

  async function pushNow(ns) {
    var c = regs[ns];
    if (!c || !C.user) return;
    if (busy[ns]) { again[ns] = true; return; }
    busy[ns] = true;
    var repull = false;
    try {
      var st = c.get(), ups = [], dirty = false;
      c.arrays.forEach(function (a) {
        var arr = st[a];
        if (!Array.isArray(arr)) return;
        if (isAdminOnly(c, a) && role() !== "admin") return;
        var coll = ns + "." + a, m = (c.snap[coll] = c.snap[coll] || {}), seen = {};
        arr.forEach(function (r) {
          if (!r || typeof r !== "object") return;
          if (!r._id) { r._id = uuid(); r._c = Date.now(); dirty = true; }
          seen[r._id] = 1;
          var s = m[r._id], h = hash(r);
          if (!s) {
            if (!r._u) { r._u = Date.now(); dirty = true; h = hash(r); }
            m[r._id] = { h: h, pend: 1 };
            ups.push({ collection: coll, id: r._id, data: clone(r), deleted: false });
          } else if (s.h !== h) {
            r._u = Date.now(); dirty = true; h = hash(r);
            m[r._id] = { h: h, pend: 1 };
            ups.push({ collection: coll, id: r._id, data: clone(r), deleted: false });
          } else if (s.pend) {
            ups.push({ collection: coll, id: r._id, data: clone(r), deleted: false });
          }
        });
        Object.keys(m).forEach(function (id) {
          var s = m[id];
          if (!seen[id] && !s.del) m[id] = { del: 1, pend: 1 };
          if (m[id].del && m[id].pend) ups.push({ collection: coll, id: id, data: {}, deleted: true });
        });
      });
      if (dirty) c.persist();
      for (var i = 0; i < ups.length; i += 100) {
        var chunk = ups.slice(i, i + 100);
        var r = await db.from("glm_records").upsert(chunk, { onConflict: "collection,id" });
        if (r.error) {
          if (String(r.error.code) === "42501") {
            /* hairuhusiwi (mfano muuzaji kufuta): acha, na vuta tena rekodi ili irudi */
            chunk.forEach(function (u) { if (u.deleted) delete c.snap[u.collection][u.id]; });
            repull = true;
            continue;
          }
          throw r.error;
        }
        chunk.forEach(function (u) {
          var m2 = c.snap[u.collection];
          if (u.deleted) delete m2[u.id];
          else if (m2[u.id]) delete m2[u.id].pend;
        });
      }
      snapSave(ns);
      if (repull) { try { localStorage.removeItem("glm_cur_" + ns); } catch (e) {} await pullNow(ns); }
    } finally {
      busy[ns] = false;
      if (again[ns]) { again[ns] = false; pushNow(ns); }
    }
  }

  function applyRows(ns, rows) {
    var c = regs[ns], st = c.get(), changed = false;
    rows.forEach(function (row) {
      var parts = String(row.collection).split(".");
      var a = parts.slice(1).join(".");
      if (c.arrays.indexOf(a) < 0) return;
      if (!Array.isArray(st[a])) st[a] = [];
      var arr = st[a], coll = row.collection, m = (c.snap[coll] = c.snap[coll] || {}), s = m[row.id];
      if (s && s.pend) return; /* mabadiliko ya hapa bado hayajatumwa: yanashinda */
      var idx = -1;
      for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i]._id === row.id) { idx = i; break; }
      if (row.deleted) {
        if (idx > -1) { arr.splice(idx, 1); changed = true; }
        delete m[row.id];
        return;
      }
      var d = row.data || {};
      if (idx < 0) { arr.push(clone(d)); changed = true; m[row.id] = { h: hash(arr[arr.length - 1]) }; }
      else if ((d._u || 0) > (arr[idx]._u || 0)) {
        arr[idx] = clone(d); changed = true; m[row.id] = { h: hash(arr[idx]) };
      } else if (!s) m[row.id] = { h: hash(arr[idx]) };
    });
    if (changed) {
      if (c.afterMerge) { try { c.afterMerge(st); } catch (e) {} }
      c.persist();
      try { c.onChange(); } catch (e) {}
    }
    snapSave(ns);
  }

  async function pullNow(ns) {
    var c = regs[ns];
    if (!c || !C.user) return;
    var curKey = "glm_cur_" + ns, cursor = localStorage.getItem(curKey) || "1970-01-01T00:00:00+00:00";
    for (var guard = 0; guard < 200; guard++) {
      var r = await db.from("glm_records").select("collection,id,data,deleted,updated_at")
        .like("collection", ns + ".%").gte("updated_at", cursor).order("updated_at", { ascending: true }).limit(500);
      if (r.error) throw r.error;
      var rows = r.data || [];
      if (!rows.length) break;
      applyRows(ns, rows);
      var next = rows[rows.length - 1].updated_at;
      try { localStorage.setItem(curKey, next); } catch (e) {}
      if (rows.length < 500 || next === cursor) break;
      cursor = next;
    }
  }

  async function syncNs(ns) {
    try {
      setStatus("sync");
      await pullNow(ns);
      await pushNow(ns);
      C.lastSync = Date.now();
      setStatus("ok");
    } catch (e) {
      setStatus(isNet(e) ? "err" : "err");
      try { console.warn("GLM sync:", e && e.message ? e.message : e); } catch (x) {}
    }
  }
  async function syncAll() { for (var ns in regs) await syncNs(ns); }

  function changed(ns) {
    if (!C.user || !regs[ns]) return;
    clearTimeout(timers[ns]);
    timers[ns] = setTimeout(function () {
      setStatus("sync");
      pushNow(ns).then(function () { C.lastSync = Date.now(); setStatus("ok"); }).catch(function (e) {
        setStatus("err");
        try { console.warn("GLM push:", e && e.message ? e.message : e); } catch (x) {}
      });
    }, 1200);
  }

  function startSync() {
    stopSync();
    syncAll();
    poll = setInterval(syncAll, 30000);
    window.addEventListener("online", syncAll);
    try {
      var deb;
      chan = db.channel("glm-records").on("postgres_changes", { event: "*", schema: "public", table: "glm_records" }, function () {
        clearTimeout(deb);
        deb = setTimeout(syncAll, 600);
      }).subscribe();
    } catch (e) {}
  }
  function stopSync() {
    if (poll) clearInterval(poll);
    poll = null;
    try { if (chan) db.removeChannel(chan); } catch (e) {}
    chan = null;
  }

  window.GLMSync = { register: register, changed: changed, now: function () { return syncAll(); } };
})();
