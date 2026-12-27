# Setup (for the project owner)

## Accounts

| Service | Needed for | When |
| :-- | :-- | :-- |
| GitHub organization (free plan) | Owns the public `jamlong` repository: code, issues, CI, website, releases | Now, before the first push |
| Domain `jamlong.app` | Address for app and docs | Register now; connect it in milestone 1.6 |
| npm organization `jamlong` | Reserves the `@jamlong/` package scope | Before publishing any package |
| Code signing for Windows; Apple Developer account for macOS | Installing the desktop app without warnings | Phase 5 |

The app has no server, so there is no database, cloud hosting or paid API to set up.

## How we work

Claude Code runs in the **Claude desktop app** (Code tab), in a session inside **WSL 2 (Ubuntu)**, signed in with a paid Claude plan. The app gives visual review; WSL gives the Linux tools the browser build needs. Guide: https://code.claude.com/docs/en/desktop-wsl

Plugins do not load in WSL sessions of the desktop app. From milestone 1.4, use Claude Code in the Ubuntu terminal for sessions where Claude should click through the app (see "Terminal sessions"). Both use the same folder and the same plan limits. Commit before switching, and do not let two sessions edit the folder at once.

## One-time setup

1. **WSL.** In PowerShell as administrator: `wsl --install`. Restart, open Ubuntu, create a user.
2. **Basic tools**, in Ubuntu:
   ```bash
   sudo apt update && sudo apt install -y build-essential git gh curl unzip pkg-config libssl-dev
   ```
3. **Rust:**
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   # close and reopen Ubuntu, then:
   rustup target add wasm32-unknown-unknown
   rustup component add rust-analyzer clippy rustfmt
   ```
4. **Node.js and pnpm:**
   ```bash
   curl -fsSL https://fnm.vercel.app/install | bash
   # close and reopen Ubuntu, then:
   fnm install --lts
   npm install -g pnpm
   ```
5. **Project folder**, in the Linux file system (not under `/mnt/c`, which is slow and breaks file watching):
   ```bash
   mkdir -p ~/code/jamlong && cd ~/code/jamlong
   # change USER to your Windows user name
   unzip /mnt/c/Users/USER/Downloads/jamlong-plan.zip
   ```
6. **GitHub:**
   ```bash
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   gh auth login
   git init -b main && git add . && git commit -m "Add project plan"
   # change ORG to your GitHub organization name
   gh repo create ORG/jamlong --public --source=. --push
   ```
   Create the organization first at https://github.com/account/organizations/new. The name `jamlong` itself belongs to another GitHub user.
7. **Desktop app.** Open the Code tab and start a session. In **Runs on > Other machines**, pick Ubuntu. Choose `/home/<you>/code/jamlong` and trust it.
8. **Check the tools from inside that session.** Ask Claude to run `cargo --version`, `node --version`, `pnpm --version` and `gh auth status`. If one is missing there but works in the Ubuntu terminal, its PATH line is only set for interactive shells: add it to `~/.profile` and start a new session.

9. **Project tools**, in the project folder:
   ```bash
   pnpm install
   pnpm bootstrap
   pnpm --filter @jamlong/studio exec playwright install --with-deps chromium
   ```
   The last command installs the browser for `pnpm test:e2e` and asks for your Ubuntu password. From milestone 0.2, also run `pnpm fetch:wasi-sdk`.

Open the running app in your normal Windows browser at the `localhost` address that `pnpm dev` prints. The Windows desktop build comes from CI, or from a native Windows checkout.

## Each milestone

1. Start a new session and paste:
   > Read CLAUDE.md and docs/ROADMAP.md, then plan the current milestone and show me the tasks before coding.
2. Approve the plan. Let Claude build it.
3. Ask Claude to prove every "Done when" check passes, with the command output.
4. Review the changes, commit, push, and wait for CI to pass.
5. Update "Current milestone" in `docs/ROADMAP.md`.

For the first session, add "Read docs/SETUP.md and check that my tools are installed" to the prompt.

## Terminal sessions (from milestone 1.4)

Install Claude Code in Ubuntu with `curl -fsSL https://claude.ai/install.sh | bash`, then run `claude` in the project folder and log in with the same account. Install plugins with `/plugin install <name>@claude-plugins-official`:

| Plugin | Why |
| :-- | :-- |
| `playwright` | Opens the app, clicks through it and takes screenshots |
| `rust-analyzer-lsp` | Finds type errors and references in Rust |
| `typescript-lsp` | The same for TypeScript. Needs `npm i -g typescript-language-server typescript` |
| `context7` | Current documentation for fast-moving libraries |
| `chrome-devtools-mcp` | Performance traces; turn on only while profiling |

Turn off plugins this project does not use, for this repository only. Each one takes up context.

In desktop sessions without plugins, `pnpm check` and `pnpm test:e2e` cover the same ground: compiler errors and browser tests.

## Connecting jamlong.app (milestone 1.6)

Do these in order; adding DNS records before GitHub knows the domain could let someone else claim it.

1. In the organization's settings, verify the domain for Pages.
2. In the repository: **Settings > Pages > Custom domain**, enter `jamlong.app`.
3. At the domain provider, add the apex records GitHub lists, plus `www` as a CNAME to `ORG.github.io`.
4. When GitHub offers it (up to 24 hours), turn on **Enforce HTTPS**.

## Project skills

Write these in `.claude/skills/` after the pattern exists in code, so they describe what works:

| Skill | Write it after | Covers |
| :-- | :-- | :-- |
| `add-block` | 1.4 | Spec, kernel, golden and theory tests, reference page, example |
| `add-lesson` | 1.6 | Lesson data, completion checks, automated run, web version |
| `close-milestone` | 0.5 | Run every "Done when" check, benchmarks, docs checks, update the roadmap |
