# Deploy Practice Room to a DigitalOcean Droplet

This setup uses an Ubuntu 24.04 LTS x64 Droplet, Nginx behind Cloudflare, and a systemd service for Practice Room. GitHub Actions builds and deploys the merged `main` commit after both test jobs pass. SQLite and server settings live in fixed locations across releases.

| Replace or configure | Example used below |
| --- | --- |
| Public hostname | `practice.example.com` |
| Droplet IPv4 address | `203.0.113.10` |
| Public origin | `https://practice.example.com` |
| Planning Center callback | `https://practice.example.com/auth/planning-center/callback` |
| Published releases and active release | `/srv/practice-room/releases` and `/srv/practice-room/current` |
| Server settings | `/etc/practice-room/appsettings.Production.json` |
| SQLite database | `/var/lib/practice-room/practice-room.db` |

## 1. Prepare the production build

The server and test projects currently target `net9.0`. Microsoft ended .NET 9 support in November 2026. Change `TargetFramework` to `net10.0` in [the server project](../practice-room-server/PracticeRoom.csproj) and [the test project](../tests/PracticeRoom.Tests/PracticeRoom.Tests.csproj), and change the .NET test job in [the existing workflow](../.github/workflows/practice-room-tests.yml) to `dotnet-version: '10.0.x'`. Verify both suites with Node.js 24 and the .NET 10 SDK. [.NET 9 lifecycle](https://dotnet.microsoft.com/en-us/download/dotnet/9.0) · [Microsoft .NET support policy](https://dotnet.microsoft.com/en-us/platform/support/policy)

```sh
node --test "tests/js/*.test.mjs"
dotnet test practice-room-server/PracticeRoom.sln --configuration Release
```

## 2. Create the Droplet and set network access

1. In DigitalOcean, create a **Basic** Droplet with **Ubuntu 24.04 LTS x64** and add your administrator SSH public key. A 2 GB plan is a starting size for a small tester group. If you need a new key, run `ssh-keygen -t ed25519 -f "$HOME/.ssh/practice-room-admin"` on your computer and upload the `.pub` file. Record the public IPv4 address, use it to SSH in as `root`, and keep access to the DigitalOcean console. [Create a Droplet](https://docs.digitalocean.com/products/droplets/how-to/create/)
2. In the first SSH session, create an administrator who can use `sudo`. The commands below assume the fresh Droplet has your administrator key in `/root/.ssh/authorized_keys`. Set a local password for this account when prompted so it can use `sudo`.

   ```bash
   adduser practice-admin
   usermod -aG sudo practice-admin
   install -d -m 0700 -o practice-admin -g practice-admin /home/practice-admin/.ssh
   install -m 0600 -o practice-admin -g practice-admin \
     /root/.ssh/authorized_keys /home/practice-admin/.ssh/authorized_keys
   ```

   In a second terminal, sign in as `practice-admin@203.0.113.10` and run `sudo -v`. Keep that session open while you configure SSH.
3. Create and attach a **DigitalOcean Cloud Firewall** with these inbound rules. HTTPS and HTTP use the current published Cloudflare ranges. GitHub-hosted runners use changing addresses, so the SSH rule accommodates them and the account in step 5 limits what the CI key can do. Keep the default outbound rules for Ubuntu updates, DNS, Planning Center HTTPS, and the mail relay. [DigitalOcean firewalls](https://docs.digitalocean.com/products/networking/firewalls/how-to/create/) · [Cloudflare IP ranges](https://www.cloudflare.com/ips/) · [GitHub-hosted runner addresses](https://docs.github.com/en/actions/reference/runners/github-hosted-runners#ip-addresses)

   | Inbound | Source |
   | --- | --- |
   | TCP 22 | All IPv4 addresses for this GitHub-hosted SSH setup |
   | TCP 80 and 443 | Cloudflare IPv4 ranges, plus Cloudflare IPv6 ranges if the origin uses IPv6 |

4. As `practice-admin`, add `/etc/ssh/sshd_config.d/00-practice-room.conf` with `sudoedit`, using the settings below. Verify the configuration, reload SSH, and confirm that a fresh administrator login works before closing your existing sessions.

   ```text
   PasswordAuthentication no
   KbdInteractiveAuthentication no
   PermitRootLogin no
   ```

   ```bash
   sudo sshd -t
   sudo systemctl reload ssh
   ```

5. Install the runtime and host tools from the Ubuntu package repositories.

   ```bash
   sudo apt-get update
   sudo apt-get upgrade -y
   sudo apt-get install -y aspnetcore-runtime-10.0 nginx curl jq sqlite3
   dotnet --list-runtimes
   ```

   Confirm that `Microsoft.AspNetCore.App 10.0.x` is listed. The CI runner supplies the SDK for builds. [Install .NET on Ubuntu 24.04](https://learn.microsoft.com/en-us/dotnet/core/install/linux-ubuntu-install?pivots=os-linux-ubuntu-2404&tabs=dotnet10)

## 3. Set up Cloudflare DNS and the origin certificate

1. In the active Cloudflare DNS zone, create a **Proxied** A record named `practice` pointing to the Droplet's IPv4 address. Use an AAAA record only if you set up an IPv6 origin. Confirm the hostname is covered by an active edge certificate under **SSL/TLS → Edge Certificates**. Browsers use this edge certificate, and Nginx presents the Origin CA certificate to Cloudflare. [Cloudflare proxy status](https://developers.cloudflare.com/dns/proxy-status/)
2. Go to **SSL/TLS → Origin Server → Create Certificate**. Generate an Origin CA certificate and private key in **PEM** format. Include your Practice Room hostname in the certificate. For a wildcard, `*.example.com` covers one level, including `practice.example.com`. [Cloudflare Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
3. On the Droplet, create the TLS directory. Paste the certificate into `origin.pem` and the private key into `origin.key` in the two `sudoedit` sessions. Keep a secure copy of the key when Cloudflare displays it.

   ```bash
   sudo install -d -o root -g root -m 0700 /etc/nginx/tls/practice-room
   sudoedit /etc/nginx/tls/practice-room/origin.pem
   sudoedit /etc/nginx/tls/practice-room/origin.key
   sudo chown root:root /etc/nginx/tls/practice-room/origin.{pem,key}
   sudo chmod 0644 /etc/nginx/tls/practice-room/origin.pem
   sudo chmod 0600 /etc/nginx/tls/practice-room/origin.key
   sudo openssl x509 -in /etc/nginx/tls/practice-room/origin.pem -noout -dates -ext subjectAltName
   ```

4. Create `/etc/nginx/sites-available/practice-room` with `sudoedit`. Replace the example hostname in both server blocks and in the redirect. The proxy passes the public Host header through to Practice Room, which checks it during sign-in.

   ```nginx
   log_format practice_room '$remote_addr [$time_local] "$request_method $uri" $status';

   server {
       listen 80;
       server_name practice.example.com;
       return 301 https://practice.example.com$request_uri;
   }

   server {
       listen 443 ssl;
       server_name practice.example.com;
       ssl_certificate /etc/nginx/tls/practice-room/origin.pem;
       ssl_certificate_key /etc/nginx/tls/practice-room/origin.key;
       ssl_protocols TLSv1.2 TLSv1.3;
       access_log /var/log/nginx/practice-room.access.log practice_room;

       location / {
           proxy_pass http://127.0.0.1:5081;
           proxy_http_version 1.1;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   Enable the site, remove the stock welcome-page symlink on this fresh Droplet, and reload Nginx.

   ```bash
   sudo ln -sfn /etc/nginx/sites-available/practice-room /etc/nginx/sites-enabled/practice-room
   sudo rm -f /etc/nginx/sites-enabled/default
   sudo nginx -t
   sudo systemctl enable --now nginx
   sudo systemctl reload nginx
   ```

5. Configure **Full (strict)** for the hostname. If this Cloudflare zone hosts other sites with a different encryption mode, use a **Configuration Rule** matching `http.host eq "practice.example.com"` with **SSL → Strict**. Use a **Cache Rule** for the same hostname with **Cache eligibility → Bypass cache** so new releases and signed-in responses are served by the app. [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) · [Configuration Rule settings](https://developers.cloudflare.com/rules/configuration-rules/settings/#ssl) · [Cache Rule settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)

## 4. Configure Practice Room and systemd

Create separate service and deployment accounts. The service account can write to the state directory. The deployment account can write to the release directory.

```bash
sudo useradd --system --user-group --home-dir /var/lib/practice-room \
  --shell /usr/sbin/nologin practice-room
sudo adduser --disabled-password --gecos "" --no-create-home --shell /bin/bash practice-deploy
sudo install -d -m 0750 -o practice-room -g practice-room /var/lib/practice-room
sudo install -d -m 0755 -o practice-deploy -g practice-deploy /srv/practice-room{,/releases}
sudo install -d -m 0750 -o root -g practice-room /etc/practice-room
if ! sudo test -e /etc/practice-room/appsettings.Production.json; then
  sudo install -m 0640 -o root -g practice-room /dev/null /etc/practice-room/appsettings.Production.json
fi
sudoedit /etc/practice-room/appsettings.Production.json
```

Use the client ID and secret from your confidential [Planning Center OAuth application](https://api.planningcenteronline.com/oauth/applications). Set the app's website URL to the public origin and add `https://practice.example.com/auth/planning-center/callback` as an **Authorization callback URL**. Each callback takes its own line, so the localhost entry can also be used for debugging. In the file below, set the same HTTPS origin and leave the admin list empty until you retrieve your account key in step 7. [Planning Center OAuth documentation](https://api.planningcenteronline.com/docs/overview/authentication)

```json
{
  "PlanningCenter": {
    "ClientId": "YOUR_PLANNING_CENTER_CLIENT_ID",
    "ClientSecret": "YOUR_PLANNING_CENTER_CLIENT_SECRET",
    "UserAgent": "PracticeRoom/1.0 (https://practice.example.com/)"
  },
  "PracticeRoom": {
    "Origin": "https://practice.example.com",
    "UseTestCatalog": false,
    "DatabasePath": "/var/lib/practice-room/practice-room.db",
    "AdminUsers": [],
    "Email": {
      "To": "support@macgrawworks.com",
      "From": "",
      "SmtpHost": "",
      "SmtpPort": 2525,
      "SmtpSecurity": "StartTls",
      "SmtpUsername": "",
      "SmtpPassword": "",
      "MetricsTimeZone": "America/New_York"
    }
  },
  "Logging": {
    "LogLevel": {
      "Microsoft.AspNetCore.Hosting.Diagnostics": "Warning"
    }
  }
}
```

Check the file as the app user without printing its contents.

```bash
sudo -u practice-room jq -e 'type == "object"' /etc/practice-room/appsettings.Production.json >/dev/null
```

### Enable feedback and weekly metrics email

An empty `SmtpHost` leaves email delivery disabled and feedback is saved in SQLite. DigitalOcean blocks outbound ports 25, 465, and 587 by default. To deliver email from this Droplet, use a relay that offers port **2525 with STARTTLS**, such as Mailgun. Verify a sending domain with that provider, publish the DNS records it specifies, and set `From` to an address on the verified sending domain. Use the relay's SMTP username and password and keep `To` as `support@macgrawworks.com` to receive both reports and feedback. [DigitalOcean SMTP policy](https://docs.digitalocean.com/support/why-is-smtp-blocked/) · [Mailgun SMTP setup](https://documentation.mailgun.com/docs/mailgun/user-manual/sending-messages/send-smtp)

For example, test the relay's TLS handshake from the Droplet before configuring delivery. Substitute the hostname printed by your relay provider.

```bash
timeout 15 openssl s_client -starttls smtp -connect smtp.mailgun.org:2525 \
  -servername smtp.mailgun.org -verify_hostname smtp.mailgun.org -verify_return_error -brief </dev/null
```

### Install the service

Create `/etc/systemd/system/practice-room.service` with `sudoedit`. Kestrel listens on loopback and Nginx serves the public HTTPS hostname. Each release links its settings file to the shared copy under `/etc`.

```ini
[Unit]
Description=Practice Room
Wants=network-online.target
After=network-online.target

[Service]
User=practice-room
Group=practice-room
WorkingDirectory=/srv/practice-room/current
ExecStart=/usr/bin/dotnet /srv/practice-room/current/PracticeRoom.dll
Environment=DOTNET_ENVIRONMENT=Production
Environment=ASPNETCORE_ENVIRONMENT=Production
Environment=ASPNETCORE_URLS=http://127.0.0.1:5081
Environment=HOME=/var/lib/practice-room
StateDirectory=practice-room
StateDirectoryMode=0750
UMask=0077
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable practice-room.service
```

The first successful deployment starts the service. OAuth and SMTP settings, Cloudflare keys, and SQLite data stay on the Droplet.

## 5. Install the restricted deployment command

On the Droplet, create `/usr/local/sbin/practice-room-deploy` with `sudoedit`. GitHub Actions streams a published archive over SSH. This command unpacks it into a new release, checks the required files, links the shared settings, and switches the active release. If the app fails its health check, it switches back to the previous release.

```bash
#!/usr/bin/env bash
set -euo pipefail
umask 022

root=/srv/practice-room
current="$root/current"
next="$root/.current-$$"
exec 9>"$root/.deploy.lock"
flock -w 60 9
trap 'rm -f -- "$next"' EXIT

previous=$(readlink -- "$current" || true)
release=$(mktemp -d "$root/releases/release.XXXXXXXX")
tar --extract --gzip --file=- --directory="$release" --no-same-owner --no-same-permissions
test -f "$release/PracticeRoom.dll"
test -f "$release/PracticeRoom.runtimeconfig.json"
test -f "$release/wwwroot/index.html"
read -r revision < "$release/REVISION"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
ln -s /etc/practice-room/appsettings.Production.json "$release/appsettings.Production.json"
chmod 0755 "$release"

activate() {
  ln -s -- "$1" "$next"
  mv -Tf -- "$next" "$current"
}

healthy() {
  for ((attempt=0; attempt<20; attempt++)); do
    if curl -fs --max-time 2 http://127.0.0.1:5081/api/planning-center/status \
      | jq -e '.enabled == true and .testCatalog == false' >/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}

activate "$release"
if sudo -n /usr/bin/systemctl restart practice-room.service && healthy; then
  printf 'Deployed %s to %s\n' "$revision" "$release"
  exit 0
fi

printf 'Release %s failed to start or load its production settings.\n' "$revision" >&2
if [[ -n "$previous" ]]; then
  activate "$previous"
  if sudo -n /usr/bin/systemctl restart practice-room.service && healthy; then
    printf 'Restored %s\n' "$previous" >&2
  else
    printf 'The previous release also failed its health check. Check systemd logs.\n' >&2
  fi
else
  sudo -n /usr/bin/systemctl stop practice-room.service
  rm -- "$current"
fi
exit 1
```

Set the command's owner and mode. Use `sudo visudo -f /etc/sudoers.d/practice-room-deploy` to grant the deployment account the two service operations it uses.

```bash
sudo chown root:root /usr/local/sbin/practice-room-deploy
sudo chmod 0755 /usr/local/sbin/practice-room-deploy
sudo bash -n /usr/local/sbin/practice-room-deploy
```

```sudoers
practice-deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart practice-room.service, /usr/bin/systemctl stop practice-room.service
```

On your computer, generate a dedicated SSH key for CI and press Enter twice at the passphrase prompts. The private key goes in a GitHub environment secret for unattended deployments.

```sh
ssh-keygen -t ed25519 -f "$HOME/.ssh/practice-room-ci" -C practice-room-ci
```

Back on the Droplet, create the root-owned SSH directory and add the public key to `/home/practice-deploy/.ssh/authorized_keys` with `sudoedit`. Use a single line wrapped with the restrictions below. Copy the key starting at `ssh-ed25519` from `practice-room-ci.pub`. The key opens only the deployment command and has SSH forwarding and terminal access disabled. [OpenSSH authorized key options](https://man.openbsd.org/sshd#AUTHORIZED_KEYS_FILE_FORMAT)

```bash
sudo install -d -m 0755 -o root -g root /home/practice-deploy /home/practice-deploy/.ssh
sudoedit /home/practice-deploy/.ssh/authorized_keys
sudo chown root:root /home/practice-deploy/.ssh/authorized_keys
sudo chmod 0644 /home/practice-deploy/.ssh/authorized_keys
sudo visudo -c
```

```text
restrict,command="/usr/local/sbin/practice-room-deploy" ssh-ed25519 YOUR_CI_PUBLIC_KEY practice-room-ci
```

Use the DigitalOcean console or an already verified administrator session to read the Droplet's SSH host public key. Record the line beginning `ssh-ed25519` and its fingerprint.

```bash
sudo cat /etc/ssh/ssh_host_ed25519_key.pub
sudo ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

## 6. Enable deployments from GitHub

1. In the repository, open **Settings → Environments → New environment** and create `production`. Restrict deployment branches to `main`. Leave required reviewers unset for unattended deployments. Add the following values. [GitHub deployment environment setup](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

   | Environment setting | Value |
   | --- | --- |
   | Variable `PRACTICE_ROOM_SSH_HOST` | Droplet IPv4 address. SSH connects to the Droplet directly. |
   | Secret `PRACTICE_ROOM_DEPLOY_KEY` | Complete private key from `~/.ssh/practice-room-ci`, including its header and footer. |
   | Secret `PRACTICE_ROOM_SSH_KNOWN_HOSTS` | One verified host-key line. Start with your Droplet IP, then a space, then `ssh-ed25519` and the host public key from step 5. |

   Example host-key line with placeholder values

   ```text
   203.0.113.10 ssh-ed25519 YOUR_DROPLET_HOST_PUBLIC_KEY
   ```

2. Set a ruleset or branch protection on `main` that requires a pull request and the **JavaScript unit tests** and **.NET tests** checks. Apply the rule to administrators as well to keep `main` updates on the pull request path. GitHub fires the `push` event for the new `main` commit after a merge. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) · [GitHub Actions push event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push)
3. Add the job below under `jobs:` in [`.github/workflows/practice-room-tests.yml`](../.github/workflows/practice-room-tests.yml), at the same indentation as `javascript` and `dotnet`. Use the .NET 10 settings from step 1. The job waits for both suites on the merged commit, publishes an x64 build, and keeps deployments in sequence. A run whose commit has been superseded on `main` skips deployment.

```yaml
  deploy:
    name: Deploy Practice Room
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    needs: [javascript, dotnet]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    environment: production
    concurrency:
      group: practice-room-production
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73 # v6.1.0
        with:
          dotnet-version: '10.0.x'
      - name: Publish the Linux release
        shell: bash
        run: |
          dotnet publish practice-room-server/PracticeRoom.csproj \
            --configuration Release --runtime linux-x64 --self-contained false \
            --output "$RUNNER_TEMP/practice-room"
          printf '%s\n' "$GITHUB_SHA" > "$RUNNER_TEMP/practice-room/REVISION"
          tar -czf "$RUNNER_TEMP/practice-room.tgz" -C "$RUNNER_TEMP/practice-room" .
      - name: Deploy over SSH
        shell: bash
        env:
          DEPLOY_HOST: ${{ vars.PRACTICE_ROOM_SSH_HOST }}
          DEPLOY_KEY: ${{ secrets.PRACTICE_ROOM_DEPLOY_KEY }}
          DEPLOY_KNOWN_HOSTS: ${{ secrets.PRACTICE_ROOM_SSH_KNOWN_HOSTS }}
        run: |
          set -euo pipefail
          latest=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
          if [[ "$latest" != "$GITHUB_SHA" ]]; then
            echo 'A newer commit is on main. Skipping this release.'
            exit 0
          fi
          : "${DEPLOY_HOST:?Set PRACTICE_ROOM_SSH_HOST in the production environment}"
          : "${DEPLOY_KEY:?Set PRACTICE_ROOM_DEPLOY_KEY in the production environment}"
          : "${DEPLOY_KNOWN_HOSTS:?Set PRACTICE_ROOM_SSH_KNOWN_HOSTS in the production environment}"
          umask 077
          ssh_files=$(mktemp -d)
          trap 'rm -rf -- "$ssh_files"' EXIT
          printf '%s\n' "$DEPLOY_KEY" > "$ssh_files/key"
          printf '%s\n' "$DEPLOY_KNOWN_HOSTS" > "$ssh_files/known_hosts"
          ssh -T -i "$ssh_files/key" -o BatchMode=yes -o IdentitiesOnly=yes \
            -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$ssh_files/known_hosts" \
            -o ConnectTimeout=15 -o ServerAliveInterval=15 \
            "practice-deploy@$DEPLOY_HOST" < "$RUNNER_TEMP/practice-room.tgz"
```

4. Merge the runtime update and workflow after the Droplet and the `production` environment are ready. In **Actions → Practice Room tests**, open the run for the new `main` commit. Confirm both test jobs and **Deploy Practice Room** succeeded.

## 7. Verify the live site and grant admin access

```bash
curl -fsS https://practice.example.com/api/planning-center/status
curl -sSI http://practice.example.com/
curl -sS -o /dev/null -w '%{http_code}\n' https://practice.example.com/admin
```

Expect `enabled: true` and `testCatalog: false` in the status JSON, a redirect to the HTTPS hostname, and a `401` on the admin page before sign-in. Then check the features in a browser.

1. Open the site on HTTPS. Confirm it opens on **Tuner** and the browser can request microphone permission.
2. In **Songs**, choose **Connect Planning Center** and sign in with your church account. After OAuth returns you to the tuner, open **Songs** again and load a chart. Verify **My Progress** opens for your account.
3. In the same browser, open `https://practice.example.com/api/practice/account` and copy the entire `accountKey` value. Save it as the only entry under `PracticeRoom.AdminUsers` in the shared production JSON if you are the sole admin.
4. Restart with `sudo systemctl restart practice-room.service`. Sign in again, then confirm **Admin dashboard** appears and includes your activity. A different signed-in account outside the allowlist should receive `403` on `/admin`.
5. If SMTP is configured, send feedback from the site and check the support inbox. The first weekly report is due the next Monday at 8 a.m. in the configured time zone.

Practice Room keeps Planning Center sessions in memory. A release or service restart can require users to reconnect. In this configuration the app sees Nginx's loopback address, so the feedback limit of twelve submissions per ten minutes is shared. Per-visitor limits would require forwarding verified client addresses through a trusted proxy configuration. Cloudflare recommends a zone-specific Authenticated Origin Pull for origins that rely on visitor IP headers for rate limits. [Cloudflare visitor IP guidance](https://developers.cloudflare.com/fundamentals/reference/http-headers/)

## 8. Back up, recover, and troubleshoot

Back up the live SQLite database with its backup command and keep a protected copy off the Droplet. This captures committed data while the app is running, including changes in SQLite's write-ahead log. Keep the production JSON and origin key in a separate protected backup. [SQLite command-line documentation](https://www.sqlite.org/cli.html)

```bash
sudo install -d -m 0750 -o practice-room -g practice-room /var/lib/practice-room/backups
backup="/var/lib/practice-room/backups/practice-room-$(date -u +%Y%m%dT%H%M%SZ).db"
sudo -u practice-room sqlite3 /var/lib/practice-room/practice-room.db ".backup '$backup'"
sudo -u practice-room sqlite3 "$backup" 'PRAGMA integrity_check;'
```

For a manual rollback, list the retained releases and inspect their `REVISION` files. Substitute a known-good release path below. Use the same lock as automated deployments so both operations serialize. Rolling back the application switches the symlink and restarts the service. Restore SQLite separately if a schema change requires it.

```bash
ls -lt /srv/practice-room/releases
sudo flock /srv/practice-room/.deploy.lock bash -c '
  set -e
  release="$1"
  test -f "$release/PracticeRoom.dll"
  swap=$(mktemp -d /srv/practice-room/.rollback.XXXXXXXX)
  ln -s -- "$release" "$swap/current"
  mv -Tf -- "$swap/current" /srv/practice-room/current
  rmdir "$swap"
  /usr/bin/systemctl restart practice-room.service
' _ /srv/practice-room/releases/RELEASE_TO_RESTORE
```

| Symptom | Where to look |
| --- | --- |
| Cloudflare reports 521 or 522 | Check the proxied A record, DigitalOcean firewall sources, and whether Nginx is listening on ports 80 and 443. |
| Cloudflare reports 526 | Run `sudo nginx -t` and inspect the Origin CA certificate's dates and hostname. Confirm the site uses that certificate and key. |
| Nginx reports 502 | Run `sudo systemctl status practice-room.service`, `sudo journalctl -u practice-room.service -n 100 --no-pager`, and `curl -fsS http://127.0.0.1:5081/api/planning-center/status`. Check the release path, .NET runtime, and read access to the shared JSON. |
| OAuth redirects incorrectly or returns an error | Compare the browser hostname, `PracticeRoom.Origin`, Nginx `Host` header, and the exact HTTPS callback registered in Planning Center. |
| Feedback is saved but missed the inbox | Check the service log, the relay's STARTTLS connectivity on port 2525, the verified sender, and the SMTP credentials. |
| SSH deploy reports a host-key mismatch | Verify the Droplet's current host key through the DigitalOcean console before updating the pinned `known_hosts` secret. |

Apply Ubuntu security updates regularly. Check the origin certificate's expiration before renewal is due, keep a recent verified SQLite backup, and remove obsolete release directories once you have a known-good rollback release.
