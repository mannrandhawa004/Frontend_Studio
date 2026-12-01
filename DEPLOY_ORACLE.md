# Deploying Tessera on Oracle Cloud (Always Free)

A complete, copy-paste guide to running this project on an Oracle Cloud **Always Free** ARM VM, with HTTPS, a real domain, persistent storage, and automatic restarts.

**Result:** `https://tessera-demo.duckdns.org` serves the Next.js site, the Express API, and all template previews — permanently free (within Oracle's Always Free limits).

---

## Contents

1. [What you're building](#1-what-youre-building)
2. [Before you start](#2-before-you-start)
3. [Step 1 — Create the Oracle Cloud account](#step-1--create-the-oracle-cloud-account)
4. [Step 2 — Create the free VM](#step-2--create-the-free-vm)
5. [Step 3 — Open ports 80 and 443](#step-3--open-ports-80-and-443)
6. [Step 4 — Connect over SSH](#step-4--connect-over-ssh)
7. [Step 5 — Install the software](#step-5--install-the-software)
8. [Step 6 — Get the code onto the server](#step-6--get-the-code-onto-the-server)
9. [Step 7 — Configure secrets and environment](#step-7--configure-secrets-and-environment)
10. [Step 8 — Build the apps](#step-8--build-the-apps)
11. [Step 9 — Run the apps with systemd](#step-9--run-the-apps-with-systemd)
12. [Step 10 — Domain and HTTPS with Caddy](#step-10--domain-and-https-with-caddy)
13. [Step 11 — Verify everything works](#step-11--verify-everything-works)
14. [Step 12 — Deploying updates](#step-12--deploying-updates)
15. [Step 13 — Backups and idle-reclaim protection](#step-13--backups-and-idle-reclaim-protection)
16. [Security checklist](#security-checklist)
17. [Troubleshooting](#troubleshooting)
18. [Cost safety](#cost-safety)
19. [Command cheat sheet](#command-cheat-sheet)

---

## 1. What you're building

```
                    Internet
                       │
                       ▼
            ┌──────────────────────┐
            │  Caddy (ports 80/443)│  automatic HTTPS
            └──────────┬───────────┘
                       │
        ┌──────────────┼─────────────────┐
        │              │                 │
        ▼              ▼                 ▼
  /api/*  ──────► Express API (4000) ◄── /previews/*
                        │
                        ▼
              /home/ubuntu/tessera/storage
              (templates, previews, thumbnails,
               newsletter.json, studio-data.json)
        │
        ▼
  everything else ──► Next.js (3000)
```

| Piece | Where | Port |
|---|---|---|
| Next.js frontend (`apps/web`) | Oracle VM | 3000 (bound to `127.0.0.1`) |
| Express API (`services/api`) | Oracle VM | 4000 (not exposed publicly) |
| Caddy reverse proxy + TLS | Oracle VM | 80 / 443 |
| Files / uploads / previews | `~/tessera/storage` | — |

### Why this host

Oracle **Always Free** gives you, permanently:

- **2 ARM OCPUs + 12 GB RAM** (one `VM.Standard.A1.Flex` VM)
- **200 GB** block storage
- **10 TB/month** outbound traffic
- No 12-month expiry, no sleep, no cold starts

That's far more than this app needs, and it can run `npm` template builds and headless Chrome (thumbnails) without the 512 MB limits of free PaaS plans.

### Important repo facts this guide relies on

- The API **must** run as a long-lived Node process with a writable disk. It can't run on Vercel/serverless.
- `storage/` is committed to git, so your existing 31 MB of templates and previews come along with `git clone`.
- The web app bakes `NEXT_PUBLIC_API_URL` in **at build time**, so it must be set before `next build`.
- `services/api` now has a `tsconfig.json` and builds to `services/api/dist/server.js` (needed for `npm start`).
- Admin login defaults to `admin` / `studio`. **You must override the password in Step 7.**

---

## 2. Before you start

You need:

- [ ] An Oracle Cloud account (free signup, card for verification)
- [ ] Your code pushed to GitHub (`https://github.com/mannrandhawa004/Frontend_Studio.git` by default)
- [ ] A terminal on your PC (PowerShell is fine)
- [ ] ~45–60 minutes

Windows note: commands marked **PowerShell** run on your PC. Everything else runs on the server over SSH.

### Push the latest code (PowerShell, on your PC)

The deployment builds from git, so commit your local changes first:

```powershell
cd C:\Users\hp\Desktop\frontend-studio
git add -A
git commit -m "Prepare production deployment"
git push origin main
```

> If the repo is private, see [Private repos](#private-repos) in Step 6.

---

## Step 1 — Create the Oracle Cloud account

1. Go to <https://signup.oraclecloud.com>.
2. Use a real email and your country.
3. **Choose your Home Region carefully** — you cannot change it later, and Always Free resources only work there. Pick the region closest to your users (e.g. `India South (Hyderabad)`, `US East (Ashburn)`, `Germany Central (Frankfurt)`).
4. Verify your email and phone.
5. Add a **credit/debit card** for identity verification. It is **not charged** unless you upgrade to Pay As You Go. A small temporary hold may appear and is released.
6. Wait for the account to be provisioned (usually a few minutes).

> You also get **$300 of trial credit for 30 days**. You do **not** need it. Stay on Always Free shapes.

**Common signup problems:** some cards/countries are rejected; try a different card or contact Oracle support. One account per person.

---

## Step 2 — Create the free VM

In the Oracle Cloud Console:

1. Open the hamburger menu → **Compute → Instances → Create instance**.
2. **Name:** `tessera`
3. **Image and shape:**
   - Click **Edit** next to Image → choose **Ubuntu** → **Ubuntu 24.04** (22.04 is also fine). It must say *Always Free eligible*.
   - Click **Edit** next to Shape → **Ampere** → **VM.Standard.A1.Flex**
   - **Number of OCPUs:** `2`
   - **Amount of memory (GB):** `12`
4. **Networking:** leave “Create new virtual cloud network” selected (defaults are fine).
   - Make sure **Assign a public IPv4 address** is checked.
5. **SSH keys:** choose **Generate a key pair for me** → **Save private key**.
   - Save the file as `tessera.key` in `C:\Users\hp\.ssh\`.
   - You can also paste your own public key if you have one.
6. **Boot volume:** click **Show advanced options / Specify a custom boot volume size** and set **200 GB** (this uses your full free storage allowance; anything from 50 GB works).
7. Click **Create**.

Wait until the instance state is **Running** (1–3 minutes). Copy the **Public IP address** from the instance page.

### If you see “Out of host capacity”

This is common for the free ARM shape. It means the region temporarily has no A1 capacity. Try:

- a different **Availability Domain** (Edit the instance before creating, or create again),
- a different time of day (capacity frees up),
- retrying the create button a few times.

Do **not** switch to a paid shape.

### Optional: reserve a stable public IP

The default public IP is ephemeral. If you delete and recreate the instance, the IP changes and your DNS breaks. To avoid that:

**Networking → Reserved public IPs → Reserve public IP**, then assign it to the instance (or reserve before creating). Free while attached.

---

## Step 3 — Open ports 80 and 443

Oracle blocks web traffic in **two** places. You must open both.

### 3a. Cloud firewall (VCN security list)

1. Console → **Networking → Virtual Cloud Networks**.
2. Open your VCN → **Security Lists → Default Security List**.
3. **Add Ingress Rules** twice:

| Stateless | Source Type | Source CIDR | IP Protocol | Destination Port Range |
|---|---|---|---|---|
| No | CIDR | `0.0.0.0/0` | TCP | `80` |
| No | CIDR | `0.0.0.0/0` | TCP | `443` |

(SSH on port 22 is already allowed.)

### 3b. OS firewall (on the VM, after SSH — you can do this in Step 5)

Oracle's Ubuntu images usually filter traffic with `iptables`. After you log in:

```bash
# See current rules
sudo iptables -L INPUT -n --line-numbers
```

If `ufw` is active (`sudo ufw status` shows `active`):

```bash
sudo ufw allow 80,443/tcp
sudo ufw reload
```

Otherwise add the rules and persist them:

```bash
sudo iptables -I INPUT 1 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 1 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

> Oracle images usually end their INPUT chain with a `REJECT` rule, so the new rules must be inserted **above** it. If your chain is empty or shorter, `-I INPUT 1` still works.

If `netfilter-persistent` is missing:

```bash
sudo apt update && sudo apt install -y iptables-persistent
sudo netfilter-persistent save
```

---

## Step 4 — Connect over SSH

### Windows (PowerShell)

OpenSSH is built into Windows 10/11.

First fix the key permissions (Windows refuses insecure key files):

```powershell
icacls "$env:USERPROFILE\.ssh\tessera.key" /inheritance:r
icacls "$env:USERPROFILE\.ssh\tessera.key" /grant:r "$env:USERNAME:(R)"
```

Then connect (replace the IP):

```powershell
ssh -i "$env:USERPROFILE\.ssh\tessera.key" ubuntu@<PUBLIC_IP>
```

When asked `Are you sure you want to continue connecting?`, type `yes`.

### macOS / Linux

```bash
chmod 600 ~/.ssh/tessera.key
ssh -i ~/.ssh/tessera.key ubuntu@<PUBLIC_IP>
```

You should see the Ubuntu prompt:

```
ubuntu@tessera:~$
```

> If SSH times out, check that port 22 is allowed in the VCN security list.

---

## Step 5 — Install the software

Run these on the VM, in order. Copy the whole block at once if you prefer.

### 5a. System updates and basics

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ca-certificates build-essential python3 unzip
```

### 5b. Node.js 22 (LTS)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # should print v22.x
npm -v
```

> Next.js 15 needs Node 18.18+. Node 22 is recommended.

### 5c. Caddy (web server + automatic HTTPS)

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg
sudo chmod o+r /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
caddy version
```

### 5d. Chromium / Chrome (only needed for thumbnail screenshots)

Your existing thumbnails are already committed to git, so this is **optional**. Install it if you plan to upload new templates through `/admin` and want automatic thumbnail generation.

```bash
wget -q https://dl.google.com/linux/direct/google-chrome-stable_current_arm64.deb -O /tmp/chrome.deb
sudo apt install -y /tmp/chrome.deb
google-chrome --version
```

### 5e. Open ports at the OS level (if you didn't do it earlier)

Check whether `ufw` is active:

```bash
sudo ufw status
```

If it says `active`, run:

```bash
sudo ufw allow 80,443/tcp
sudo ufw reload
```

If it says `inactive`, run:

```bash
sudo iptables -L INPUT -n --line-numbers
sudo iptables -I INPUT 1 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 1 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save || (sudo apt install -y iptables-persistent && sudo netfilter-persistent save)
```

---

## Step 6 — Get the code onto the server

### Public repository

```bash
cd /home/ubuntu
git clone https://github.com/mannrandhawa004/Frontend_Studio.git tessera
cd tessera
```

### Private repos

Create a **fine-grained GitHub token** with read-only access to this repo, then:

```bash
cd /home/ubuntu
git clone https://<GITHUB_TOKEN>@github.com/mannrandhawa004/Frontend_Studio.git tessera
cd tessera
```

The token is stored in `.git/config`. Safer long-term alternative: add a **deploy key** (SSH key generated on the server) to the GitHub repo and clone with the SSH URL.

### No GitHub at all?

First create the destination folder:

```bash
mkdir -p /home/ubuntu/tessera
```

Then use `scp` from PowerShell, excluding build artifacts:

```powershell
scp -i "$env:USERPROFILE\.ssh\tessera.key" -r `
  C:\Users\hp\Desktop\frontend-studio\apps `
  C:\Users\hp\Desktop\frontend-studio\services `
  C:\Users\hp\Desktop\frontend-studio\storage `
  C:\Users\hp\Desktop\frontend-studio\package.json `
  C:\Users\hp\Desktop\frontend-studio\package-lock.json `
  ubuntu@<PUBLIC_IP>:/home/ubuntu/tessera/
```

(Git is still strongly recommended so updates are one command.)

> After cloning, `storage/` already contains your templates and previews, so the gallery works immediately.

---

## Step 7 — Configure secrets and environment

Create the environment files. **Replace the password** with something long and random (letters, numbers, symbols; no spaces).

```bash
sudo mkdir -p /etc/tessera

sudo tee /etc/tessera/api.env >/dev/null <<'EOF'
PORT=4000
STORAGE_DIR=/home/ubuntu/tessera/storage
STUDIO_ADMIN_PASSWORD=REPLACE_WITH_A_LONG_RANDOM_PASSWORD
CHROME_PATH=/usr/bin/google-chrome
EOF

sudo chmod 600 /etc/tessera/api.env
sudo chown root:root /etc/tessera/api.env
```

- `STORAGE_DIR` — where templates, previews and newsletter signups are written.
- `STUDIO_ADMIN_PASSWORD` — the `/admin` login password (username is always `admin`).
- `CHROME_PATH` — remove this line if you skipped Chrome.

Now the **public URL** used by the browser. This is baked into the frontend at build time, so replace the hostname with the DuckDNS name you will create in Step 10 (choose the name now, e.g. `tessera-demo.duckdns.org`).

```bash
sudo tee /etc/tessera/web.env >/dev/null <<'EOF'
NEXT_PUBLIC_API_URL=https://tessera-demo.duckdns.org/api/v1
EOF

# This file only contains a public URL, and the build runs as `ubuntu`,
# so it must be readable by that user.
sudo chmod 644 /etc/tessera/web.env
```

> If you don't have a domain yet, you can temporarily use `http://<PUBLIC_IP>/api/v1`, but **do not put the admin password over plain HTTP on the public internet**. Finish Step 10 before using `/admin`.

Generate a strong password locally if you need one:

```bash
openssl rand -base64 24
```

---

## Step 8 — Build the apps

```bash
cd /home/ubuntu/tessera

# Install all workspace dependencies (web + api)
npm ci

# Build the Express API -> services/api/dist/server.js
npm run build -w @frontend-studio/api

# Build Next.js with the public API URL baked in
set -a
. /etc/tessera/web.env
set +a
npm run build -w @frontend-studio/web
```

Expected results:

- `services/api/dist/server.js` exists
- `apps/web/.next/` exists

Notes:

- `npm ci` on ARM64 downloads the correct `sharp` and Next.js binaries automatically.
- The Next.js build does **not** need the API to be running.
- If `sharp` fails to install, run `sudo apt install -y build-essential python3` and retry `npm ci`.

Quick sanity check before setting up services:

```bash
# API
STORAGE_DIR=/home/ubuntu/tessera/storage PORT=4000 node services/api/dist/server.js
# In a second SSH session:
curl http://127.0.0.1:4000/api/v1/health
```

Stop it with `Ctrl+C`.

---

## Step 9 — Run the apps with systemd

Two services keep both apps alive, restart them on crash, and start them on boot.

### 9a. API service

```bash
sudo tee /etc/systemd/system/tessera-api.service >/dev/null <<'EOF'
[Unit]
Description=Tessera API (Express)
After=network.target

[Service]
Type=simple
User=ubuntu
Group=ubuntu
WorkingDirectory=/home/ubuntu/tessera
EnvironmentFile=/etc/tessera/api.env
ExecStart=/usr/bin/node /home/ubuntu/tessera/services/api/dist/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
```

### 9b. Web service

```bash
sudo tee /etc/systemd/system/tessera-web.service >/dev/null <<'EOF'
[Unit]
Description=Tessera Web (Next.js)
After=network.target tessera-api.service

[Service]
Type=simple
User=ubuntu
Group=ubuntu
WorkingDirectory=/home/ubuntu/tessera
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /home/ubuntu/tessera/node_modules/next/dist/bin/next start apps/web -H 127.0.0.1 -p 3000
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
```

### 9c. Start them

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now tessera-api tessera-web

# Check status
sudo systemctl status tessera-api --no-pager
sudo systemctl status tessera-web --no-pager

# Local smoke tests
curl http://127.0.0.1:4000/api/v1/health
curl -I http://127.0.0.1:3000
```

Both should be `active (running)`.

### 9d. Ownership of storage

The services run as `ubuntu`, so make sure uploads work:

```bash
chown -R ubuntu:ubuntu /home/ubuntu/tessera/storage
```

---

## Step 10 — Domain and HTTPS with Caddy

### 10a. Free domain with DuckDNS

1. Go to <https://www.duckdns.org> and sign in (GitHub/Google).
2. Create a subdomain, e.g. `tessera-demo`.
3. Set its IP to your Oracle **public IP**.
4. Save, then verify from your PC:

```powershell
ping tessera-demo.duckdns.org
```

It must resolve to the Oracle IP. (DNS can take a minute.)

### 10b. Caddyfile

Replace `tessera-demo.duckdns.org` with your actual hostname:

```bash
sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
tessera-demo.duckdns.org {
    encode zstd gzip

    # API requests
    handle /api/* {
        reverse_proxy 127.0.0.1:4000
    }

    # Template preview files (iframe + assets)
    handle /previews/* {
        reverse_proxy 127.0.0.1:4000
    }

    # Built templates often reference assets as "/images/x.jpg".
    # Those requests carry a Referer pointing at /previews/..., so send
    # them to the API, which resolves them to the template's folder.
    @previewAsset header_regexp previewAsset Referer /previews/
    handle @previewAsset {
        reverse_proxy 127.0.0.1:4000
    }

    # Everything else -> Next.js
    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
EOF

sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

Caddy automatically obtains and renews a Let's Encrypt certificate once DNS points at the server and ports 80/443 are reachable.

### 10c. Point the frontend at the domain (if you used a placeholder)

```bash
cd /home/ubuntu/tessera
set -a
. /etc/tessera/web.env
set +a
npm run build -w @frontend-studio/web
sudo systemctl restart tessera-web
```

> `NEXT_PUBLIC_*` values are compiled into the JavaScript bundle. Changing the env file alone is not enough — you must rebuild.

### Optional: real custom domain

Buy a domain (or use one you own), add an **A record** pointing to the Oracle IP, replace the hostname in the Caddyfile, reload Caddy. TLS is automatic. No extra cost on Oracle.

---

## Step 11 — Verify everything works

From your PC or the server:

```bash
# 1. Health endpoint
curl https://tessera-demo.duckdns.org/api/v1/health
# {"status":"ok","service":"tessera-api","storage":"/home/ubuntu/tessera/storage"}

# 2. Templates list
curl -s https://tessera-demo.duckdns.org/api/v1/templates | head -c 300

# 3. Homepage
curl -I https://tessera-demo.duckdns.org
```

Then in a browser:

- [ ] Homepage loads over **HTTPS** with a valid padlock.
- [ ] Template cards appear (data comes from `/api/v1/templates`).
- [ ] Opening a template preview shows the site inside the modal **with images**.
- [ ] The footer newsletter form submits successfully.
- [ ] `https://tessera-demo.duckdns.org/admin` loads.
- [ ] Logging in with `admin` + your `STUDIO_ADMIN_PASSWORD` works.

Check the newsletter file was written:

```bash
cat /home/ubuntu/tessera/storage/newsletter.json
```

If all of that works, the site is live.

---

## Step 12 — Deploying updates

After pushing changes to GitHub from your PC:

```bash
cd /home/ubuntu/tessera

# Run this once: studio-data.json is tracked by git but rewritten by the app,
# so you don't want git to complain about "local changes" on every deploy.
git update-index --skip-worktree storage/studio-data.json || true

git pull origin main

npm ci

npm run build -w @frontend-studio/api

set -a
. /etc/tessera/web.env
set +a
npm run build -w @frontend-studio/web

sudo systemctl restart tessera-api tessera-web
```

> `skip-worktree` only affects the server clone. If you ever need git to update that data file from upstream, run `git update-index --no-skip-worktree storage/studio-data.json` first. Your real data is still in `storage/` — keep the backups from Step 13.

### Optional: one-command redeploy script

```bash
tee /home/ubuntu/deploy.sh >/dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /home/ubuntu/tessera

echo "==> Pulling latest code"
git update-index --skip-worktree storage/studio-data.json || true
git pull --ff-only

echo "==> Installing dependencies"
npm ci

echo "==> Building API"
npm run build -w @frontend-studio/api

echo "==> Building web"
set -a; . /etc/tessera/web.env; set +a
npm run build -w @frontend-studio/web

echo "==> Restarting services"
sudo systemctl restart tessera-api tessera-web

echo "==> Done. Health check:"
curl -fsS https://tessera-demo.duckdns.org/api/v1/health
EOF

chmod +x /home/ubuntu/deploy.sh
```

Then updates are just:

```bash
/home/ubuntu/deploy.sh
```

The script calls `sudo`, so make sure your user can run those two `systemctl restart` commands without a password (or run the script with `sudo`). Simplest: run `sudo /home/ubuntu/deploy.sh`.

---

## Step 13 — Backups and idle-reclaim protection

### 13a. What to back up

Everything important lives in one folder:

```
/home/ubuntu/tessera/storage
├── studio-data.json      # template metadata + jobs
├── newsletter.json       # email signups (gitignored)
└── templates/            # source, output, thumbnails
```

Back it up daily and keep a copy **off Oracle**.

```bash
mkdir -p /home/ubuntu/backups
tar -czf /home/ubuntu/backups/tessera-storage-$(date +%F).tar.gz \
  -C /home/ubuntu/tessera storage
```

Add a cron job (daily at 03:00, keep 14 days):

```bash
(crontab -l 2>/dev/null; echo '0 3 * * * tar -czf /home/ubuntu/backups/tessera-storage-$(date +\%F).tar.gz -C /home/ubuntu/tessera storage && find /home/ubuntu/backups -name "*.tar.gz" -mtime +14 -delete') | crontab -
crontab -l
```

Download a copy to your PC occasionally:

```powershell
scp -i "$env:USERPROFILE\.ssh\tessera.key" `
  ubuntu@<PUBLIC_IP>:/home/ubuntu/backups/tessera-storage-*.tar.gz `
  C:\Users\hp\Downloads\
```

### 13b. Idle reclamation — what it means

Oracle may reclaim an Always Free VM if, **for 7 consecutive days**, all three are true at the 95th percentile:

- CPU utilization < 20%
- Network utilization < 20%
- Memory utilization < 20% (ARM shapes)

A quiet template site can meet all three, so **treat the VM as replaceable**:

- Keep all code in git (it already is).
- Keep nightly backups and copy them off the server.
- Note the exact steps in this guide, so a rebuild takes ~20 minutes.

Optional keep-alive ping (raises network activity, but is **not** a guarantee, since CPU/memory are also measured):

```bash
(crontab -l 2>/dev/null; echo '*/5 * * * * curl -fsS https://tessera-demo.duckdns.org/api/v1/health > /dev/null 2>&1') | crontab -
```

Genuine ways to stay above the threshold: run other small services on the same VM (uptime monitor, CI runner, small database), or upgrade to **Pay As You Go** — you keep the Always Free allowances and are billed only above them (set a budget alert first). Oracle does not publicly guarantee a Pay As You Go exemption, so keep backups either way.

### 13c. Keep the account active

Log in to the Oracle Console at least once a month. Accounts idle for 30+ days may be treated as abandoned.

---

## Security checklist

- [ ] `STUDIO_ADMIN_PASSWORD` is long and random — **not** the default `studio`.
- [ ] `/etc/tessera/api.env` is `chmod 600` and owned by root.
- [ ] HTTPS is working; you never log in to `/admin` over plain HTTP.
- [ ] Only ports **22, 80, 443** are open (VCN + OS firewall).
- [ ] Port 4000 (the API) is never opened in the VCN — it is reached only through Caddy.
- [ ] SSH uses a key, not a password. Optionally disable password auth:
  ```bash
  sudo sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
  sudo systemctl restart ssh
  ```
- [ ] Enable automatic security updates:
  ```bash
  sudo apt install -y unattended-upgrades
  sudo dpkg-reconfigure --priority=low unattended-upgrades
  ```
- [ ] Backups are copied off the server.
- [ ] Never commit `api.env` or `.env` files to git.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `502 Bad Gateway` from Caddy | Node service crashed or isn't running | `sudo systemctl status tessera-api` / `tessera-web`, then `sudo journalctl -u tessera-api -n 100 --no-pager` |
| Homepage loads, but no templates | Wrong `NEXT_PUBLIC_API_URL`, or API down | Check `https://<domain>/api/v1/templates` in the browser; fix `/etc/tessera/web.env` and **rebuild** the web app |
| Template previews are blank | `/previews` not routed, or Caddy rule missing | Test `https://<domain>/previews/...` directly; recheck the Caddyfile and `sudo systemctl reload caddy` |
| Preview images 404 | Root-relative assets not reaching the API | Keep the `@previewAsset` Referer rule in the Caddyfile |
| `/admin` says “Invalid credentials” | Password env not loaded | `sudo systemctl show tessera-api -p Environment`; confirm `/etc/tessera/api.env`, then restart |
| Login works but uploads fail | Storage permissions / disk full | `sudo chown -R ubuntu:ubuntu /home/ubuntu/tessera/storage`, `df -h` |
| Thumbnail generation fails | Chrome missing / can't launch | `google-chrome --version`; set `CHROME_PATH`; check `journalctl` |
| Chrome fails with a sandbox error | Headless Chrome can't use its sandbox on some images | Create a wrapper: `printf '#!/bin/sh\nexec /usr/bin/google-chrome --no-sandbox "$@"\n' \| sudo tee /usr/local/bin/chrome-headless`, then `sudo chmod +x /usr/local/bin/chrome-headless` and set `CHROME_PATH=/usr/local/bin/chrome-headless` in `/etc/tessera/api.env` |
| `npm ci` fails on `sharp` | Missing build tools | `sudo apt install -y build-essential python3 && npm ci` |
| `next start` says “Could not find a production build” | Web app not built | `npm run build -w @frontend-studio/web` (with `web.env` loaded) |
| Caddy can't get a certificate | DNS not pointing at the VM, or ports closed | `ping <domain>`, check VCN security list + iptables, then `sudo journalctl -u caddy -n 50` |
| SSH connection refused/timeout | Port 22 blocked or IP changed | Check instance is Running, confirm IP, check VCN rules |
| “Out of host capacity” when creating VM | No free ARM capacity in that AD | Retry later or pick another Availability Domain |
| Build runs out of memory | Rare on 12 GB; common on micro shapes | Add swap or build with `NODE_OPTIONS=--max-old-space-size=2048` |
| Site works, then dies after a week | Idle reclamation | Restore from backup and follow Step 13b |

Useful logs:

```bash
sudo journalctl -u tessera-api -f
sudo journalctl -u tessera-web -f
sudo journalctl -u caddy -f
```

---

## Cost safety

Always Free covers this setup, but misconfigurations can bill:

- Keep the VM at **2 OCPU / 12 GB** — do not add more ARM capacity.
- Keep total block storage **≤ 200 GB** (boot + volumes).
- Create only **Always Free–eligible** resources, in your **home region**.
- The **$300 trial** expires after 30 days. If you provisioned more than the free limits during the trial, shrink to 2 OCPU / 12 GB **before it ends**, or those instances are disabled and eventually deleted.
- Set a **budget alert**: Billing & Cost Management → Budgets → create a $1 budget with an email alert.
- Don't attach a paid load balancer (the free 10 Mbps one is enough, and unnecessary here).

---

## Command cheat sheet

| Task | Command |
|---|---|
| API status | `sudo systemctl status tessera-api` |
| Web status | `sudo systemctl status tessera-web` |
| Restart both | `sudo systemctl restart tessera-api tessera-web` |
| API logs (live) | `sudo journalctl -u tessera-api -f` |
| Web logs (live) | `sudo journalctl -u tessera-web -f` |
| Caddy logs | `sudo journalctl -u caddy -f` |
| Reload Caddy | `sudo systemctl reload caddy` |
| Health check | `curl https://<domain>/api/v1/health` |
| Disk usage | `df -h` |
| Folder sizes | `du -sh /home/ubuntu/tessera/storage` |
| Redeploy | `sudo /home/ubuntu/deploy.sh` |
| Edit API secrets | `sudo nano /etc/tessera/api.env && sudo systemctl restart tessera-api` |
| Edit API URL | `sudo nano /etc/tessera/web.env`, rebuild web, restart |

---

## What to expect

- **Time:** 45–60 minutes the first time.
- **Cost:** $0/month, as long as you stay within Always Free limits.
- **Performance:** 2 ARM cores / 12 GB RAM is plenty for a template gallery and occasional template builds.
- **Uptime:** no sleeping or cold starts, but Oracle can reclaim an idle VM — keep backups and treat the machine as reproducible.

If you get stuck at any step, the fastest diagnosis is almost always:

```bash
sudo journalctl -u tessera-api -n 100 --no-pager
sudo journalctl -u tessera-web -n 100 --no-pager
sudo journalctl -u caddy -n 100 --no-pager
```
