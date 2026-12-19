# Practice Room

Practice Room is a guitar and keyboard practice app with Planning Center song charts. See the [Practice Room guide](instrument-practice/README.md) for local testing, OAuth registration, and the built-in test catalog.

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

For local testing, set `PracticeRoom:AdminUsers:0` in Visual Studio's **Manage User Secrets**. The localhost test catalog uses `4001:401` and creates a separate `App_Data/practice-room-test.db` by default.

The dashboard shows errors, verified notes and chords, song walkthroughs, and time spent in each feature. Usage and progress are recorded for signed-in Planning Center users. Active time is estimated from visible practice with recent input. Chart content and microphone audio stay out of the database.

