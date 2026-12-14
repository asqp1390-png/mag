import { DurableObject } from "cloudflare:workers";

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const bad = (m, s = 400) => J({ error: m }, s);
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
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
    ]) ctx.storage.sql.exec(s);
  }
  q(s, ...a) { return this.ctx.storage.sql.exec(s, ...a).toArray(); }
  auth(t) { return t ? this.q("SELECT u.id,u.username,u.name,u.bio FROM sessions s JOIN users u ON u.id=s.uid WHERE s.token=?", t)[0] : null; }
  session(uid) { const t = crypto.randomUUID(); this.q("INSERT INTO sessions VALUES(?,?)", t, uid); return t; }
  isMember(c, u) { return this.q("SELECT 1 x FROM members WHERE chat=? AND uid=?", c, u).length > 0; }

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

    if (p === "/api/signup") {
      const un = String(b.username || "").trim().replace(/^@/, "").toLowerCase(), nm = String(b.name || "").trim().slice(0, 30) || un, pw = String(b.password || "");
      if (!/^[a-z0-9_]{3,20}$/.test(un)) return bad("نام کاربری باید ۳ تا ۲۰ کاراکتر و فقط حروف انگلیسی، عدد یا _ باشد.");
      if (pw.length < 6) return bad("رمز باید حداقل ۶ کاراکتر باشد.");
      if (this.q("SELECT 1 x FROM users WHERE username=?", un).length) return bad("این نام کاربری گرفته شده.");
      const salt = crypto.randomUUID();
      const id = this.q("INSERT INTO users(username,name,salt,hash) VALUES(?,?,?,?) RETURNING id", un, nm, salt, await hash(pw, salt))[0].id;
      return J({ token: this.session(id) });
    }
    if (p === "/api/login") {
      const u = this.q("SELECT * FROM users WHERE username=?", String(b.username || "").trim().replace(/^@/, "").toLowerCase())[0];
      if (!u || (await hash(String(b.password || ""), u.salt)) !== u.hash) return bad("نام کاربری یا رمز اشتباه است.", 401);
      return J({ token: this.session(u.id) });
    }

    const u = this.auth(req.headers.get("x-token"));
    if (!u) return bad("ورود لازم است.", 401);

    if (p === "/api/me") return J(u);
    if (p === "/api/profile") {
      this.q("UPDATE users SET name=?,bio=? WHERE id=?", String(b.name || u.name).trim().slice(0, 30) || u.name, String(b.bio || "").slice(0, 100), u.id);
      return J({ ok: 1 });
    }
    if (p === "/api/chats") {
      const rows = this.q(
        `SELECT c.id,c.type,c.title,c.owner,x.text lt,x.ts,x.uid luid,(SELECT name FROM users WHERE id=x.uid) ln
         FROM chats c JOIN members m ON m.chat=c.id AND m.uid=? LEFT JOIN messages x ON x.id=(SELECT MAX(id) FROM messages WHERE chat=c.id)`, u.id);
      for (const c of rows) if (c.type === "private") {
        const o = this.q("SELECT u.name FROM members m JOIN users u ON u.id=m.uid WHERE m.chat=? AND m.uid!=?", c.id, u.id)[0];
        c.title = o ? o.name : "پیام‌های ذخیره‌شده";
      }
      const now = Date.now();
      rows.sort((a, b) => (b.ts || now) - (a.ts || now));
      return J({ chats: rows });
    }
    if (p === "/api/messages") {
      const c = Number(url.searchParams.get("chat"));
      if (!this.isMember(c, u.id)) return bad("دسترسی نداری.", 403);
      return J({ messages: this.q("SELECT m.id,m.uid,u.name,m.text,m.ts FROM messages m JOIN users u ON u.id=m.uid WHERE m.chat=? ORDER BY m.id DESC LIMIT 100", c).reverse() });
    }
    if (p === "/api/send") {
      const c = this.q("SELECT * FROM chats WHERE id=?", b.chat)[0], t = String(b.text || "").trim().slice(0, 2000);
      if (!c || !t || !this.isMember(c.id, u.id)) return bad("ارسال ممکن نیست.", 403);
      if (c.type === "channel" && c.owner !== u.id) return bad("فقط مدیر کانال می‌تواند پیام بگذارد.", 403);
      const ts = Date.now();
      const id = this.q("INSERT INTO messages(chat,uid,text,ts) VALUES(?,?,?,?) RETURNING id", c.id, u.id, t, ts)[0].id;
      const ids = new Set(this.q("SELECT uid FROM members WHERE chat=?", c.id).map((r) => r.uid));
      const d = JSON.stringify({ chat: c.id, m: { id, uid: u.id, name: u.name, text: t, ts } });
      for (const s of this.ctx.getWebSockets()) {
        const a = s.deserializeAttachment();
        if (a && ids.has(a.uid)) try { s.send(d); } catch {}
      }
      return J({ ok: 1 });
    }
    if (p === "/api/new") {
      const type = b.type === "channel" ? "channel" : "group", title = String(b.title || "").trim().slice(0, 40);
      const handle = String(b.handle || "").toLowerCase().trim() || null;
      if (!title || (handle && !/^[a-z0-9_]{3,30}$/.test(handle))) return bad("نام یا شناسه عمومی درست نیست.");
      if (handle && this.q("SELECT 1 x FROM chats WHERE handle=?", handle).length) return bad("این شناسه گرفته شده.");
      const id = this.q("INSERT INTO chats(type,title,owner,handle) VALUES(?,?,?,?) RETURNING id", type, title, u.id, handle)[0].id;
      this.q("INSERT INTO members VALUES(?,?)", id, u.id);
      return J({ id });
    }
    if (p === "/api/private") {
      const o = this.q("SELECT id FROM users WHERE username=?", String(b.username || "").trim().replace(/^@/, "").toLowerCase())[0];
      if (!o) return bad("کاربر پیدا نشد.", 404);
      const n = o.id === u.id ? 1 : 2;
      const ex = this.q(
        `SELECT c.id FROM chats c JOIN members a ON a.chat=c.id AND a.uid=? JOIN members b ON b.chat=c.id AND b.uid=?
         WHERE c.type='private' AND (SELECT COUNT(*) FROM members WHERE chat=c.id)=?`, u.id, o.id, n)[0];
      if (ex) return J({ id: ex.id });
      const id = this.q("INSERT INTO chats(type,title,owner) VALUES('private','',?) RETURNING id", u.id)[0].id;
      this.q("INSERT OR IGNORE INTO members VALUES(?,?)", id, u.id);
      this.q("INSERT OR IGNORE INTO members VALUES(?,?)", id, o.id);
      return J({ id });
    }
    if (p === "/api/search") {
      const s = "%" + String(url.searchParams.get("q") || "").replace(/[%_]/g, "") + "%";
      return J({
        users: this.q("SELECT username,name FROM users WHERE (username LIKE ? OR name LIKE ?) AND id!=? LIMIT 10", s, s, u.id),
        chats: this.q("SELECT id,type,title,handle FROM chats WHERE handle IS NOT NULL AND (title LIKE ? OR handle LIKE ?) LIMIT 10", s, s),
      });
    }
    if (p === "/api/join") {
      const c = this.q("SELECT id FROM chats WHERE id=? AND handle IS NOT NULL", b.chat)[0];
      if (!c) return bad("پیدا نشد.", 404);
      this.q("INSERT OR IGNORE INTO members VALUES(?,?)", c.id, u.id);
      return J({ ok: 1 });
    }
    return bad("یافت نشد.", 404);
  }
  webSocketMessage() {}
  webSocketClose(ws, code) { try { ws.close(code); } catch {} }
}
