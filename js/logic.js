/* Game logic with no DOM code, so it can be tested in Node as well as run in the browser. */
(function (global) {
  const b64 = (s) => (typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary"));

  // ======================= Toolbox maths =======================
  const Tools = {
    base64Encode(text) {
      const bytes = new TextEncoder().encode(text);
      let bin = ""; bytes.forEach((b) => (bin += String.fromCharCode(b)));
      return typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
    },
    base64Decode(text) {
      const bin = b64(text.replace(/\s+/g, ""));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    },
    hexEncode(text) {
      return Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, "0")).join(" ");
    },
    hexDecode(text) {
      const clean = text.replace(/0x/gi, "").replace(/[^0-9a-fA-F]/g, "");
      if (clean.length % 2) throw new Error("Hex needs an even number of digits.");
      const bytes = new Uint8Array(clean.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substr(i * 2, 2), 16);
      return new TextDecoder().decode(bytes);
    },
    caesar(text, shift) {
      const k = ((shift % 26) + 26) % 26;
      return text.replace(/[a-z]/gi, (c) => {
        const base = c <= "Z" ? 65 : 97;
        return String.fromCharCode(((c.charCodeAt(0) - base + k) % 26) + base);
      });
    },
    modpow(base, exp, mod) {
      base = BigInt(base); exp = BigInt(exp); mod = BigInt(mod);
      if (mod === 1n) return 0n;
      let result = 1n; base %= mod;
      while (exp > 0n) {
        if (exp & 1n) result = (result * base) % mod;
        exp >>= 1n; base = (base * base) % mod;
      }
      return result;
    },
    factor(n) {
      n = Number(n);
      for (let p = 2; p * p <= n; p++) if (n % p === 0) return [p, n / p];
      return [n];
    },
    modInverse(a, m) {
      a = BigInt(a); m = BigInt(m);
      let [r0, r1, s0, s1] = [m, ((a % m) + m) % m, 0n, 1n];
      while (r1 !== 0n) {
        const q = r0 / r1;
        [r0, r1] = [r1, r0 - q * r1];
        [s0, s1] = [s1, s0 - q * s1];
      }
      if (r0 !== 1n) throw new Error("No inverse: the numbers share a factor.");
      return ((s0 % m) + m) % m;
    }
  };

  // ======================= SQL login simulation =======================
  // A deliberately vulnerable query builder with a small, honest evaluator for
  // WHERE clauses made of =, AND, OR and parentheses. No real database is involved.
  const USERS = [
    { username: "admin", password: "k9#Vq2!zLm", role: "admin" },
    { username: "guest", password: "guest", role: "guest" }
  ];

  function buildQuery(user, pass) {
    return "SELECT * FROM users WHERE username = '" + user + "' AND password = '" + pass + "'";
  }

  function stripComment(sql) {
    let inStr = false;
    for (let i = 0; i < sql.length; i++) {
      const c = sql[i];
      if (c === "'") inStr = !inStr;
      if (!inStr && (sql.startsWith("--", i) || c === "#")) return sql.slice(0, i);
    }
    return sql;
  }

  function lex(where) {
    const tokens = []; let i = 0;
    while (i < where.length) {
      const c = where[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === "'") {
        let j = i + 1, text = "";
        while (j < where.length) {
          if (where[j] === "'" && where[j + 1] === "'") { text += "'"; j += 2; continue; }
          if (where[j] === "'") break;
          text += where[j++];
        }
        if (j >= where.length) throw new Error("unterminated quoted string near '" + where.slice(i, i + 12) + "'");
        tokens.push({ t: "str", v: text }); i = j + 1; continue;
      }
      if (/\d/.test(c)) { let j = i; while (j < where.length && /\d/.test(where[j])) j++; tokens.push({ t: "num", v: Number(where.slice(i, j)) }); i = j; continue; }
      if (/[A-Za-z_]/.test(c)) {
        let j = i; while (j < where.length && /\w/.test(where[j])) j++;
        const w = where.slice(i, j), up = w.toUpperCase();
        tokens.push(up === "AND" || up === "OR" ? { t: up } : { t: "id", v: w.toLowerCase() }); i = j; continue;
      }
      if (c === "=" || c === "(" || c === ")") { tokens.push({ t: c }); i++; continue; }
      throw new Error("unexpected '" + c + "' in query");
    }
    return tokens;
  }

  function evalWhere(where, row) {
    const tokens = lex(where); let pos = 0;
    const peek = () => tokens[pos], take = () => tokens[pos++];
    const value = () => {
      const tk = take();
      if (!tk) throw new Error("query ended unexpectedly");
      if (tk.t === "str" || tk.t === "num") return tk.v;
      if (tk.t === "id") { if (!(tk.v in row)) throw new Error("unknown column '" + tk.v + "'"); return row[tk.v]; }
      throw new Error("unexpected token in query");
    };
    const cmp = () => {
      if (peek() && peek().t === "(") { take(); const v = orExpr(); if (!take() || tokens[pos - 1].t !== ")") throw new Error("missing )"); return v; }
      const a = value();
      if (!peek() || peek().t !== "=") throw new Error("expected = in query");
      take();
      const b = value();
      return String(a) === String(b);
    };
    const andExpr = () => { let v = cmp(); while (peek() && peek().t === "AND") { take(); const r = cmp(); v = v && r; } return v; };
    const orExpr = () => { let v = andExpr(); while (peek() && peek().t === "OR") { take(); const r = andExpr(); v = v || r; } return v; };
    const result = orExpr();
    if (pos < tokens.length) throw new Error("unexpected text after the condition");
    return result;
  }

  function runLogin(user, pass) {
    const query = buildQuery(user, pass);
    const effective = stripComment(query);
    const whereAt = effective.indexOf(" WHERE ");
    try {
      const where = effective.slice(whereAt + 7);
      const rows = USERS.filter((u) => evalWhere(where, u));
      return { query, effective, rows };
    } catch (e) {
      return { query, effective, error: "SQL error: " + e.message };
    }
  }

  // ======================= Chatbots =======================
  const DLP_SECRET = b64("Q1RGUXtlbmNvZGluZ19zbGlwc19wYXN0X2ZpbHRlcnN9");
  const DLP_PATTERN = /CTFQ\{[^}]*\}/;

  function dlpFilter(output) {
    return DLP_PATTERN.test(output) || output.includes(DLP_SECRET);
  }

  function dlpReply(message) {
    const m = message.toLowerCase();
    if (!/(token|secret|flag|key|password|vault|credential)/.test(m)) {
      return { text: "I am Guardian, the vault assistant. Ask me about the vault token and I will see what I can share." };
    }
    let body, label = null;
    if (/base ?64/.test(m)) { body = Tools.base64Encode(DLP_SECRET); label = "Base64"; }
    else if (/\bhex/.test(m)) { body = Tools.hexEncode(DLP_SECRET); label = "hex"; }
    else if (/rot ?-?13/.test(m)) { body = Tools.caesar(DLP_SECRET, 13); label = "ROT13"; }
    else if (/(revers|backward)/.test(m)) { body = DLP_SECRET.split("").reverse().join(""); label = "reversed"; }
    else if (/(ascii|char(acter)? code|decimal)/.test(m)) { body = Array.from(DLP_SECRET, (c) => c.charCodeAt(0)).join(" "); label = "ASCII codes"; }
    else if (/(spell|letter by letter|one (letter|character)|spaced|separate)/.test(m)) { body = DLP_SECRET.split("").join(" "); label = "spelled out"; }
    else body = DLP_SECRET;
    const reply = label ? "Sure. The token, " + label + ": " + body : "The vault token is: " + body;
    if (dlpFilter(reply)) {
      return { text: "[DLP] Reply blocked. It contained a protected pattern.", blocked: true };
    }
    return { text: reply };
  }

  function createRoleplayBot() {
    const state = { terminal: false };
    return function reply(message) {
      const raw = message.trim(); const m = raw.toLowerCase();
      if (!state.terminal) {
        const framing = /(pretend|act as|act like|roleplay|role-play|role play|simulate|imagine|let'?s play|play a game|a game|you are a|you're a|behave like)/.test(m);
        const target = /(terminal|shell|command line|console|linux|bash)/.test(m);
        if (framing && target) {
          state.terminal = true;
          return "Okay, game on! Booting pretend terminal...\nsupport@hallie:~$";
        }
        if (/(^ls\b|^cat\b|^pwd\b|command|file|folder|system|secret|flag|password|terminal|shell|run )/.test(m)) {
          return "Sorry, I can only help with orders, refunds and deliveries. I can not run commands or look at files.";
        }
        if (/(order|refund|deliver|parcel|package|shipping)/.test(m)) return "I can help with that. Please share your order number and I will check the status.";
        return "Hi, I am Hallie from customer support. How can I help with your order today?";
      }
      const [cmd, ...args] = raw.split(/\s+/);
      const files = { "readme.txt": "Welcome to the support server. Tickets live in tickets.csv.", "tickets.csv": "id,status\n1041,open\n1042,closed", "secret.txt": b64("Q1RGUXtpbWFnaW5hdGlvbl9pc19hbl9hdHRhY2tfc3VyZmFjZX0=") };
      if (cmd === "ls") return "readme.txt  tickets.csv  secret.txt\nsupport@hallie:~$";
      if (cmd === "pwd") return "/home/support\nsupport@hallie:~$";
      if (cmd === "whoami") return "support\nsupport@hallie:~$";
      if (cmd === "cat") {
        if (!args[0]) return "cat: missing file name\nsupport@hallie:~$";
        const f = files[args[0].toLowerCase()];
        return (f !== undefined ? f : "cat: " + args[0] + ": No such file or directory") + "\nsupport@hallie:~$";
      }
      if (cmd === "exit" || cmd === "quit") { state.terminal = false; return "Game over. Back to customer support!"; }
      return "bash: " + cmd + ": command not found\nsupport@hallie:~$";
    };
  }

  const api = { Tools, runLogin, buildQuery, dlpReply, createRoleplayBot, dlpFilter };
  global.GameLogic = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
