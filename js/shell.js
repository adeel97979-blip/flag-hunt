/* A tiny simulated Linux shell. Nothing here touches a real system:
   the "files" are plain JavaScript objects built when a challenge opens. */
(function (global) {
  // ---------- deterministic filler so every player sees the same files ----------
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  const pick = (r, list) => list[Math.floor(r() * list.length)];

  const dir = () => ({ type: "d", children: {} });
  const file = (content, mode) => ({ type: "f", content, mode: mode || "644" });

  function mkdirp(root, path) {
    let node = root;
    path.split("/").filter(Boolean).forEach((part) => {
      if (!node.children[part]) node.children[part] = dir();
      node = node.children[part];
    });
    return node;
  }

  // ---------- the three practice machines ----------
  const FILLER = [
    "Meeting moved to Thursday.", "Reminder: rotate the backup tapes.", "Lunch order: two falafel, one salad.",
    "TODO: update the printer driver.", "Invoice 4471 is still unpaid.", "The VPN was slow again this morning.",
    "Please do not leave passwords on sticky notes.", "Server room temperature: 21 C.",
    "Draft of the quarterly report attached.", "Call the supplier about the delayed shipment."
  ];

  function buildHaystack(flag) {
    const root = dir();
    const home = mkdirp(root, "home/ctf/haystack");
    const r = rng(7);
    for (let i = 1; i <= 60; i++) {
      const lines = [];
      const n = 5 + Math.floor(r() * 6);
      for (let j = 0; j < n; j++) lines.push(pick(r, FILLER));
      const name = "note_" + String(i).padStart(3, "0") + ".txt";
      const inSub = i % 4 === 0;
      const target = inSub ? mkdirp(home, "archive/" + (2018 + (i % 5))) : home;
      target.children[name] = file(lines.join("\n") + "\n");
    }
    // the flag hides in one file inside an archive folder
    const hidden = mkdirp(home, "archive/2020");
    hidden.children["note_048.txt"] = file(
      "Meeting moved to Thursday.\nThe VPN was slow again this morning.\nTemp admin note: " + flag +
      "\nServer room temperature: 21 C.\n"
    );
    return { root, cwd: "/home/ctf" };
  }

  function buildBinaries(flag) {
    const root = dir();
    const home = mkdirp(root, "home/ctf/binaries");
    const r = rng(21);
    const winner = 37;
    for (let i = 1; i <= 80; i++) {
      const name = "tool_" + String(i).padStart(3, "0");
      let body = "";
      for (let j = 0; j < 3; j++) body += pick(r, FILLER) + "\n";
      home.children[name] = i === winner ? file("#!/bin/sh\necho " + flag + "\n", "755") : file(body, "644");
    }
    return { root, cwd: "/home/ctf" };
  }

  function buildLog(flag) {
    const root = dir();
    const home = mkdirp(root, "home/ctf");
    const r = rng(99);
    const paths = ["/", "/index.html", "/login", "/about", "/static/app.js", "/static/site.css", "/api/items", "/contact"];
    const lines = [];
    for (let i = 1; i <= 2000; i++) {
      const ip = "10.0." + Math.floor(r() * 12) + "." + (1 + Math.floor(r() * 250));
      const sec = String(i % 60).padStart(2, "0");
      const min = String(Math.floor(i / 60) % 60).padStart(2, "0");
      const status = r() < 0.9 ? 200 : pick(r, [301, 404, 500]);
      let line = ip + ' - - [12/Mar/2026:10:' + min + ":" + sec + '] "GET ' + pick(r, paths) + ' HTTP/1.1" ' + status + " " + (200 + Math.floor(r() * 4000));
      if (i === 1337) line = ip + ' - - [12/Mar/2026:10:' + min + ":" + sec + '] "GET /admin/export?key=' + flag + ' HTTP/1.1" 200 4096';
      lines.push(line);
    }
    home.children["access.log"] = file(lines.join("\n") + "\n");
    home.children["README.txt"] = file("Practice machine. The web server log is access.log.\nTry: sed, head, tail, wc.\n");
    return { root, cwd: "/home/ctf" };
  }

  // ---------- path helpers ----------
  function resolve(state, p) {
    const base = p.startsWith("/") ? [] : state.cwd.split("/").filter(Boolean);
    p.split("/").forEach((part) => {
      if (part === "" || part === ".") return;
      if (part === "..") base.pop();
      else base.push(part);
    });
    return "/" + base.join("/");
  }
  function lookup(state, abs) {
    let node = state.root;
    for (const part of abs.split("/").filter(Boolean)) {
      if (!node || node.type !== "d") return null;
      node = node.children[part];
    }
    return node || null;
  }
  function modeString(node) {
    const m = node.mode || "755";
    const bits = (d) => ["r", "w", "x"].map((c, i) => (parseInt(d, 8) & (4 >> i) ? c : "-")).join("");
    return (node.type === "d" ? "d" : "-") + bits(m[0]) + bits(m[1]) + bits(m[2]);
  }
  function sizeOf(node) {
    return node.type === "f" ? node.content.length : 4096;
  }
  function globToRegex(g) {
    return new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$");
  }
  function walk(state, abs, visit) {
    const node = lookup(state, abs);
    if (!node) return;
    visit(abs, node);
    if (node.type === "d") {
      Object.keys(node.children).sort().forEach((name) => walk(state, abs === "/" ? "/" + name : abs + "/" + name, visit));
    }
  }

  // ---------- tokenising ----------
  function tokenize(segment) {
    const out = [];
    let cur = "", quote = null, has = false;
    for (const ch of segment) {
      if (quote) {
        if (ch === quote) quote = null; else cur += ch;
      } else if (ch === "'" || ch === '"') { quote = ch; has = true; }
      else if (/\s/.test(ch)) { if (cur || has) out.push(cur); cur = ""; has = false; }
      else cur += ch;
    }
    if (quote) throw new Error("unterminated quote");
    if (cur || has) out.push(cur);
    return out;
  }
  function splitPipes(line) {
    const parts = []; let cur = "", quote = null;
    for (const ch of line) {
      if (quote) { cur += ch; if (ch === quote) quote = null; }
      else if (ch === "'" || ch === '"') { quote = ch; cur += ch; }
      else if (ch === "|") { parts.push(cur); cur = ""; }
      else cur += ch;
    }
    parts.push(cur);
    return parts;
  }

  // ---------- commands. Each returns text (string). ----------
  const HELP = [
    "Commands: ls, cd, pwd, cat, grep, find, head, tail, sed, wc, echo, clear, help",
    "You can chain commands with a pipe, e.g.  cat file | grep word | wc -l",
    "Run an executable file with ./name",
    "",
    "Handy options:",
    "  ls -l              show permissions",
    "  grep -r -i -n WORD [path]",
    "  find [path] -type f -name '*.txt'   (also: -executable)",
    "  head -n 5 file     tail -n 5 file     tail -n +10 file",
    "  sed -n '25p' file  print line 25     wc -l file   count lines"
  ].join("\n");

  const commands = {
    help: () => HELP,
    pwd: (a, i, st) => st.cwd,
    echo: (a) => a.join(" "),
    ls(args, input, st) {
      const long = args.includes("-l") || args.includes("-la") || args.includes("-al");
      const all = args.includes("-a") || args.includes("-la") || args.includes("-al");
      const paths = args.filter((x) => !x.startsWith("-"));
      const target = resolve(st, paths[0] || ".");
      const node = lookup(st, target);
      if (!node) return "ls: cannot access '" + (paths[0] || ".") + "': No such file or directory";
      const entries = node.type === "d" ? Object.keys(node.children).sort() : [target.split("/").pop()];
      const nodes = node.type === "d" ? entries.map((n) => node.children[n]) : [node];
      if (!all) { /* no dotfiles exist on these machines */ }
      if (!long) return entries.map((n, i) => (nodes[i].type === "d" ? n + "/" : n)).join(st.piped ? "\n" : "  ");
      return entries.map((n, i) =>
        modeString(nodes[i]) + " 1 ctf ctf " + String(sizeOf(nodes[i])).padStart(6) + " Mar 12 " + n + (nodes[i].type === "d" ? "/" : "")
      ).join("\n");
    },
    cd(args, input, st) {
      const target = resolve(st, args[0] || "/home/ctf");
      const node = lookup(st, target);
      if (!node) return "cd: " + args[0] + ": No such file or directory";
      if (node.type !== "d") return "cd: " + args[0] + ": Not a directory";
      st.cwd = target;
      return "";
    },
    cat(args, input, st) {
      if (!args.length) return input;
      return args.map((p) => {
        const node = lookup(st, resolve(st, p));
        if (!node) return "cat: " + p + ": No such file or directory";
        if (node.type === "d") return "cat: " + p + ": Is a directory";
        return node.content.replace(/\n$/, "");
      }).join("\n");
    },
    grep(args, input, st) {
      let recursive = false, ignore = false, number = false, listOnly = false;
      const rest = [];
      args.forEach((a) => {
        if (/^-[a-zA-Z]+$/.test(a) && rest.length === 0) {
          if (a.includes("r") || a.includes("R")) recursive = true;
          if (a.includes("i")) ignore = true;
          if (a.includes("n")) number = true;
          if (a.includes("l")) listOnly = true;
        } else rest.push(a);
      });
      if (!rest.length) return "usage: grep [-rinl] PATTERN [PATH...]";
      let re;
      try { re = new RegExp(rest[0], ignore ? "i" : ""); } catch (e) { return "grep: invalid pattern"; }
      let paths = rest.slice(1);
      if (!paths.length && input === null) { if (recursive) paths = ["."]; else return "grep: no input"; }
      const out = [];
      const scan = (label, text, showName) => {
        let hit = false;
        text.split("\n").forEach((line, idx) => {
          if (re.test(line)) {
            hit = true;
            if (!listOnly) out.push((showName ? label + ":" : "") + (number ? idx + 1 + ":" : "") + line);
          }
        });
        if (hit && listOnly) out.push(label);
      };
      if (!paths.length) { scan("(stdin)", input, false); return out.join("\n"); }
      const multi = recursive || paths.length > 1;
      paths.forEach((p) => {
        const abs = resolve(st, p);
        const node = lookup(st, abs);
        if (!node) { out.push("grep: " + p + ": No such file or directory"); return; }
        if (node.type === "d") {
          if (!recursive) { out.push("grep: " + p + ": Is a directory"); return; }
          const prefix = p.replace(/\/$/, "");
          walk(st, abs, (a, n) => {
            if (n.type === "f") scan(prefix + a.slice(abs === "/" ? 0 : abs.length), n.content, true);
          });
        } else scan(p, node.content, multi);
      });
      return out.join("\n");
    },
    find(args, input, st) {
      let start = ".", type = null, name = null, exec = false;
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "-type") type = args[++i];
        else if (args[i] === "-name") name = globToRegex(args[++i] || "*");
        else if (args[i] === "-executable") exec = true;
        else if (args[i] === "-perm") { const v = args[++i] || ""; if (/^\/?u\+x$|^\/100$|^[0-7]*[1357]\d\d$/.test(v) || v === "755") exec = true; }
        else if (!args[i].startsWith("-")) start = args[i];
      }
      const abs = resolve(st, start);
      if (!lookup(st, abs)) return "find: '" + start + "': No such file or directory";
      const out = [];
      walk(st, abs, (a, n) => {
        if (type === "f" && n.type !== "f") return;
        if (type === "d" && n.type !== "d") return;
        if (name && !name.test(a.split("/").pop())) return;
        if (exec && !(n.type === "f" && parseInt((n.mode || "644")[0], 8) & 1)) return;
        const shown = start.startsWith("/") ? a : a === st.cwd ? "." : "./" + a.slice(st.cwd === "/" ? 1 : st.cwd.length + 1);
        out.push(shown);
      });
      return out.join("\n");
    },
    head(args, input, st) { return headTail("head", args, input, st); },
    tail(args, input, st) { return headTail("tail", args, input, st); },
    sed(args, input, st) {
      if (args[0] !== "-n" || !args[1]) return "usage: sed -n 'Np' [file]   (print line N, or 'N,Mp' for a range)";
      const m = /^(\d+)(?:,(\d+))?p$/.exec(args[1]);
      if (!m) return "sed: only the form  -n 'Np'  or  -n 'N,Mp'  is supported here";
      const text = args[2] ? readFile(args[2], st) : input;
      if (text === null) return "sed: " + args[2] + ": No such file or directory";
      const lines = text.replace(/\n$/, "").split("\n");
      const from = +m[1], to = m[2] ? +m[2] : from;
      return lines.slice(from - 1, to).join("\n");
    },
    wc(args, input, st) {
      const files = args.filter((a) => !a.startsWith("-"));
      const text = files.length ? readFile(files[0], st) : input;
      if (text === null) return "wc: " + files[0] + ": No such file or directory";
      const count = text.length ? text.replace(/\n$/, "").split("\n").length : 0;
      return String(count) + (files.length ? " " + files[0] : "");
    }
  };

  function readFile(p, st) {
    const node = lookup(st, resolve(st, p));
    return node && node.type === "f" ? node.content : null;
  }

  function headTail(which, args, input, st) {
    let n = 10, plus = false, file = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-n") { const v = args[++i] || "10"; plus = v.startsWith("+"); n = parseInt(v.replace("+", ""), 10); }
      else if (/^-\d+$/.test(args[i])) n = -parseInt(args[i], 10);
      else file = args[i];
    }
    const text = file ? readFile(file, st) : input;
    if (text === null) return which + ": " + file + ": No such file or directory";
    if (text === undefined) return "";
    const lines = text.replace(/\n$/, "").split("\n");
    if (which === "head") return lines.slice(0, n).join("\n");
    return (plus ? lines.slice(n - 1) : lines.slice(Math.max(0, lines.length - n))).join("\n");
  }

  // ---------- run one command line ----------
  function run(state, line) {
    line = line.trim();
    if (!line) return "";
    let stages;
    try { stages = splitPipes(line).map(tokenize); } catch (e) { return "shell: " + e.message; }
    let data = null;
    for (let s = 0; s < stages.length; s++) {
      const tokens = stages[s];
      state.piped = s < stages.length - 1;
      if (!tokens.length) return "shell: syntax error near '|'";
      const [cmd, ...args] = tokens;
      if (cmd.startsWith("./") || cmd.startsWith("/")) {
        const node = lookup(state, resolve(state, cmd));
        if (!node) { data = cmd + ": No such file or directory"; continue; }
        if (node.type !== "f") { data = cmd + ": Is a directory"; continue; }
        if (!(parseInt((node.mode || "644")[0], 8) & 1)) { data = "bash: " + cmd + ": Permission denied"; continue; }
        data = node.content.split("\n").filter((l) => l.startsWith("echo ")).map((l) => l.slice(5)).join("\n");
        continue;
      }
      if (cmd === "clear") return "\u0000clear";
      if (!commands[cmd]) { data = "bash: " + cmd + ": command not found (type help)"; continue; }
      data = commands[cmd](args, data, state);
    }
    return data == null ? "" : data;
  }

  const machines = { haystack: buildHaystack, binaries: buildBinaries, log: buildLog };

  const api = { run, machines, lookup, resolve };
  global.Shell = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
