import { DurableObject } from "cloudflare:workers";

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const bad = (m, s = 400) => J({ error: m }, s);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const HANDLE = /^[a-z0-9_]{3,30}$/;
const CH = 1 << 20, MAXF = 20 << 20;
const SAFE = /^(image\/(png|jpe?g|gif|webp|avif)|video\/(mp4|webm|quicktime|ogg)|audio\/(webm|ogg|mpeg|mp4|aac|wav|x-m4a|mp3))$/;
const KINDS = ["image", "video", "voice", "file", "poll"];
const lab = (a) => `CASE ${a}.kind WHEN 'image' THEN '🖼 عکس' WHEN 'video' THEN '🎬 ویدیو' WHEN 'voice' THEN '🎤 پیام صوتی' WHEN 'file' THEN '📎 فایل' ELSE '' END`;
const NOTES = [
  { v: 1, fa: "🎉 شروع پیام‌رسان ویبره\n• ثبت‌نام و ورود با حساب جداگانه\n• گفتگوی خصوصی، گروه و کانال\n• ارسال پیام لحظه‌ای\n• جستجوی کاربران، گروه‌ها و کانال‌ها",
    en: "🎉 Vibre Messenger is live\n• Separate accounts with sign up / sign in\n• Private chats, groups and channels\n• Real-time messaging\n• Search for users, groups and channels" },
  { v: 2, fa: "✨ به‌روزرسانی ۲\n• حالت روز و شب\n• بیوگرافی برای کاربر، گروه و کانال\n• تنظیمات گروه و کانال، لینک دعوت و آیدی عمومی\n• تب «کاوش» برای پیدا کردن گروه‌ها و کانال‌های عمومی\n• ذخیره پیام‌ها و جداکننده تاریخ پیام‌ها\n• مسدود کردن و رفع مسدودی\n• اکانت پریمیوم و کانال اطلاعیه رسمی",
    en: "✨ Update 2\n• Day and night mode\n• Bio for users, groups and channels\n• Group and channel settings, invite links and public IDs\n• Explore tab to discover public groups and channels\n• Saved messages and date separators\n• Block and unblock\n• Premium accounts and this official channel" },
  { v: 3, fa: "🚀 به‌روزرسانی ۳\n• شمارنده پیام‌های خوانده‌نشده\n• پاسخ به پیام (ریپلای)\n• بایگانی گفتگوها\n• سوییچ بین چند حساب\n• صدای اعلان پیام جدید\n• جابه‌جایی نرم و روان بین صفحه‌ها",
    en: "🚀 Update 3\n• Unread message counters\n• Reply to messages\n• Chat archive\n• Switch between multiple accounts\n• New message sound\n• Smooth transitions between screens" },
  { v: 4, fa: "🎤 به‌روزرسانی ۴\n• پیام صوتی، عکس، ویدیو، فایل و نظرسنجی\n• ایموجی\n• تماس صوتی\n• تنظیمات کامل: ویرایش پروفایل، اعلان‌ها و صدا، حریم خصوصی\n• صفحه پروفایل افراد، گروه‌ها و کانال‌ها\n• بی‌صدا کردن، پین گفتگو و پیام، پاک کردن تاریخچه، جستجو در گفتگو\n• آخرین بازدید و تیک خوانده‌شدن\n• پنل مدیریت",
    en: "🎤 Update 4\n• Voice messages, photos, videos, files and polls\n• Emoji\n• Voice calls\n• Full settings: edit profile, notifications and sound, privacy\n• Profile pages for people, groups and channels\n• Mute, pin chats and messages, clear history, search in chat\n• Last seen and read ticks\n• Admin panel" },
  { v: 5, fa: "💫 به‌روزرسانی ۵ (جدید)\n• نام جدید: پیام‌رسان ویبره، با لوگوی تازه\n• انتخاب زبان فارسی / English\n• ظاهر کاملاً جدید شیشه‌ای به سبک iOS\n• «تنظیمات ظاهری» با طرح‌های پس‌زمینه گفتگو\n• نمایش عکس و نام فرستنده کنار پیام‌ها در گروه\n• انتخاب چندتایی عکس و ویدیو\n• بهبود اتصال تماس صوتی\n• نصب روی صفحه اصلی موبایل\n• انتشار خودکار تغییرات تازه در همین کانال",
    en: "💫 Update 5 (new)\n• New name: Vibre Messenger, with a new logo\n• Language choice: فارسی / English\n• Brand new iOS-style glass design\n• “Appearance settings” with chat background patterns\n• Sender photo and name next to group messages\n• Select multiple photos and videos at once\n• Better voice call connection\n• Install on your phone's home screen\n• Automatic release notes in this channel" },
  { v: 6, fa: "🔜 به‌زودی\n• اعلان وقتی برنامه بسته است\n• تب رسانه، فایل و لینک‌های مشترک در پروفایل\n• ویرایش و فوروارد پیام\n• استیکر\n• تماس تصویری\nهر قابلیت جدید دیگر هم همین‌جا اطلاع‌رسانی می‌شود.",
    en: "🔜 Coming soon\n• Notifications when the app is closed\n• Shared media, files and links tabs in profiles\n• Edit and forward messages\n• Stickers\n• Video calls\nEvery new feature will be announced right here." },
  { v: 7, fa: "🛠 به‌روزرسانی ۵.۱\n• رفع مشکل اسکرول در تنظیمات، پروفایل و صفحه گروه‌ها\n• رفع نمایش عکس پروفایل در صفحه اطلاعات\n• اتصال پایدارتر با اینترنت ضعیف: تلاش مجدد خودکار، اتصال دوباره و همگام‌سازی پیام‌های جاماننده\n• ارسال مطمئن‌تر پیام و ویس (بدون تکرار و بدون از دست رفتن متن)\n• ابزار تست سرور تماس برای مدیر",
    en: "🛠 Update 5.1\n• Fixed scrolling in settings, profiles and group pages\n• Fixed profile photo display on the info page\n• More stable connection on weak internet: automatic retries, reconnecting and syncing missed messages\n• More reliable sending of messages and voice (no duplicates, no lost text)\n• Call server test tool for admins" },
];
async function hash(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
}

export default {
  fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p.startsWith("/api/") || p === "/ws" || p.startsWith("/f/")) return env.HUB.get(env.HUB.idFromName("main")).fetch(req);
    return new Response("Not found", { status: 404 });
  },
};

export class Hub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    for (const s of [
      "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,username TEXT UNIQUE,name TEXT,bio TEXT DEFAULT '',salt TEXT,hash TEXT)",
      "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER)",
      "CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT,type TEXT,title TEXT,owner INTEGER,handle TEXT UNIQUE)",
      "CREATE TABLE IF NOT EXISTS members(chat INTEGER,uid INTEGER,PRIMARY KEY(chat,uid))",
      "CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT,chat INTEGER,uid INTEGER,text TEXT,ts INTEGER)",
      "CREATE INDEX IF NOT EXISTS mi ON messages(chat,id)",
      "CREATE TABLE IF NOT EXISTS blocks(uid INTEGER,target INTEGER,PRIMARY KEY(uid,target))",
      "CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,uid INTEGER,name TEXT,mime TEXT,size INTEGER,n INTEGER)",
      "CREATE TABLE IF NOT EXISTS chunks(file TEXT,i INTEGER,data BLOB,PRIMARY KEY(file,i))",
      "CREATE TABLE IF NOT EXISTS votes(msg INTEGER,uid INTEGER,opt INTEGER,PRIMARY KEY(msg,uid))",
      "CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT)",
    ]) ctx.storage.sql.exec(s);
    for (const s of [
      "ALTER TABLE users ADD COLUMN premium INTEGER DEFAULT 0", "ALTER TABLE users ADD COLUMN admin INTEGER DEFAULT 0",
      "ALTER TABLE users ADD COLUMN avatar TEXT", "ALTER TABLE users ADD COLUMN created INTEGER", "ALTER TABLE users ADD COLUMN seen INTEGER",
      "ALTER TABLE users ADD COLUMN hseen INTEGER DEFAULT 0", "ALTER TABLE users ADD COLUMN hread INTEGER DEFAULT 0", "ALTER TABLE users ADD COLUMN banned INTEGER DEFAULT 0",
      "ALTER TABLE chats ADD COLUMN bio TEXT DEFAULT ''", "ALTER TABLE chats ADD COLUMN invite TEXT", "ALTER TABLE chats ADD COLUMN avatar TEXT",
      "ALTER TABLE chats ADD COLUMN created INTEGER", "ALTER TABLE chats ADD COLUMN pinmsg INTEGER",
      "ALTER TABLE members ADD COLUMN arch INTEGER DEFAULT 0", "ALTER TABLE members ADD COLUMN mute INTEGER DEFAULT 0",
      "ALTER TABLE members ADD COLUMN pin INTEGER DEFAULT 0", "ALTER TABLE members ADD COLUMN clr INTEGER DEFAULT 0",
      "ALTER TABLE messages ADD COLUMN rep INTEGER", "ALTER TABLE messages ADD COLUMN kind TEXT", "ALTER TABLE messages ADD COLUMN meta TEXT", "ALTER TABLE messages ADD COLUMN cid TEXT",
    ]) { try { ctx.storage.sql.exec(s); } catch {} }
    try {
      ctx.storage.sql.exec("ALTER TABLE members ADD COLUMN rd INTEGER DEFAULT 0");
      ctx.storage.sql.exec("UPDATE members SET rd=COALESCE((SELECT MAX(id) FROM messages WHERE chat=members.chat),0)");
    } catch {}
    this.fixAdmin();
  }
  q(s, ...a) { return this.ctx.storage.sql.exec(s, ...a).toArray(); }
  fixAdmin() { this.q("UPDATE users SET admin=1 WHERE id=(SELECT MIN(id) FROM users) AND NOT EXISTS(SELECT 1 FROM users WHERE admin=1)"); }
  auth(t) {
    const u = t ? this.q("SELECT u.id,u.username,u.name,u.bio,u.premium,u.admin,u.avatar,u.hseen,u.hread,u.seen FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=? AND u.banned=0", t)[0] : null;
    if (u && (!u.seen || Date.now() - u.seen > 30000)) this.q("UPDATE users SET seen=? WHERE id=?", Date.now(), u.id);
    return u;
  }
  session(uid) { const t = crypto.randomUUID(); this.q("INSERT INTO sessions VALUES(?,?)", t, uid); return t; }
  isMember(c, u) { return this.q("SELECT 1 x FROM members WHERE chat=? AND uid=?", c, u).length > 0; }
  addMember(c, u) { this.q("INSERT OR IGNORE INTO members(chat,uid,rd) VALUES(?,?,(SELECT COALESCE(MAX(id),0) FROM messages WHERE chat=?))", c, u, c); }
  online(uid) { return this.ctx.getWebSockets().some((s) => { const a = s.deserializeAttachment(); return a && a.uid === uid; }); }
  pvId(a, b) {
    const r = this.q(`SELECT c.id FROM chats c JOIN members x ON x.chat=c.id AND x.uid=? JOIN members y ON y.chat=c.id AND y.uid=?
      WHERE c.type='private' AND (SELECT COUNT(*) FROM members WHERE chat=c.id)=?`, a, b, a === b ? 1 : 2)[0];
    return r ? r.id : null;
  }
  userView(o, me) {
    const hide = o.pp && o.hseen;
    return { id: o.id, name: o.name, username: o.username, bio: o.bio, avatar: o.avatar, pp: o.pp, pa: o.pa, created: o.created,
      online: hide ? false : this.online(o.id), seen: hide ? null : o.seen, hidden: !!hide,
      blocked: this.q("SELECT 1 x FROM blocks WHERE uid=? AND target=?", me, o.id).length > 0 };
  }
  official(uid) {
    const a = this.q("SELECT id FROM users WHERE admin=1")[0];
    if (!a) return;
    let c = this.q("SELECT id FROM chats WHERE handle='official'")[0];
    if (!c) {
      const id = this.q("INSERT INTO chats(type,title,owner,handle,bio,invite,created) VALUES('channel','اطلاعیه رسمی',?,'official','',?,?) RETURNING id", a.id, rid(), Date.now())[0].id;
      c = { id };
    }
    this.q("UPDATE chats SET bio=? WHERE id=?", "اخبار و به‌روزرسانی‌های رسمی پیام‌رسان ویبره", c.id);
    this.addMember(c.id, a.id);
    this.postNotes(c.id, a.id);
    this.addMember(c.id, uid);
  }
  postNotes(chat, aid) {
    const last = Number((this.q("SELECT v FROM meta WHERE k='notes'")[0] || {}).v || 0);
    const todo = NOTES.filter((n) => n.v > last);
    if (!todo.length) return;
    const a = this.q("SELECT name,avatar,premium,admin FROM users WHERE id=?", aid)[0];
    let ts = Date.now();
    for (const n of todo) {
      const text = n.fa + "\n\n—\n\n" + n.en;
      const id = this.q("INSERT INTO messages(chat,uid,text,ts) VALUES(?,?,?,?) RETURNING id", chat, aid, text, ts)[0].id;
      this.push(chat, { chat, m: { id, uid: aid, name: a.name, av: a.avatar, pp: a.premium, pa: a.admin, text, ts, rep: null, rt: null, rn: null, kind: null, meta: null } });
      ts++;
    }
    this.q("INSERT OR REPLACE INTO meta VALUES('notes',?)", String(NOTES[NOTES.length - 1].v));
  }
  push(chat, obj) {
    const ids = new Set(this.q("SELECT uid FROM members WHERE chat=?", chat).map((r) => r.uid));
    const d = JSON.stringify(obj);
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment();
      if (a && ids.has(a.uid)) try { s.send(d); } catch {}
    }
  }
  pinOf(chat) {
    const c = this.q("SELECT pinmsg FROM chats WHERE id=?", chat)[0];
    return c && c.pinmsg ? this.q("SELECT m.id,m.text,m.kind,u.name FROM messages m JOIN users u ON u.id=m.uid WHERE m.id=?", c.pinmsg)[0] || null : null;
  }
  tally(id, n, uid) {
    const c = Array(n).fill(0);
    for (const r of this.q("SELECT opt,COUNT(*) k FROM votes WHERE msg=? GROUP BY opt", id)) if (r.opt < n) c[r.opt] = r.k;
    const m = this.q("SELECT opt FROM votes WHERE msg=? AND uid=?", id, uid)[0];
    return { c, m: m ? m.opt : null };
  }
  serveFile(req, id) {
    const f = this.q("SELECT * FROM files WHERE id=?", id)[0];
    if (!f) return new Response("not found", { status: 404 });
    const inline = SAFE.test(f.mime);
    let a = 0, e = f.size - 1, st = 200;
    const r = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
    if (r) {
      if (r[1] !== "") a = Number(r[1]);
      if (r[2] !== "") e = Math.min(Number(r[2]), f.size - 1);
      if (r[1] === "" && r[2] !== "") { a = Math.max(0, f.size - Number(r[2])); e = f.size - 1; }
      if (a > e || a >= f.size) return new Response(null, { status: 416, headers: { "content-range": "bytes */" + f.size } });
      st = 206;
    }
    const out = new Uint8Array(e - a + 1); let off = 0;
    for (let i = Math.floor(a / CH); i <= Math.floor(e / CH); i++) {
      const d = new Uint8Array(this.q("SELECT data FROM chunks WHERE file=? AND i=?", id, i)[0].data);
      const s = Math.max(a - i * CH, 0), t = Math.min(e - i * CH + 1, d.length);
      out.set(d.subarray(s, t), off); off += t - s;
    }
    const hd = { "content-type": inline ? f.mime : "application/octet-stream", "content-length": String(out.length), "accept-ranges": "bytes",
      "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff",
      "content-disposition": (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(f.name) };
    if (st === 206) hd["content-range"] = `bytes ${a}-${e}/${f.size}`;
    return new Response(out, { status: st, headers: hd });
  }

  async fetch(req) {
    const url = new URL(req.url), p = url.pathname;
    if (p === "/ws") {
      const u = this.auth(url.searchParams.get("t"));
      if (!u || req.headers.get("Upgrade") !== "websocket") return new Response("unauthorized", { status: 401 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ uid: u.id });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (p.startsWith("/f/")) return this.serveFile(req, p.slice(3));
    const b = req.method === "POST" && p !== "/api/upload" ? await req.json().catch(() => ({})) : {};
    const norm = (x) => String(x || "").trim().replace(/^@/, "").toLowerCase();

    if (p === "/api/signup") {
      const un = norm(b.username), nm = String(b.name || "").trim().slice(0, 30) || un, pw = String(b.password || "");
      if (!/^[a-z0-9_]{3,20}$/.test(un)) return bad("نام کاربری باید ۳ تا ۲۰ کاراکتر و فقط حروف انگلیسی، عدد یا _ باشد.");
      if (pw.length < 6) return bad("رمز باید حداقل ۶ کاراکتر باشد.");
      if (this.q("SELECT COUNT(*) n FROM users")[0].n >= 200) return bad("ظرفیت ثبت‌نام (۲۰۰ نفر) تکمیل شده است.");
      if (this.q("SELECT 1 x FROM users WHERE username=?", un).length) return bad("این نام کاربری گرفته شده.");
      const salt = crypto.randomUUID();
      const id = this.q("INSERT INTO users(username,name,salt,hash,created,seen) VALUES(?,?,?,?,?,?) RETURNING id", un, nm, salt, await hash(pw, salt), Date.now(), Date.now())[0].id;
      this.fixAdmin();
      return J({ token: this.session(id) });
    }
    if (p === "/api/login") {
      const u = this.q("SELECT * FROM users WHERE username=?", norm(b.username))[0];
      if (!u || (await hash(String(b.password || ""), u.salt)) !== u.hash) return bad("نام کاربری یا رمز اشتباه است.", 401);
      if (u.banned) return bad("این حساب مسدود شده است.", 403);
      return J({ token: this.session(u.id) });
    }

    const u = this.auth(req.headers.get("x-token"));
    if (!u) return bad("ورود لازم است.", 401);

    if (p === "/api/me") { const a = this.q("SELECT username FROM users WHERE admin=1")[0]; return J({ ...u, adminUser: a ? a.username : null }); }
    if (p === "/api/logout") { this.q("DELETE FROM sessions WHERE token=?", req.headers.get("x-token")); return J({ ok: 1 }); }
    if (p === "/api/profile") {
      const un = b.username != null ? norm(b.username) : u.username;
      if (un !== u.username) {
        if (!/^[a-z0-9_]{3,20}$/.test(un)) return bad("آیدی باید ۳ تا ۲۰ کاراکتر و فقط حروف انگلیسی، عدد یا _ باشد.");
        if (this.q("SELECT 1 x FROM users WHERE username=? AND id!=?", un, u.id).length) return bad("این آیدی گرفته شده.");
      }
      this.q("UPDATE users SET name=?,bio=?,username=? WHERE id=?", String(b.name || u.name).trim().slice(0, 30) || u.name, String(b.bio || "").slice(0, u.premium ? 200 : 100), un, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/avatar") {
      const f = b.file ? this.q("SELECT id FROM files WHERE id=? AND uid=? AND mime LIKE 'image/%'", String(b.file), u.id)[0] : null;
      this.q("UPDATE users SET avatar=? WHERE id=?", f ? f.id : null, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/privacy") {
      if (!u.premium) return bad("این امکان مخصوص پریمیوم است 💎", 403);
      this.q("UPDATE users SET hseen=?,hread=? WHERE id=?", b.hseen ? 1 : 0, b.hread ? 1 : 0, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/blocked") return J({ users: this.q("SELECT x.id,x.name,x.username,x.avatar FROM blocks b JOIN users x ON x.id=b.target WHERE b.uid=?", u.id) });
    if (p === "/api/block") {
      if (b.on) this.q("INSERT OR IGNORE INTO blocks VALUES(?,?)", u.id, Number(b.uid));
      else this.q("DELETE FROM blocks WHERE uid=? AND target=?", u.id, Number(b.uid));
      return J({ ok: 1 });
    }
    if (p === "/api/upload") {
      const buf = await req.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > MAXF) return bad("حجم فایل زیاد است (حداکثر ۲۰ مگابایت).");
      const id = rid() + rid();
      const name = (url.searchParams.get("name") || "file").slice(0, 80), mime = (url.searchParams.get("mime") || "application/octet-stream").split(";")[0].slice(0, 60);
      this.q("INSERT INTO files VALUES(?,?,?,?,?,?)", id, u.id, name, mime, buf.byteLength, Math.ceil(buf.byteLength / CH));
      for (let i = 0; i * CH < buf.byteLength; i++) this.q("INSERT INTO chunks VALUES(?,?,?)", id, i, buf.slice(i * CH, (i + 1) * CH));
      return J({ id });
    }

    if (p === "/api/ice") {
      const tu = this.env.TURN_USER, tp = this.env.TURN_PASS, th = this.env.TURN_HOST || "global.relay.metered.ca";
      if (tu && tp && /^[a-z0-9.-]+$/i.test(th)) {
        return J({ turn: true, iceServers: [
          { urls: ["stun:stun.relay.metered.ca:80", "stun:stun.cloudflare.com:3478"] },
          { urls: [`turn:${th}:80`, `turn:${th}:80?transport=tcp`, `turn:${th}:443`, `turns:${th}:443?transport=tcp`], username: tu, credential: tp },
        ] });
      }
      const md = this.env.METERED_DOMAIN, mk = this.env.METERED_API_KEY;
      if (md && mk && /^[a-z0-9.-]+$/i.test(md)) {
        try {
          const r = await fetch(`https://${md}/api/v1/turn/credentials?apiKey=${encodeURIComponent(mk)}`);
          if (r.ok) { const a = await r.json(); if (Array.isArray(a)) return J({ iceServers: a, turn: true }); }
        } catch {}
      }
      const id = this.env.TURN_KEY_ID, tok = this.env.TURN_KEY_API_TOKEN;
      if (id && tok) {
        try {
          const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, { method: "POST", headers: { authorization: "Bearer " + tok, "content-type": "application/json" }, body: JSON.stringify({ ttl: 3600 }) });
          if (r.ok) return J({ ...(await r.json()), turn: true });
        } catch {}
      }
      return J({ iceServers: [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }], turn: false });
    }
    if (p === "/api/chats") {
      this.official(u.id);
      const rows = this.q(
        `SELECT c.id,c.type,c.title,c.owner,c.handle,c.bio,c.avatar,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,
                COALESCE(NULLIF(x.text,''),${lab("x")}) lt,x.ts,x.uid luid,(SELECT name FROM users WHERE id=x.uid) ln,
                (SELECT COUNT(*) FROM messages WHERE chat=c.id AND id>m.rd AND uid!=?) unread,m.arch,m.mute,m.pin
         FROM chats c JOIN members m ON m.chat=c.id AND m.uid=?
         LEFT JOIN messages x ON x.id=(SELECT MAX(id) FROM messages WHERE chat=c.id AND id>m.clr)`, u.id, u.id);
      for (const c of rows) if (c.type === "private") {
        const o = this.q("SELECT x.id,x.name,x.username,x.avatar,x.premium,x.admin,x.seen,x.hseen,x.hread,m.rd FROM members m JOIN users x ON x.id=m.uid WHERE m.chat=? AND m.uid!=?", c.id, u.id)[0];
        if (o) {
          const hide = o.premium && o.hseen;
          Object.assign(c, { title: o.name, peer: o.id, pun: o.username, pav: o.avatar, pp: o.premium, pa: o.admin,
            ponl: hide ? false : this.online(o.id), pseen: hide ? null : o.seen, phid: !!hide, prd: o.premium && o.hread ? null : o.rd });
        } else c.title = "پیام‌های ذخیره‌شده";
      }
      const now = Date.now();
      rows.sort((a, b) => (b.pin || 0) - (a.pin || 0) || (b.ts || now) - (a.ts || now));
      return J({ chats: rows });
    }
    if (p === "/api/messages") {
      const c = Number(url.searchParams.get("chat"));
      const mm = this.q("SELECT clr FROM members WHERE chat=? AND uid=?", c, u.id)[0];
      if (!mm) return bad("دسترسی نداری.", 403);
      const ms = this.q(
        `SELECT m.id,m.uid,u.name,u.avatar av,u.premium pp,u.admin pa,m.text,m.ts,m.rep,m.kind,m.meta,COALESCE(NULLIF(r.text,''),${lab("r")}) rt,ru.name rn
         FROM messages m JOIN users u ON u.id=m.uid LEFT JOIN messages r ON r.id=m.rep LEFT JOIN users ru ON ru.id=r.uid
         WHERE m.chat=? AND m.id>? ORDER BY m.id DESC LIMIT 100`, c, mm.clr || 0).reverse();
      const votes = {};
      for (const m of ms) if (m.kind === "poll") votes[m.id] = this.tally(m.id, JSON.parse(m.meta).o.length, u.id);
      return J({ messages: ms, votes, pin: this.pinOf(c) });
    }
    if (p === "/api/msearch") {
      const c = Number(url.searchParams.get("chat")), mm = this.q("SELECT clr FROM members WHERE chat=? AND uid=?", c, u.id)[0];
      if (!mm) return bad("دسترسی نداری.", 403);
      const s = "%" + String(url.searchParams.get("q") || "").replace(/[%_]/g, "") + "%";
      return J({ results: this.q("SELECT m.id,x.name,m.text,m.ts FROM messages m JOIN users x ON x.id=m.uid WHERE m.chat=? AND m.id>? AND m.text LIKE ? ORDER BY m.id DESC LIMIT 40", c, mm.clr || 0, s, ) });
    }
    if (p === "/api/send") {
      const c = this.q("SELECT * FROM chats WHERE id=?", b.chat)[0];
      const kind = KINDS.includes(b.kind) ? b.kind : null;
      const t = String(b.text || "").trim().slice(0, u.premium ? 4000 : 2000);
      if (!c || !this.isMember(c.id, u.id) || (!t && !kind)) return bad("ارسال ممکن نیست.", 403);
      if (c.type === "channel" && c.owner !== u.id) return bad("فقط مدیر کانال می‌تواند پیام بگذارد.", 403);
      if (c.type === "private") {
        const o = this.q("SELECT uid FROM members WHERE chat=? AND uid!=?", c.id, u.id)[0];
        if (o && this.q("SELECT 1 x FROM blocks WHERE (uid=? AND target=?) OR (uid=? AND target=?)", o.uid, u.id, u.id, o.uid).length) return bad("ارسال ممکن نیست (مسدودی).", 403);
      }
      let meta = null;
      if (kind === "poll") {
        const o = (Array.isArray(b.opts) ? b.opts : []).map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 10);
        if (!t || o.length < 2) return bad("سؤال و حداقل ۲ گزینه لازم است.");
        meta = JSON.stringify({ o });
      } else if (kind) {
        const f = this.q("SELECT id,name,mime,size FROM files WHERE id=? AND uid=?", String(b.file), u.id)[0];
        if (!f) return bad("فایل نامعتبر است.");
        meta = JSON.stringify({ f: f.id, n: f.name, s: f.size, t: f.mime, d: Number(b.dur) || 0 });
      }
      let rep = Number(b.rep) || null, rt = null, rn = null;
      if (rep) {
        const r = this.q(`SELECT COALESCE(NULLIF(m.text,''),${lab("m")}) t,u.name FROM messages m JOIN users u ON u.id=m.uid WHERE m.id=? AND m.chat=?`, rep, c.id)[0];
        if (r) { rt = (r.t || "").slice(0, 120); rn = r.name; } else rep = null;
      }
      const cid = String(b.cid || "").slice(0, 40) || null;
      if (cid && this.q("SELECT 1 x FROM messages WHERE chat=? AND uid=? AND cid=?", c.id, u.id, cid).length) return J({ ok: 1, dup: 1 });
      const ts = Date.now();
      const id = this.q("INSERT INTO messages(chat,uid,text,ts,rep,kind,meta,cid) VALUES(?,?,?,?,?,?,?,?) RETURNING id", c.id, u.id, t, ts, rep, kind, meta, cid)[0].id;
      this.push(c.id, { chat: c.id, m: { id, uid: u.id, name: u.name, av: u.avatar, pp: u.premium, pa: u.admin, text: t, ts, rep, rt, rn, kind, meta } });
      return J({ ok: 1 });
    }
    if (p === "/api/vote") {
      const m = this.q("SELECT * FROM messages WHERE id=? AND kind='poll'", b.msg)[0];
      if (!m || !this.isMember(m.chat, u.id)) return bad("نظرسنجی پیدا نشد.", 404);
      const n = JSON.parse(m.meta).o.length, opt = Number(b.opt);
      if (!(opt >= 0 && opt < n)) return bad("گزینه نامعتبر.");
      this.q("INSERT OR REPLACE INTO votes VALUES(?,?,?)", m.id, u.id, opt);
      const t = this.tally(m.id, n, u.id);
      this.push(m.chat, { chat: m.chat, poll: m.id, c: t.c });
      return J(t);
    }
    if (p === "/api/delete") {
      const m = this.q("SELECT m.id,m.uid,m.chat,c.owner,c.type FROM messages m JOIN chats c ON c.id=m.chat WHERE m.id=?", b.id)[0];
      if (!m || !this.isMember(m.chat, u.id) || (m.uid !== u.id && !(m.owner === u.id && m.type !== "private"))) return bad("حذف ممکن نیست.", 403);
      this.q("DELETE FROM messages WHERE id=?", m.id);
      this.push(m.chat, { chat: m.chat, del: m.id });
      return J({ ok: 1 });
    }
    if (p === "/api/pinmsg") {
      const c = this.q("SELECT * FROM chats WHERE id=?", b.chat)[0];
      if (!c || !this.isMember(c.id, u.id) || (c.type !== "private" && c.owner !== u.id)) return bad("دسترسی نداری.", 403);
      const id = b.id ? this.q("SELECT id FROM messages WHERE id=? AND chat=?", b.id, c.id)[0] : null;
      this.q("UPDATE chats SET pinmsg=? WHERE id=?", id ? id.id : null, c.id);
      this.push(c.id, { chat: c.id, pin: this.pinOf(c.id) });
      return J({ ok: 1 });
    }
    if (p === "/api/read") {
      const rd = this.q("SELECT COALESCE(MAX(id),0) r FROM messages WHERE chat=?", b.chat)[0].r;
      this.q("UPDATE members SET rd=? WHERE chat=? AND uid=?", rd, b.chat, u.id);
      if (!(u.premium && u.hread)) this.push(b.chat, { chat: b.chat, read: u.id, rd });
      return J({ ok: 1 });
    }
    if (p === "/api/archive") { this.q("UPDATE members SET arch=? WHERE chat=? AND uid=?", b.on ? 1 : 0, b.chat, u.id); return J({ ok: 1 }); }
    if (p === "/api/flag") {
      if (!["mute", "pin"].includes(b.flag)) return bad("نامعتبر.");
      this.q(`UPDATE members SET ${b.flag}=? WHERE chat=? AND uid=?`, b.on ? 1 : 0, b.chat, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/clear") {
      this.q("UPDATE members SET clr=(SELECT COALESCE(MAX(id),0) FROM messages WHERE chat=?),rd=(SELECT COALESCE(MAX(id),0) FROM messages WHERE chat=?) WHERE chat=? AND uid=?", b.chat, b.chat, b.chat, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/new") {
      const type = b.type === "channel" ? "channel" : "group", title = String(b.title || "").trim().slice(0, 40);
      const handle = norm(b.handle) || null;
      if (!title || (handle && !HANDLE.test(handle))) return bad("نام یا شناسه عمومی درست نیست.");
      if (handle && this.q("SELECT 1 x FROM chats WHERE handle=?", handle).length) return bad("این شناسه گرفته شده.");
      const id = this.q("INSERT INTO chats(type,title,owner,handle,bio,invite,created) VALUES(?,?,?,?,?,?,?) RETURNING id", type, title, u.id, handle, "", rid(), Date.now())[0].id;
      this.addMember(id, u.id);
      return J({ id });
    }
    if (p === "/api/private") {
      const o = this.q("SELECT id FROM users WHERE username=?", norm(b.username))[0];
      if (!o) return bad("کاربر پیدا نشد.", 404);
      const ex = this.pvId(u.id, o.id);
      if (ex) return J({ id: ex });
      const id = this.q("INSERT INTO chats(type,title,owner,created) VALUES('private','',?,?) RETURNING id", u.id, Date.now())[0].id;
      this.addMember(id, u.id); this.addMember(id, o.id);
      return J({ id });
    }
    if (p === "/api/search") {
      const s = "%" + String(url.searchParams.get("q") || "").replace(/[%_]/g, "") + "%";
      return J({
        users: this.q("SELECT username,name,avatar,premium pp,admin pa FROM users WHERE (username LIKE ? OR name LIKE ?) AND id!=? AND banned=0 LIMIT 10", s, s, u.id),
        chats: this.q("SELECT c.id,c.type,c.title,c.handle,c.avatar,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,(SELECT 1 FROM members WHERE chat=c.id AND uid=?) j FROM chats c WHERE c.handle IS NOT NULL AND (c.title LIKE ? OR c.handle LIKE ? OR c.bio LIKE ?) LIMIT 15", u.id, s, s, s),
      });
    }
    if (p === "/api/explore") {
      return J({ chats: this.q("SELECT c.id,c.type,c.title,c.handle,c.bio,c.avatar,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,(SELECT 1 FROM members WHERE chat=c.id AND uid=?) j FROM chats c WHERE c.handle IS NOT NULL AND c.type!='private' ORDER BY n DESC LIMIT 30", u.id) });
    }
    if (p === "/api/join") {
      const c = b.invite
        ? this.q("SELECT id FROM chats WHERE invite=? AND type!='private'", String(b.invite))[0]
        : this.q("SELECT id FROM chats WHERE id=? AND handle IS NOT NULL", b.chat)[0];
      if (!c) return bad("پیدا نشد یا لینک معتبر نیست.", 404);
      this.addMember(c.id, u.id);
      return J({ id: c.id });
    }
    if (p === "/api/user") {
      const o = this.q("SELECT id,name,username,bio,avatar,premium pp,admin pa,created,seen,hseen FROM users WHERE username=? AND banned=0", norm(url.searchParams.get("username")))[0];
      if (!o) return bad("کاربر پیدا نشد.", 404);
      const cid = this.pvId(u.id, o.id);
      return J({ k: "u", ...this.userView(o, u.id), cid, mine: cid ? this.q("SELECT mute,pin,arch FROM members WHERE chat=? AND uid=?", cid, u.id)[0] : null });
    }
    if (p === "/api/info") {
      const id = Number(url.searchParams.get("chat")), c = this.q("SELECT * FROM chats WHERE id=?", id)[0];
      if (!c || !this.isMember(id, u.id)) return bad("دسترسی نداری.", 403);
      const mine = this.q("SELECT mute,pin,arch FROM members WHERE chat=? AND uid=?", id, u.id)[0];
      if (c.type === "private") {
        const o = this.q("SELECT id,name,username,bio,avatar,premium pp,admin pa,created,seen,hseen FROM users WHERE id=(SELECT uid FROM members WHERE chat=? AND uid!=?)", id, u.id)[0];
        return J(o ? { k: "u", ...this.userView(o, u.id), cid: id, mine } : { k: "s", cid: id, mine });
      }
      if (!c.invite) { c.invite = rid(); this.q("UPDATE chats SET invite=? WHERE id=?", c.invite, id); }
      return J({ k: "c", id, type: c.type, title: c.title, bio: c.bio, avatar: c.avatar, handle: c.handle, owner: c.owner, created: c.created, mine,
        invite: c.owner === u.id || c.handle ? c.invite : null,
        members: this.q("SELECT x.id,x.name,x.username,x.avatar,x.premium pp,x.admin pa FROM members m JOIN users x ON x.id=m.uid WHERE m.chat=? LIMIT 300", id) });
    }
    if (p.startsWith("/api/chat/")) {
      const c = this.q("SELECT * FROM chats WHERE id=?", b.chat)[0];
      if (!c || c.type === "private" || !this.isMember(c.id, u.id)) return bad("دسترسی نداری.", 403);
      const own = c.owner === u.id;
      if (p === "/api/chat/leave") {
        if (own) return bad("مدیر نمی‌تواند ترک کند؛ گروه را حذف کن.");
        this.q("DELETE FROM members WHERE chat=? AND uid=?", c.id, u.id);
        return J({ ok: 1 });
      }
      if (!own) return bad("فقط مدیر.", 403);
      if (p === "/api/chat/update") {
        const title = String(b.title || "").trim().slice(0, 40) || c.title;
        const handle = c.handle === "official" ? "official" : norm(b.handle) || null;
        if (handle && !HANDLE.test(handle)) return bad("شناسه عمومی فقط انگلیسی/عدد/_ و ۳ تا ۳۰ کاراکتر باشد.");
        if (handle && this.q("SELECT 1 x FROM chats WHERE handle=? AND id!=?", handle, c.id).length) return bad("این شناسه گرفته شده.");
        this.q("UPDATE chats SET title=?,bio=?,handle=? WHERE id=?", title, String(b.bio || "").slice(0, 200), handle, c.id);
        return J({ ok: 1 });
      }
      if (p === "/api/chat/avatar") {
        const f = b.file ? this.q("SELECT id FROM files WHERE id=? AND uid=? AND mime LIKE 'image/%'", String(b.file), u.id)[0] : null;
        this.q("UPDATE chats SET avatar=? WHERE id=?", f ? f.id : null, c.id);
        return J({ ok: 1 });
      }
      if (p === "/api/chat/relink") { this.q("UPDATE chats SET invite=? WHERE id=?", rid(), c.id); return J({ ok: 1 }); }
      if (p === "/api/chat/kick") {
        if (Number(b.uid) !== u.id) this.q("DELETE FROM members WHERE chat=? AND uid=?", c.id, Number(b.uid));
        return J({ ok: 1 });
      }
      if (p === "/api/chat/delete") {
        if (c.handle === "official") return bad("کانال رسمی حذف نمی‌شود.");
        for (const s of ["DELETE FROM messages WHERE chat=?", "DELETE FROM members WHERE chat=?", "DELETE FROM chats WHERE id=?"]) this.q(s, c.id);
        return J({ ok: 1 });
      }
    }
    if (p.startsWith("/api/admin/")) {
      if (!u.admin) return bad("فقط مدیر.", 403);
      const n = (s, ...a) => this.q(s, ...a)[0].n, day = 864e5, now = Date.now();
      if (p === "/api/admin/stats") {
        const on = new Set(); for (const s of this.ctx.getWebSockets()) { const a = s.deserializeAttachment(); if (a) on.add(a.uid); }
        return J({ users: n("SELECT COUNT(*) n FROM users"), online: on.size, active: n("SELECT COUNT(*) n FROM users WHERE seen>?", now - day),
          today: n("SELECT COUNT(*) n FROM users WHERE created>?", now - day), week: n("SELECT COUNT(*) n FROM users WHERE created>?", now - 7 * day),
          groups: n("SELECT COUNT(*) n FROM chats WHERE type='group'"), channels: n("SELECT COUNT(*) n FROM chats WHERE type='channel'"),
          privs: n("SELECT COUNT(*) n FROM chats WHERE type='private'"), messages: n("SELECT COUNT(*) n FROM messages"), files: n("SELECT COUNT(*) n FROM files") });
      }
      if (p === "/api/admin/users") {
        const s = "%" + String(url.searchParams.get("q") || "").replace(/[%_]/g, "") + "%";
        return J({ users: this.q("SELECT id,username,name,avatar,premium,banned,admin,seen FROM users WHERE username LIKE ? OR name LIKE ? ORDER BY id DESC LIMIT 40", s, s) });
      }
      if (p === "/api/admin/premium") {
        const t = this.q("SELECT id FROM users WHERE username=?", norm(b.username))[0];
        if (!t) return bad("کاربر پیدا نشد.", 404);
        this.q("UPDATE users SET premium=? WHERE id=?", b.on ? 1 : 0, t.id);
        return J({ ok: 1 });
      }
      if (p === "/api/admin/ban") {
        const t = this.q("SELECT id,admin FROM users WHERE id=?", Number(b.uid))[0];
        if (!t || t.admin) return bad("ممکن نیست.");
        this.q("UPDATE users SET banned=? WHERE id=?", b.on ? 1 : 0, t.id);
        if (b.on) this.q("DELETE FROM sessions WHERE uid=?", t.id);
        return J({ ok: 1 });
      }
      if (p === "/api/admin/chats") return J({ chats: this.q("SELECT c.id,c.type,c.title,c.handle,c.avatar,(SELECT COUNT(*) FROM members WHERE chat=c.id) n FROM chats c WHERE c.type!='private' ORDER BY c.id DESC LIMIT 60") });
      if (p === "/api/admin/delchat") {
        const c = this.q("SELECT handle FROM chats WHERE id=?", Number(b.chat))[0];
        if (!c || c.handle === "official") return bad("ممکن نیست.");
        for (const s of ["DELETE FROM messages WHERE chat=?", "DELETE FROM members WHERE chat=?", "DELETE FROM chats WHERE id=?"]) this.q(s, Number(b.chat));
        return J({ ok: 1 });
      }
    }
    return bad("یافت نشد.", 404);
  }
  webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "ping") { try { ws.send('{"pong":1}'); } catch {} return; }
    const a = ws.deserializeAttachment();
    if (!a || m.type !== "sig") return;
    const to = Number(m.to), me = this.q("SELECT name,avatar FROM users WHERE id=?", a.uid)[0];
    if (!me || this.q("SELECT 1 x FROM blocks WHERE (uid=? AND target=?) OR (uid=? AND target=?)", to, a.uid, a.uid, to).length) return;
    const d = JSON.stringify({ sig: { from: a.uid, name: me.name, av: me.avatar, data: m.data } });
    let sent = 0;
    for (const s of this.ctx.getWebSockets()) { const x = s.deserializeAttachment(); if (x && x.uid === to) { try { s.send(d); sent++; } catch {} } }
    if (!sent) try { ws.send(JSON.stringify({ sig: { from: to, data: { t: "unavail" } } })); } catch {}
  }
  webSocketClose(ws, code) {
    const a = ws.deserializeAttachment();
    if (a) this.q("UPDATE users SET seen=? WHERE id=?", Date.now(), a.uid);
    try { ws.close(code); } catch {}
  }
}
