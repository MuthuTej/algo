# Deploying on EC2

The engine ships as a Docker image (`backend/Dockerfile`). SQLite + logs live
on a **separate EBS volume** mounted at `/data` so terminating the instance
never destroys trade history again.

All times IST. The server timezone is irrelevant — every market decision goes
through `utils/time.ts`, which formats via `Intl` in `Asia/Kolkata`.

---

## 0. Push your code first

The instance builds from GitHub, so anything uncommitted locally will not be
deployed.

```bash
git add -A && git commit -m "1-min 09:20 base candle, +25% entry, 3% SL"
git push origin main
```

## 1. Launch the instance

| Setting | Value |
|---|---|
| Region | **ap-south-1 (Mumbai)** — lowest latency to Angel One |
| AMI | Ubuntu Server 24.04 LTS |
| Type | **t3.small** (2 GB). `t3.micro` works only with swap — `better-sqlite3` compiles from source and OOMs on 1 GB |
| Root volume | 20 GB gp3 |
| Key pair | create/reuse one you still have the `.pem` for |

If you use `t3.micro`, add swap first:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 2. Data volume (the step that was missing last time)

Attach a **second EBS volume** (5 GB gp3) with *Delete on termination = No*.

```bash
lsblk                                  # identify it, e.g. nvme1n1
sudo mkfs -t ext4 /dev/nvme1n1         # ONLY on a brand-new, empty volume
sudo mkdir -p /data
sudo mount /dev/nvme1n1 /data
echo "UUID=$(sudo blkid -s UUID -o value /dev/nvme1n1) /data ext4 defaults,nofail 0 2" \
  | sudo tee -a /etc/fstab
```

Next rebuild: skip `mkfs`, just attach and mount — the DB survives.

## 3. Security group

| Port | Source | Why |
|---|---|---|
| 22 | **your IP only** | SSH |
| 4000 | see warning | REST + Socket.IO for the Expo app |

> **The API has no authentication by design.** Anyone who can reach port 4000
> can call `POST /squareoff`, `POST /config` (including `paperTrading: false`)
> and `POST /strategy/start`. Do not open it to `0.0.0.0/0`.
> Cleanest fix: install [Tailscale](https://tailscale.com) on the instance and
> your phone, leave 4000 closed in the SG, and point the app at the Tailscale
> IP. Otherwise restrict the SG to known IPs and accept that mobile data will
> break access.

## 4. Elastic IP

Allocate one and associate it, so stop/start does not change the address.
Check the console for the EIP orphaned by the terminated instance — unattached
EIPs are billed hourly.

## 5. Install Docker

```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin
sudo usermod -aG docker ubuntu && newgrp docker
```

## 6. Clone and configure

```bash
git clone https://github.com/MuthuTej/algo.git
cd algo/backend
cp .env.example .env
nano .env
chmod 600 .env
```

`.env` on the server:

```
PORT=4000
DB_PATH=/data/trading.db
LOG_DIR=/data/logs
SMARTAPI_API_KEY=...
SMARTAPI_CLIENT_CODE=...
SMARTAPI_MPIN=...
SMARTAPI_TOTP_SECRET=...
PAPER_TRADING=true
```

## 7. Build and run

```bash
docker build -t algo-engine .
docker run -d --name algo-engine --restart unless-stopped \
  -p 4000:4000 --env-file /home/ubuntu/algo/backend/.env \
  -v /data:/data algo-engine
```

`--restart unless-stopped` brings the engine back after a reboot; combined with
`recoverOnBoot()` it re-logs-in and resumes an open position with its persisted
trailing SL.

## 8. Verify

```bash
curl localhost:4000/health
curl localhost:4000/config    # entryMultiplier 1.25, initialSlPct 0.03
curl -X POST localhost:4000/strategy/test-login   # if exposed; else check logs
docker logs -f algo-engine
```

From your laptop: `curl http://<ELASTIC_IP>:4000/status`

## 9. Repoint the clients

- `frontend/src/config.ts` → `API_BASE_URL = 'http://<ELASTIC_IP>:4000'`, then rebuild/reload Expo.
- UptimeRobot monitor → `http://<ELASTIC_IP>:4000/health`, every 5 min.

## Redeploying after a code change

```bash
cd ~/algo && git pull
cd backend && docker build -t algo-engine .
docker stop algo-engine && docker rm algo-engine
docker run -d --name algo-engine --restart unless-stopped \
  -p 4000:4000 --env-file /home/ubuntu/algo/backend/.env -v /data:/data algo-engine
```

The `/data` volume is untouched, so positions, trades and config survive.

## Angel One SmartAPI — no IP change needed

The engine authenticates with `loginByPassword` (client code + MPIN + TOTP,
API key in `X-PrivateKey`). SmartAPI does not bind API keys to IPs, and the
`X-ClientPublicIP` / `X-ClientLocalIP` / `X-MACAddress` headers in
`SmartApiClient.ts` are fixed dummy values (`106.0.0.1`, `127.0.0.1`) that
Angel One does not validate — they never matched the old EC2 address either.
The app's *Redirect URL* is only used by the Publisher/OAuth login flow, which
this backend does not use. Nothing to change on smartapi.angelone.in.
