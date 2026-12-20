# Practice Room

Practice Room is a guitar, bass, keyboard, and trumpet practice app with Planning Center song charts. See the [Practice Room guide](instrument-practice/README.md) for local testing, OAuth registration, and the built-in test catalog.

For an Ubuntu Droplet behind Cloudflare, follow the [DigitalOcean deployment runbook](docs/deploy-digitalocean.md). It covers HTTPS, server configuration, and releases from GitHub Actions.

## Automated tests

Run these commands from the repository root with Node.js 24 and the .NET 9 SDK. A newer .NET SDK also works with the .NET 9 ASP.NET Core runtime installed. In Visual Studio, open the Practice Room solution and run the .NET suite from Test Explorer.

```powershell
node --test "tests/js/*.test.mjs"
dotnet test practice-room-server/PracticeRoom.sln --configuration Release
```

The JavaScript suite uses Node's built-in test runner and synthetic audio. The .NET suite uses the local Planning Center catalog and temporary SQLite databases. Both run without Planning Center credentials or SMTP settings.

The **Practice Room tests** workflow runs on branch pushes and pull requests targeting `main`. Merging a pull request runs both jobs again against the resulting `main` commit. The check names are **JavaScript unit tests** and **.NET tests**.

## OAuth credentials in development

Open `practice-room-server/PracticeRoom.csproj` in Visual Studio. Right-click the project and select **Manage User Secrets**. Use [secrets.example.json](practice-room-server/secrets.example.json) as the structure, then fill in `PlanningCenter.ClientId` and `PlanningCenter.ClientSecret` in the file Visual Studio opens. The local OAuth callback is `http://localhost:5081/auth/planning-center/callback`.

## Production settings

1. Copy [appsettings.Production.example.json](practice-room-server/appsettings.Production.example.json) onto the server as `appsettings.Production.json`. Put the filled-in file in the published app folder beside `PracticeRoom.dll`. Use that folder as the app's working directory and run in the `Production` environment. Keep the file outside `wwwroot` and limit server file access to the app's service account and operators.
2. Set `PlanningCenter.ClientId` and `PlanningCenter.ClientSecret` to the values from your Planning Center OAuth application.
3. Set `PracticeRoom.Origin` to the public HTTPS origin, such as `https://practice.example.com`. Register that origin followed by `/auth/planning-center/callback` in the Planning Center application's **Authorization callback URLs**.
4. Use `PracticeRoom.DatabasePath` to put SQLite on a persistent, writable server path outside `wwwroot`. If left blank, the server creates `App_Data/practice-room.db` under its working directory. Keep the same database path across releases to retain progress and logs.

The host's secret settings can supply `PlanningCenter__ClientId` and `PlanningCenter__ClientSecret`. The corresponding environment variable names for the public origin and database are `PracticeRoom__Origin` and `PracticeRoom__DatabasePath`. Restart the server after changing OAuth credentials, the origin, or the database path.

## Admin access

1. Sign in to Planning Center from the **Songs** tab on your Practice Room site.
2. In the same browser, open `/api/practice/account` and copy `accountKey`. It combines the organization and person IDs that Planning Center returned for your sign-in.
3. Put that exact value in the `PracticeRoom.AdminUsers` array in the server's `appsettings.Production.json`. For a one-person admin dashboard, put just your account key in the array. Host settings can also supply it as `PracticeRoom__AdminUsers__0`.
4. Reload Practice Room and open **Admin dashboard** or go to `/admin` directly. An empty allowlist denies access to every account.

For local debugging, run the **Practice Room** profile and connect through **Songs**. Open [the local account endpoint](http://localhost:5081/api/practice/account) in the same browser. Copy the complete `accountKey` in `organizationId:personId` format into the first entry in `PracticeRoom.AdminUsers` in Visual Studio's **Manage User Secrets**. You can also set that entry with `dotnet user-secrets set "PracticeRoom:AdminUsers:0" "organizationId:personId" --project practice-room-server`. The localhost test catalog uses `4001:401` and creates a separate `App_Data/practice-room-test.db` by default.

The dashboard shows errors, verified notes and chords, song walkthroughs, and time spent in each feature. Usage and progress are recorded for signed-in Planning Center users. Active time is estimated from visible practice with recent input. Chart content and microphone audio stay out of the database.

Any signed-in user can open **My Progress** from the Practice Room header. It shows their own active time, verified notes and chords, song walkthroughs, feature usage, and practice history. They can choose the last 7, 30, or 90 days or view all time.

## Feedback and weekly email

The **Send feedback** form is available at the bottom of the hosted Practice Room, including for guests. An optional email address lets support reply directly. Practice Room saves each submission to SQLite before confirming it and retries mail delivery if the SMTP service is unavailable.

The production example routes both feedback and weekly metrics to `support@macgrawworks.com`. Set the `PracticeRoom.Email` fields on the server using your outbound mail provider's settings.

| Setting | Value |
| --- | --- |
| `To` | The inbox that receives feedback and reports. Defaults to `support@macgrawworks.com`. |
| `From` | An email address authorized by your SMTP provider. |
| `SmtpHost` and `SmtpPort` | Your provider's outbound SMTP host and port. |
| `SmtpSecurity` | `StartTls` for explicit TLS, commonly port 587, or `SslOnConnect` for implicit TLS, commonly port 465. |
| `SmtpUsername` and `SmtpPassword` | Credentials for an authenticated relay. Put them in server secrets as `PracticeRoom__Email__SmtpUsername` and `PracticeRoom__Email__SmtpPassword` where supported. |
| `MetricsTimeZone` | Defaults to `America/New_York`. |

Restart the server after changing mail settings. With SMTP enabled, the first report is scheduled for the next Monday at 8 a.m. in the configured time zone. Each report covers the previous Monday through Sunday and includes distinct active users, estimated active time, and feature usage by instrument. Reports use the same signed-in activity as the dashboard. Pending feedback resumes delivery when SMTP becomes available. The local Planning Center test catalog keeps outgoing mail disabled.

## Error log retention

The server checks error logs on its first run with this version and again every 90 days. Each run removes exception and error logs older than 90 days. The schedule survives restarts, and all user progress and usage history stay in SQLite.

