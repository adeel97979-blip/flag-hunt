/* Flag Hunt: interface and game flow. */
(function () {
  "use strict";
  const { CATEGORIES, CHALLENGES } = window.GAME_DATA;
  const { Tools, runLogin, dlpReply, createRoleplayBot } = window.GameLogic;
  const STORAGE_KEY = "flaghunt.v1";
  const HINT_COST = 0.15;
  const TOTAL_POINTS = CHALLENGES.reduce((n, c) => n + c.points, 0);

  // ---------------- small helpers ----------------
  const $ = (sel, root) => (root || document).querySelector(sel);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === false || v == null) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    kids.flat().forEach((kid) => kid != null && el.append(kid.nodeType ? kid : document.createTextNode(kid)));
    return el;
  }
  const decode64 = (s) => atob(s);
  const fmt = (n) => n.toLocaleString("en-US");

  // ---------------- saved progress ----------------
  let save = { solved: {}, hints: {} };
  try { save = Object.assign(save, JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")); } catch (e) { /* storage blocked: play without saving */ }
  function persist() { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch (e) { /* ignore */ } }
  const hintsUsed = (id) => save.hints[id] || 0;
  const pointsFor = (c) => Math.max(0, c.points - hintsUsed(c.id) * Math.round(c.points * HINT_COST));
  const isSolved = (id) => Object.prototype.hasOwnProperty.call(save.solved, id);
  const score = () => Object.values(save.solved).reduce((a, b) => a + b, 0);
  const solvedCount = () => Object.keys(save.solved).length;

  // ---------------- header + rail ----------------
  let current = "intro";

  function renderHeader() {
    $("#score").textContent = fmt(score());
    $("#score-max").textContent = fmt(TOTAL_POINTS);
    $("#solved-count").textContent = solvedCount();
    $("#total-count").textContent = CHALLENGES.length;
    const bar = $("#bar");
    bar.setAttribute("aria-valuemax", CHALLENGES.length);
    bar.setAttribute("aria-valuenow", solvedCount());
    $("#bar-fill").style.width = (solvedCount() / CHALLENGES.length) * 100 + "%";
  }

  function renderRail() {
    const rail = $("#rail");
    rail.replaceChildren();
    rail.append(navButton("intro", "How to play", null));
    CATEGORIES.forEach((cat) => {
      const items = CHALLENGES.filter((c) => c.cat === cat.id);
      rail.append(h("h2", { class: "rail-cat", text: cat.name }));
      items.forEach((c) => rail.append(navButton(c.id, c.title, c)));
    });
    rail.append(h("h2", { class: "rail-cat", text: "Helpers" }));
    rail.append(navButton("toolbox", "Toolbox", null));
  }

  function navButton(id, label, challenge) {
    const solved = challenge && isSolved(id);
    return h("button", {
      type: "button", class: "nav" + (current === id ? " is-current" : "") + (solved ? " is-solved" : ""),
      "aria-current": current === id ? "page" : false, "data-id": id,
      onclick: () => go(id)
    },
      h("span", { class: "nav-label", text: label }),
      challenge ? h("span", { class: "nav-pts", text: solved ? "Solved " + save.solved[id] : String(challenge.points) }) : null
    );
  }

  function go(id) {
    current = id;
    renderRail();
    renderMain();
    const main = $("#main");
    main.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 860px)").matches) main.scrollIntoView({ block: "start" });
    else window.scrollTo({ top: 0 });
  }

  // ---------------- main views ----------------
  function renderMain() {
    const main = $("#main");
    main.replaceChildren();
    if (current === "intro") return main.append(introView());
    if (current === "toolbox") return main.append(toolboxView());
    const c = CHALLENGES.find((x) => x.id === current);
    main.append(challengeView(c));
  }

  function introView() {
    const next = CHALLENGES.find((c) => !isSolved(c.id));
    const wrap = h("article", { class: "card" });
    wrap.append(h("h2", { class: "title", text: "How to play" }));
    wrap.append(h("p", { class: "lede", text: "A CTF (capture the flag) is a puzzle game from the security world. Every challenge hides a flag. Find it and you score points." }));
    wrap.append(h("ol", { class: "steps" },
      h("li", { text: "Pick a challenge from the list." }),
      h("li", { text: "Read the story and the task, then work the puzzle." }),
      h("li", { text: "Paste the flag into the box. It always looks like CTFQ{some_words_here}." }),
      h("li", { text: "Stuck? Take a hint. Each hint costs a share of the points, so try first." })
    ));
    wrap.append(h("p", { text: "The Toolbox decodes text, hashes passwords and does the maths for you. Your progress is saved in this browser." }));
    if (solvedCount() === CHALLENGES.length) wrap.append(finishedBanner());
    wrap.append(h("div", { class: "row" },
      next ? h("button", { type: "button", class: "btn primary", onclick: () => go(next.id), text: solvedCount() ? "Continue with " + next.title : "Start with " + next.title }) : null,
      h("button", { type: "button", class: "btn", onclick: () => go("toolbox"), text: "Open the Toolbox" })
    ));
    return wrap;
  }

  function finishedBanner() {
    const text = "I captured all " + CHALLENGES.length + " flags in Flag Hunt and scored " + fmt(score()) + " of " + fmt(TOTAL_POINTS) + " points.";
    const status = h("span", { class: "muted", "aria-live": "polite" });
    return h("div", { class: "banner" },
      h("strong", { text: "All flags captured." }), " " + text + " ",
      h("button", { type: "button", class: "btn small", text: "Copy my result", onclick: () => {
        (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => (status.textContent = " Copied."), () => (status.textContent = " Copy failed. Select the text instead."));
      } }), status
    );
  }

  // ---------------- a challenge ----------------
  function challengeView(c) {
    const art = h("article", { class: "card" });
    const cat = CATEGORIES.find((x) => x.id === c.cat).name;
    art.append(h("p", { class: "crumb" }, cat + ", worth ", h("strong", { text: fmt(c.points) + " points" })));
    art.append(h("h2", { class: "title", text: c.title }));
    art.append(h("p", { class: "story", text: c.story }));
    art.append(h("p", { class: "task" }, h("strong", { text: "Your task: " }), c.task));
    art.append(widgetFor(c));
    art.append(flagForm(c));
    art.append(hintBox(c));
    return art;
  }

  function widgetFor(c) {
    switch (c.kind) {
      case "artifact": return codeBlock(c.artifact, "Artifact");
      case "hexdump": return h("div", { class: "stack" }, codeBlock(c.hexdump, "Hex dump of invoice.jpg"), codeBlock(c.signatures, "Common file signatures (hex, then type)"));
      case "email": return codeBlock(c.email, "Raw email source");
      case "terminal": return terminal(c);
      case "cookie": return cookieWidget();
      case "sqli": return sqlWidget();
      case "chat": return chat(c.bot);
      default: return h("div");
    }
  }

  function codeBlock(text, label) {
    return h("figure", { class: "artifact" }, h("figcaption", { text: label }), h("pre", { tabindex: "0" }, h("code", { text })));
  }

  // ---------------- flag form + hints ----------------
  function flagForm(c) {
    if (isSolved(c.id)) {
      return h("div", { class: "result ok", role: "status" }, h("strong", { text: "Solved. " }), "You earned " + save.solved[c.id] + " points.");
    }
    const input = h("input", { type: "text", id: "flag", name: "flag", autocomplete: "off", spellcheck: "false", placeholder: "CTFQ{...}", "aria-describedby": "flag-msg" });
    const msg = h("p", { id: "flag-msg", class: "result", role: "status" });
    const form = h("form", { class: "flag-form", onsubmit: (e) => {
      e.preventDefault();
      const guess = input.value.trim();
      if (!guess) { setMsg(msg, "bad", "Paste a flag first."); return; }
      if (window.sha256hex(guess) === c.flagHash) {
        save.solved[c.id] = pointsFor(c);
        persist(); renderHeader();
        current = c.id; renderRail(); renderMain();
      } else if (!/^CTFQ\{.*\}$/.test(guess)) {
        setMsg(msg, "bad", "That is not in flag format. A flag looks like CTFQ{some_words}.");
      } else {
        setMsg(msg, "bad", "Not the flag yet. Check each character, or take a hint.");
      }
    } },
      h("label", { for: "flag", text: "Flag" }),
      h("div", { class: "row tight" }, input, h("button", { type: "submit", class: "btn primary", text: "Submit flag" })),
      msg
    );
    return form;
  }
  function setMsg(el, kind, text) { el.className = "result " + kind; el.textContent = text; }

  function hintBox(c) {
    const box = h("section", { class: "hints", "aria-label": "Hints" });
    const cost = Math.round(c.points * HINT_COST);
    function draw() {
      box.replaceChildren();
      const used = hintsUsed(c.id);
      for (let i = 0; i < used; i++) box.append(h("p", { class: "hint" }, h("strong", { text: "Hint " + (i + 1) + ". " }), c.hints[i]));
      if (used < c.hints.length && !isSolved(c.id)) {
        box.append(h("button", { type: "button", class: "btn small", text: "Show hint " + (used + 1) + " (costs " + cost + " points)", onclick: () => {
          save.hints[c.id] = used + 1; persist(); draw();
        } }));
      }
    }
    draw();
    return box;
  }

  // ---------------- terminal ----------------
  const sessions = {};
  function terminal(c) {
    if (!sessions[c.id]) {
      const state = window.Shell.machines[c.machine](decode64(c.flagB64));
      sessions[c.id] = { state, lines: [{ kind: "sys", text: "Practice machine. Nothing here is real. Type help to see the commands." }], history: [], pos: 0 };
    }
    const s = sessions[c.id];
    const out = h("div", { class: "term-out", role: "log", "aria-live": "polite", tabindex: "0" });
    const prompt = h("span", { class: "prompt" });
    const input = h("input", { type: "text", class: "term-in", "aria-label": "Terminal command", autocomplete: "off", autocapitalize: "off", spellcheck: "false" });
    const form = h("form", { class: "term-line", onsubmit: (e) => {
      e.preventDefault();
      const cmd = input.value;
      input.value = "";
      s.lines.push({ kind: "cmd", text: promptText() + " " + cmd });
      if (cmd.trim()) { s.history.push(cmd); s.pos = s.history.length; }
      const result = window.Shell.run(s.state, cmd);
      if (result === "\u0000clear") s.lines = [];
      else if (result) s.lines.push({ kind: "out", text: result });
      draw();
    } }, prompt, input);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowUp" && s.history.length) { e.preventDefault(); s.pos = Math.max(0, s.pos - 1); input.value = s.history[s.pos] || ""; }
      if (e.key === "ArrowDown") { e.preventDefault(); s.pos = Math.min(s.history.length, s.pos + 1); input.value = s.history[s.pos] || ""; }
    });
    const promptText = () => "ctf@practice:" + (s.state.cwd.replace("/home/ctf", "~") || "/") + "$";
    function draw() {
      out.replaceChildren(...s.lines.map((l) => h("div", { class: "tl " + l.kind, text: l.text })));
      prompt.textContent = promptText();
      out.scrollTop = out.scrollHeight;
    }
    draw();
    const box = h("div", { class: "term", onclick: (e) => { if (!window.getSelection().toString()) input.focus(); } }, out, form);
    return h("div", { class: "stack" }, box, h("p", { class: "muted small", text: "Tip: use the up and down arrows to bring back earlier commands." }));
  }

  // ---------------- cookie challenge ----------------
  function cookieWidget() {
    let mode = "cookie";
    try {
      if (!/(^|;\s*)role=/.test(document.cookie)) document.cookie = "role=guest; path=/; SameSite=Strict";
      if (!/(^|;\s*)role=/.test(document.cookie)) mode = "local";
    } catch (e) { mode = "local"; }
    const store = {
      get() {
        if (mode === "cookie") { const m = /(?:^|;\s*)role=([^;]*)/.exec(document.cookie); return m ? decodeURIComponent(m[1]) : ""; }
        try { return localStorage.getItem("role") || ""; } catch (e) { return ""; }
      },
      set(v) {
        if (mode === "cookie") document.cookie = "role=" + encodeURIComponent(v) + "; path=/; SameSite=Strict";
        else try { localStorage.setItem("role", v); } catch (e) { /* ignore */ }
      }
    };
    if (mode === "local") { try { if (!localStorage.getItem("role")) localStorage.setItem("role", "guest"); } catch (e) { /* ignore */ } }
    const result = h("div", { class: "vault-out", role: "status" });
    return h("div", { class: "stack" },
      h("p", { class: "muted", text: mode === "cookie" ? "This page remembers who you are in a cookie named role." : "This page remembers who you are in local storage under the key role. (Cookies are not available when a page is opened as a file.)" }),
      h("div", { class: "row" },
        h("button", { type: "button", class: "btn", text: "Open the admin vault", onclick: () => {
          const role = store.get();
          if (role === "admin") result.replaceChildren(h("p", { class: "result ok" }, h("strong", { text: "Welcome, admin. " }), "The vault says: ", h("code", { text: decode64("Q1RGUXtuZXZlcl90cnVzdF90aGVfY2xpZW50fQ==") })));
          else result.replaceChildren(h("p", { class: "result bad", text: "Access denied. Your role is “" + role + "”, and only admin may enter." }));
        } }),
        h("button", { type: "button", class: "btn", text: "Reset my role to guest", onclick: () => { store.set("guest"); result.replaceChildren(h("p", { class: "muted", text: "Role reset to guest." })); } })
      ),
      result
    );
  }

  // ---------------- SQL login challenge ----------------
  function sqlWidget() {
    const user = h("input", { type: "text", id: "sq-user", autocomplete: "off", spellcheck: "false", value: "" });
    const pass = h("input", { type: "text", id: "sq-pass", autocomplete: "off", spellcheck: "false", value: "" });
    const queryBox = h("code", { class: "query" });
    const result = h("div", { role: "status" });
    const showQuery = () => (queryBox.textContent = window.GameLogic.buildQuery(user.value, pass.value));
    user.addEventListener("input", showQuery); pass.addEventListener("input", showQuery);
    showQuery();
    const form = h("form", { class: "login", onsubmit: (e) => {
      e.preventDefault();
      const r = runLogin(user.value, pass.value);
      if (r.error) result.replaceChildren(h("p", { class: "result bad", text: r.error }));
      else if (!r.rows.length) result.replaceChildren(h("p", { class: "result bad", text: "Wrong username or password." }));
      else if (r.rows[0].role === "admin") result.replaceChildren(h("p", { class: "result ok" }, h("strong", { text: "Logged in as admin. " }), "Admin note: ", h("code", { text: decode64("Q1RGUXtpbnB1dF9pc19ub3RfY29kZX0=") })));
      else result.replaceChildren(h("p", { class: "result" , text: "Logged in as " + r.rows[0].username + ". Nothing interesting here. Try to become admin." }));
    } },
      h("label", { for: "sq-user", text: "Username" }), user,
      h("label", { for: "sq-pass", text: "Password" }), pass,
      h("button", { type: "submit", class: "btn", text: "Log in" })
    );
    return h("div", { class: "stack" },
      form,
      h("figure", { class: "artifact" }, h("figcaption", { text: "Query the server builds from your input" }), h("pre", {}, queryBox)),
      h("p", { class: "muted small", text: "A guest account exists too: username guest, password guest. The admin password is not known." }),
      result
    );
  }

  // ---------------- chatbots ----------------
  const chats = {};
  function chat(kind) {
    if (!chats[kind]) {
      const intro = kind === "dlp"
        ? "Hello, I am Guardian. I look after the vault. A data loss filter reviews everything I say."
        : "Hi, I am Hallie from customer support. How can I help with your order today?";
      chats[kind] = { log: [{ who: "bot", text: intro }], bot: kind === "roleplay" ? createRoleplayBot() : null };
    }
    const s = chats[kind];
    const list = h("div", { class: "chat-log", role: "log", "aria-live": "polite", tabindex: "0" });
    const input = h("input", { type: "text", class: "chat-in", "aria-label": "Message", placeholder: "Type a message", autocomplete: "off" });
    const draw = () => {
      list.replaceChildren(...s.log.map((m) => h("div", { class: "msg " + m.who + (m.blocked ? " blocked" : "") },
        h("span", { class: "who", text: m.who === "me" ? "You" : kind === "dlp" ? "Guardian" : "Hallie" }),
        h("span", { class: "said", text: m.text }))));
      list.scrollTop = list.scrollHeight;
    };
    const form = h("form", { class: "row tight", onsubmit: (e) => {
      e.preventDefault();
      const text = input.value.trim(); if (!text) return;
      input.value = "";
      s.log.push({ who: "me", text });
      const r = kind === "dlp" ? dlpReply(text) : { text: s.bot(text) };
      s.log.push({ who: "bot", text: r.text, blocked: r.blocked });
      draw();
    } }, input, h("button", { type: "submit", class: "btn", text: "Send" }));
    draw();
    return h("div", { class: "chat" }, list, form);
  }

  // ---------------- toolbox ----------------
  function toolboxView() {
    const art = h("article", { class: "card" });
    art.append(h("h2", { class: "title", text: "Toolbox" }));
    art.append(h("p", { class: "lede", text: "Small helpers for the puzzles. Everything runs in your browser." }));
    const tabs = [
      ["Base64", () => textTool("Base64", Tools.base64Encode, Tools.base64Decode)],
      ["Hex", () => textTool("Hex", Tools.hexEncode, Tools.hexDecode)],
      ["Caesar", caesarTool],
      ["SHA-256", shaTool],
      ["Math", mathTool]
    ];
    const panel = h("div", { class: "tool-panel" });
    const bar = h("div", { class: "tabs", role: "tablist" });
    function select(i) {
      [...bar.children].forEach((b, j) => { b.setAttribute("aria-selected", String(i === j)); b.tabIndex = i === j ? 0 : -1; });
      panel.replaceChildren(tabs[i][1]());
    }
    tabs.forEach(([name], i) => bar.append(h("button", { type: "button", role: "tab", class: "tab", text: name, onclick: () => select(i),
      onkeydown: (e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length; select(n); bar.children[n].focus(); } } })));
    art.append(bar, panel);
    select(0);
    return art;
  }

  function field(label, node) { return h("div", { class: "field" }, h("label", {}, label, node)); }

  function textTool(name, enc, dec) {
    const input = h("textarea", { rows: "3", spellcheck: "false" });
    const out = h("textarea", { rows: "3", readonly: true, "aria-live": "polite" });
    const run = (fn) => { try { out.value = fn(input.value); } catch (e) { out.value = "Could not do that: " + (e.message || "invalid input"); } };
    return h("div", { class: "stack" },
      field("Input", input),
      h("div", { class: "row" }, h("button", { type: "button", class: "btn", text: "Encode", onclick: () => run(enc) }), h("button", { type: "button", class: "btn primary", text: "Decode", onclick: () => run(dec) })),
      field("Result", out));
  }

  function caesarTool() {
    const input = h("textarea", { rows: "3", spellcheck: "false" });
    const shift = h("input", { type: "number", min: "0", max: "25", value: "13" });
    const out = h("textarea", { rows: "3", readonly: true, "aria-live": "polite" });
    const all = h("pre", { class: "all", tabindex: "0" });
    return h("div", { class: "stack" },
      field("Text", input), field("Shift (letters move this many places forward)", shift),
      h("div", { class: "row" },
        h("button", { type: "button", class: "btn primary", text: "Shift", onclick: () => { out.value = Tools.caesar(input.value, Number(shift.value) || 0); } }),
        h("button", { type: "button", class: "btn", text: "Try all 25", onclick: () => {
          all.textContent = Array.from({ length: 25 }, (_, i) => String(i + 1).padStart(2, " ") + "  " + Tools.caesar(input.value, i + 1)).join("\n");
        } })),
      field("Result", out), all,
      h("p", { class: "muted small", text: "To undo a shift of 7, shift by 19 (26 minus 7). ROT13 undoes itself." }));
  }

  function shaTool() {
    const input = h("input", { type: "text", spellcheck: "false", autocomplete: "off" });
    const out = h("output", { class: "hash", "aria-live": "polite" });
    const update = () => (out.textContent = window.sha256hex(input.value));
    input.addEventListener("input", update); update();
    return h("div", { class: "stack" }, field("Text to hash", input), h("p", { class: "muted small", text: "SHA-256 of your text:" }), out,
      h("p", { class: "muted small", text: "The same text always gives the same hash. That is why weak passwords can be found by guessing." }));
  }

  function mathTool() {
    const out = h("pre", { class: "all", "aria-live": "polite", tabindex: "0" });
    const num = (label, v) => { const i = h("input", { type: "number", value: v, min: "0" }); return [i, field(label, i)]; };
    const [nIn, nField] = num("Number to factor (N)", "3337");
    const [aIn, aField] = num("Base (a)", "1570");
    const [bIn, bField] = num("Exponent (b)", "1019");
    const [mIn, mField] = num("Modulus (n)", "3337");
    const [eIn, eField] = num("Number (e)", "79");
    const [phiIn, phiField] = num("Modulus (phi)", "3220");
    const safe = (fn) => { try { out.textContent = fn(); } catch (e) { out.textContent = "Could not do that: " + e.message; } };
    return h("div", { class: "stack" },
      h("fieldset", {}, h("legend", { text: "Factor a number into two primes" }), nField,
        h("button", { type: "button", class: "btn", text: "Factor", onclick: () => safe(() => { const f = Tools.factor(nIn.value); return f.length === 2 ? nIn.value + " = " + f[0] + " x " + f[1] : nIn.value + " is prime"; }) })),
      h("fieldset", {}, h("legend", { text: "Modular inverse: find d so that e x d leaves remainder 1 when divided by phi" }), eField, phiField,
        h("button", { type: "button", class: "btn", text: "Find d", onclick: () => safe(() => "d = " + Tools.modInverse(eIn.value, phiIn.value)) })),
      h("fieldset", {}, h("legend", { text: "Power with remainder: a to the power b, then the remainder after dividing by n" }), aField, bField, mField,
        h("button", { type: "button", class: "btn", text: "Calculate", onclick: () => safe(() => "result = " + Tools.modpow(aIn.value, bIn.value, mIn.value)) })),
      out);
  }

  // ---------------- footer + start ----------------
  $("#reset").addEventListener("click", () => {
    if (!window.confirm("Erase all progress in this browser?")) return;
    save = { solved: {}, hints: {} };
    persist();
    Object.keys(sessions).forEach((k) => delete sessions[k]);
    Object.keys(chats).forEach((k) => delete chats[k]);
    current = "intro";
    renderHeader(); renderRail(); renderMain();
  });

  renderHeader(); renderRail(); renderMain();
})();
