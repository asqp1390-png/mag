import { DurableObject } from "cloudflare:workers";

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const bad = (m, s = 400) => J({ error: m }, s);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const rid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const HANDLE = /^[a-z0-9_]{3,30}$/;
async function hash(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
}

export default {
  fetch(req, env) {
    const p = new URL(req.url).pathname;
    if (p.startsWith("/api/") || p === "/ws") return env.HUB.get(env.HUB.idFromName("main")).fetch(req);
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
    ]) ctx.storage.sql.exec(s);
    for (const s of [
      "ALTER TABLE users ADD COLUMN premium INTEGER DEFAULT 0",
      "ALTER TABLE users ADD COLUMN admin INTEGER DEFAULT 0",
      "ALTER TABLE chats ADD COLUMN bio TEXT DEFAULT ''",
      "ALTER TABLE chats ADD COLUMN invite TEXT",
    ]) { try { ctx.storage.sql.exec(s); } catch {} }
    try {
      ctx.storage.sql.exec("ALTER TABLE members ADD COLUMN rd INTEGER DEFAULT 0");
      ctx.storage.sql.exec("UPDATE members SET rd=COALESCE((SELECT MAX(id) FROM messages WHERE chat=members.chat),0)");
    } catch {}
    for (const s of ["ALTER TABLE members ADD COLUMN arch INTEGER DEFAULT 0", "ALTER TABLE messages ADD COLUMN rep INTEGER"]) { try { ctx.storage.sql.exec(s); } catch {} }
    this.fixAdmin();
  }
  q(s, ...a) { return this.ctx.storage.sql.exec(s, ...a).toArray(); }
  fixAdmin() { this.q("UPDATE users SET admin=1 WHERE id=(SELECT MIN(id) FROM users) AND NOT EXISTS(SELECT 1 FROM users WHERE admin=1)"); }
  auth(t) { return t ? this.q("SELECT u.id,u.username,u.name,u.bio,u.premium,u.admin FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=?", t)[0] : null; }
  session(uid) { const t = crypto.randomUUID(); this.q("INSERT INTO sessions VALUES(?,?)", t, uid); return t; }
  isMember(c, u) { return this.q("SELECT 1 x FROM members WHERE chat=? AND uid=?", c, u).length > 0; }
  addMember(c, u) { this.q("INSERT OR IGNORE INTO members(chat,uid,rd) VALUES(?,?,(SELECT COALESCE(MAX(id),0) FROM messages WHERE chat=?))", c, u, c); }
  official(uid) {
    const a = this.q("SELECT id FROM users WHERE admin=1")[0];
    if (!a) return;
    let c = this.q("SELECT id FROM chats WHERE handle='official'")[0];
    if (!c) {
      const id = this.q("INSERT INTO chats(type,title,owner,handle,bio,invite) VALUES('channel','اطلاعیه رسمی',?,'official','اخبار و به‌روزرسانی‌های رسمی پیام‌رسان',?) RETURNING id", a.id, rid())[0].id;
      this.addMember(id, a.id);
      c = { id };
    }
    this.addMember(c.id, uid);
  }
  push(chat, obj) {
    const ids = new Set(this.q("SELECT uid FROM members WHERE chat=?", chat).map((r) => r.uid));
    const d = JSON.stringify(obj);
    for (const s of this.ctx.getWebSockets()) {
      const a = s.deserializeAttachment();
      if (a && ids.has(a.uid)) try { s.send(d); } catch {}
    }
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
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const norm = (x) => String(x || "").trim().replace(/^@/, "").toLowerCase();

    if (p === "/api/signup") {
      const un = norm(b.username), nm = String(b.name || "").trim().slice(0, 30) || un, pw = String(b.password || "");
      if (!/^[a-z0-9_]{3,20}$/.test(un)) return bad("نام کاربری باید ۳ تا ۲۰ کاراکتر و فقط حروف انگلیسی، عدد یا _ باشد.");
      if (pw.length < 6) return bad("رمز باید حداقل ۶ کاراکتر باشد.");
      if (this.q("SELECT COUNT(*) n FROM users")[0].n >= 200) return bad("ظرفیت ثبت‌نام (۲۰۰ نفر) تکمیل شده است.");
      if (this.q("SELECT 1 x FROM users WHERE username=?", un).length) return bad("این نام کاربری گرفته شده.");
      const salt = crypto.randomUUID();
      const id = this.q("INSERT INTO users(username,name,salt,hash) VALUES(?,?,?,?) RETURNING id", un, nm, salt, await hash(pw, salt))[0].id;
      this.fixAdmin();
      return J({ token: this.session(id) });
    }
    if (p === "/api/login") {
      const u = this.q("SELECT * FROM users WHERE username=?", norm(b.username))[0];
      if (!u || (await hash(String(b.password || ""), u.salt)) !== u.hash) return bad("نام کاربری یا رمز اشتباه است.", 401);
      return J({ token: this.session(u.id) });
    }

    const u = this.auth(req.headers.get("x-token"));
    if (!u) return bad("ورود لازم است.", 401);

    if (p === "/api/me") {
      const a = this.q("SELECT username FROM users WHERE admin=1")[0];
      return J({ ...u, adminUser: a ? a.username : null });
    }
    if (p === "/api/profile") {
      this.q("UPDATE users SET name=?,bio=? WHERE id=?", String(b.name || u.name).trim().slice(0, 30) || u.name, String(b.bio || "").slice(0, u.premium ? 200 : 100), u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/admin/premium") {
      if (!u.admin) return bad("فقط مدیر.", 403);
      const t = this.q("SELECT id FROM users WHERE username=?", norm(b.username))[0];
      if (!t) return bad("کاربر پیدا نشد.", 404);
      this.q("UPDATE users SET premium=? WHERE id=?", b.on ? 1 : 0, t.id);
      return J({ ok: 1 });
    }
    if (p === "/api/read") {
      this.q("UPDATE members SET rd=(SELECT COALESCE(MAX(id),0) FROM messages WHERE chat=?) WHERE chat=? AND uid=?", b.chat, b.chat, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/archive") {
      this.q("UPDATE members SET arch=? WHERE chat=? AND uid=?", b.on ? 1 : 0, b.chat, u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/logout") {
      this.q("DELETE FROM sessions WHERE token=?", req.headers.get("x-token"));
      return J({ ok: 1 });
    }
    if (p === "/api/chats") {
      this.official(u.id);
      const rows = this.q(
        `SELECT c.id,c.type,c.title,c.owner,c.handle,c.bio,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,
                x.text lt,x.ts,x.uid luid,(SELECT name FROM users WHERE id=x.uid) ln,
                (SELECT COUNT(*) FROM messages WHERE chat=c.id AND id>m.rd AND uid!=?) unread,m.arch
         FROM chats c JOIN members m ON m.chat=c.id AND m.uid=? LEFT JOIN messages x ON x.id=(SELECT MAX(id) FROM messages WHERE chat=c.id)`, u.id, u.id);
      for (const c of rows) if (c.type === "private") {
        const o = this.q("SELECT u.id,u.name,u.username,u.premium,u.admin FROM members m JOIN users u ON u.id=m.uid WHERE m.chat=? AND m.uid!=?", c.id, u.id)[0];
        if (o) {
          c.title = o.name; c.peer = o.id; c.pun = o.username; c.pp = o.premium; c.pa = o.admin;
          c.blocked = this.q("SELECT 1 x FROM blocks WHERE uid=? AND target=?", u.id, o.id).length > 0;
        } else c.title = "پیام‌های ذخیره‌شده";
      }
      const now = Date.now();
      rows.sort((a, b) => (b.ts || now) - (a.ts || now));
      return J({ chats: rows });
    }
    if (p === "/api/messages") {
      const c = Number(url.searchParams.get("chat"));
      if (!this.isMember(c, u.id)) return bad("دسترسی نداری.", 403);
      return J({ messages: this.q("SELECT m.id,m.uid,u.name,u.premium pp,u.admin pa,m.text,m.ts,m.rep,r.text rt,ru.name rn FROM messages m JOIN users u ON u.id=m.uid LEFT JOIN messages r ON r.id=m.rep LEFT JOIN users ru ON ru.id=r.uid WHERE m.chat=? ORDER BY m.id DESC LIMIT 100", c).reverse() });
    }
    if (p === "/api/send") {
      const c = this.q("SELECT * FROM chats WHERE id=?", b.chat)[0], t = String(b.text || "").trim().slice(0, u.premium ? 4000 : 2000);
      if (!c || !t || !this.isMember(c.id, u.id)) return bad("ارسال ممکن نیست.", 403);
      if (c.type === "channel" && c.owner !== u.id) return bad("فقط مدیر کانال می‌تواند پیام بگذارد.", 403);
      if (c.type === "private") {
        const o = this.q("SELECT uid FROM members WHERE chat=? AND uid!=?", c.id, u.id)[0];
        if (o && this.q("SELECT 1 x FROM blocks WHERE (uid=? AND target=?) OR (uid=? AND target=?)", o.uid, u.id, u.id, o.uid).length) return bad("ارسال ممکن نیست (مسدودی).", 403);
      }
      const ts = Date.now();
      let rep = Number(b.rep) || null, rt = null, rn = null;
      if (rep) {
        const r = this.q("SELECT m.text,u.name FROM messages m JOIN users u ON u.id=m.uid WHERE m.id=? AND m.chat=?", rep, c.id)[0];
        if (r) { rt = r.text.slice(0, 120); rn = r.name; } else rep = null;
      }
      const id = this.q("INSERT INTO messages(chat,uid,text,ts,rep) VALUES(?,?,?,?,?) RETURNING id", c.id, u.id, t, ts, rep)[0].id;
      this.q("DELETE FROM messages WHERE chat=? AND id <= (SELECT MAX(id) FROM messages WHERE chat=?) - 2000", c.id, c.id);
      this.push(c.id, { chat: c.id, m: { id, uid: u.id, name: u.name, pp: u.premium, pa: u.admin, text: t, ts, rep, rt, rn } });
      return J({ ok: 1 });
    }
    if (p === "/api/delete") {
      const m = this.q("SELECT m.id,m.uid,m.chat,c.owner,c.type FROM messages m JOIN chats c ON c.id=m.chat WHERE m.id=?", b.id)[0];
      if (!m || !this.isMember(m.chat, u.id) || (m.uid !== u.id && !(m.owner === u.id && m.type !== "private"))) return bad("حذف ممکن نیست.", 403);
      this.q("DELETE FROM messages WHERE id=?", m.id);
      this.push(m.chat, { chat: m.chat, del: m.id });
      return J({ ok: 1 });
    }
    if (p === "/api/new") {
      const type = b.type === "channel" ? "channel" : "group", title = String(b.title || "").trim().slice(0, 40);
      const handle = norm(b.handle) || null;
      if (!title || (handle && !HANDLE.test(handle))) return bad("نام یا شناسه عمومی درست نیست.");
      if (handle && this.q("SELECT 1 x FROM chats WHERE handle=?", handle).length) return bad("این شناسه گرفته شده.");
      const id = this.q("INSERT INTO chats(type,title,owner,handle,bio,invite) VALUES(?,?,?,?,?,?) RETURNING id", type, title, u.id, handle, "", rid())[0].id;
      this.addMember(id, u.id);
      return J({ id });
    }
    if (p === "/api/private") {
      const o = this.q("SELECT id FROM users WHERE username=?", norm(b.username))[0];
      if (!o) return bad("کاربر پیدا نشد.", 404);
      const n = o.id === u.id ? 1 : 2;
      const ex = this.q(
        `SELECT c.id FROM chats c JOIN members a ON a.chat=c.id AND a.uid=? JOIN members b ON b.chat=c.id AND b.uid=?
         WHERE c.type='private' AND (SELECT COUNT(*) FROM members WHERE chat=c.id)=?`, u.id, o.id, n)[0];
      if (ex) return J({ id: ex.id });
      const id = this.q("INSERT INTO chats(type,title,owner) VALUES('private','',?) RETURNING id", u.id)[0].id;
      this.addMember(id, u.id);
      this.addMember(id, o.id);
      return J({ id });
    }
    if (p === "/api/search") {
      const s = "%" + String(url.searchParams.get("q") || "").replace(/[%_]/g, "") + "%";
      return J({
        users: this.q("SELECT username,name,premium pp,admin pa FROM users WHERE (username LIKE ? OR name LIKE ?) AND id!=? LIMIT 10", s, s, u.id),
        chats: this.q("SELECT c.id,c.type,c.title,c.handle,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,(SELECT 1 FROM members WHERE chat=c.id AND uid=?) j FROM chats c WHERE c.handle IS NOT NULL AND (c.title LIKE ? OR c.handle LIKE ? OR c.bio LIKE ?) LIMIT 15", u.id, s, s, s),
      });
    }
    if (p === "/api/explore") {
      return J({ chats: this.q("SELECT c.id,c.type,c.title,c.handle,c.bio,(SELECT COUNT(*) FROM members WHERE chat=c.id) n,(SELECT 1 FROM members WHERE chat=c.id AND uid=?) j FROM chats c WHERE c.handle IS NOT NULL AND c.type!='private' ORDER BY n DESC LIMIT 30", u.id) });
    }
    if (p === "/api/join") {
      const c = b.invite
        ? this.q("SELECT id FROM chats WHERE invite=? AND type!='private'", String(b.invite))[0]
        : this.q("SELECT id FROM chats WHERE id=? AND handle IS NOT NULL", b.chat)[0];
      if (!c) return bad("پیدا نشد یا لینک معتبر نیست.", 404);
      this.addMember(c.id, u.id);
      return J({ id: c.id });
    }
    if (p === "/api/block") {
      if (b.on) this.q("INSERT OR IGNORE INTO blocks VALUES(?,?)", u.id, Number(b.uid));
      else this.q("DELETE FROM blocks WHERE uid=? AND target=?", u.id, Number(b.uid));
      return J({ ok: 1 });
    }
    if (p === "/api/info") {
      const id = Number(url.searchParams.get("chat")), c = this.q("SELECT * FROM chats WHERE id=?", id)[0];
      if (!c || !this.isMember(id, u.id)) return bad("دسترسی نداری.", 403);
      if (c.type === "private") {
        const o = this.q("SELECT id,name,username,bio,premium pp,admin pa FROM users WHERE id=(SELECT uid FROM members WHERE chat=? AND uid!=?)", id, u.id)[0];
        if (o) o.blocked = this.q("SELECT 1 x FROM blocks WHERE uid=? AND target=?", u.id, o.id).length > 0;
        return J({ type: "private", peer: o || null });
      }
      if (!c.invite) { c.invite = rid(); this.q("UPDATE chats SET invite=? WHERE id=?", c.invite, id); }
      return J({ ...c, members: this.q("SELECT u.id,u.name,u.username,u.premium pp,u.admin pa FROM members m JOIN users u ON u.id=m.uid WHERE m.chat=? LIMIT 300", id) });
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
        let handle = c.handle === "official" ? "official" : norm(b.handle) || null;
        if (handle && !HANDLE.test(handle)) return bad("شناسه عمومی فقط انگلیسی/عدد/_ و ۳ تا ۳۰ کاراکتر باشد.");
        if (handle && this.q("SELECT 1 x FROM chats WHERE handle=? AND id!=?", handle, c.id).length) return bad("این شناسه گرفته شده.");
        this.q("UPDATE chats SET title=?,bio=?,handle=? WHERE id=?", title, String(b.bio || "").slice(0, 200), handle, c.id);
        return J({ ok: 1 });
      }
      if (p === "/api/chat/kick") {
        if (Number(b.uid) !== u.id) this.q("DELETE FROM members WHERE chat=? AND uid=?", c.id, Number(b.uid));
        return J({ ok: 1 });
      }
      if (p === "/api/chat/delete") {
        if (c.handle === "official") return bad("کانال رسمی حذف نمی‌شود.");
        this.q("DELETE FROM messages WHERE chat=?", c.id);
        this.q("DELETE FROM members WHERE chat=?", c.id);
        this.q("DELETE FROM chats WHERE id=?", c.id);
        return J({ ok: 1 });
      }
    }
    return bad("یافت نشد.", 404);
  }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code); } catch {} }
}
