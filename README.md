# Flag Hunt

A beginner capture-the-flag (CTF) game that runs entirely in your browser. Sixteen challenges teach the same skills as a real CTF workshop: decoding, the Linux command line, digital forensics, cryptography, web weaknesses and AI security. Nothing to install, no server, no real system is ever touched.

**Play it:** `https://<your-username>.github.io/flag-hunt/` (see [Publishing](#publishing-on-github-pages))

## What you can do in the game

| Category | Challenges | Skills practised |
|----------|:----------:|------------------|
| Encoding | 5 | Base64, hexadecimal, ROT13, Caesar shifts |
| Linux | 3 | `grep`, `find`, permissions, `sed`, `head`, `tail`, pipes (in a simulated terminal) |
| Forensics | 2 | File signatures, email headers |
| Cryptography | 2 | Cracking a weak hash, breaking tiny RSA |
| Web | 2 | Editing a cookie, SQL injection |
| AI security | 2 | Bypassing a data-loss filter, roleplay jailbreak |

There is also a built-in **Toolbox** (Base64, hex, Caesar with "try all 25", SHA-256, and a small maths helper for RSA), a hint system that costs points, a live score, and progress that is saved in your browser.

Flags look like `CTFQ{some_words}`.

## Run it locally

No build step. Either open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000      # then visit http://localhost:8000
```

Run the checks (Node 16 or newer, no packages needed):

```bash
node tests/check.js
```

## Project layout

```
.
├── index.html          page shell
├── css/style.css       look and feel (light and dark mode)
├── js/
│   ├── data.js         challenge text, hints and flag hashes
│   ├── logic.js        toolbox maths, SQL login simulation, chatbots
│   ├── shell.js        simulated Linux shell and practice machines
│   ├── sha256.js       small SHA-256 used to check flags
│   └── app.js          interface and game flow
├── tests/check.js      checks that every challenge is solvable
├── SOLUTIONS.md        spoilers: how to solve each challenge
└── LICENSE
```

## How it works

- **Flags are never stored in plain text** in the challenge list. The game hashes what you type with SHA-256 and compares it with the stored hash. This stops accidental spoilers, but a browser game can always be inspected by someone determined, which is exactly the lesson of the web challenges.
- **The terminal is simulated.** `shell.js` implements a handful of commands over an in-memory file tree, including pipes. It cannot reach your computer.
- **The SQL login is simulated.** `logic.js` builds the same vulnerable query a careless website would, then evaluates its `WHERE` condition with a small parser, so real injection payloads behave realistically.
- **The chatbots are rule-based**, not real AI. They are built to fail in the same ways real assistants do.

## Add your own challenge

1. Compute the SHA-256 of your flag: `printf '%s' 'CTFQ{my_flag}' | sha256sum`
2. Add an entry to `CHALLENGES` in `js/data.js` (use `kind: "artifact"` for a simple puzzle).
3. Add the answer to `tests/check.js` and run `node tests/check.js`.

## Publishing on GitHub Pages

1. Push this folder to a new repository named `flag-hunt`.
2. On GitHub open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
4. After a minute the game is live at the address shown on that page.

## Ethics

Practise security skills only on systems you own or have written permission to test.

## License

[MIT](LICENSE)
