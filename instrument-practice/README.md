# Practice Room

Practice Room opens to the tuner and supports acoustic guitar, 4-string and 5-string bass, and keyboard. Microphone samples stay in the browser.

Give the microphone a moment to measure the room before playing. Practice Room filters rumble and hiss and uses that measurement to ignore steady background sound during pitch and chord checks.

## GitHub Pages

Copy both folders in the ZIP into your repository root. Open `/instrument-practice/` on your Pages site. The tuner, lessons, sample song, and pasted charts all work there. Planning Center connects through the companion server below.

On the guitar, open **Tuner** and choose Standard, Drop D, Double Drop D, Half Step Down, D Standard, Drop C, Open G, Open D, or DADGAD. Choose a string or use Auto. **Hear note** plays the selected string's target pitch. The selected tuning also changes the guitar fingerings and notes in practice.

Choose **4-string bass** for a black-burst model inspired by the Peavey Millennium BXP in standard E1–A1–D2–G2 tuning. Choose **5-string bass** for an offset sunburst model inspired by the Fender Jazz Bass V with an additional low B0 string. In **Notes**, select a string to practice all its frets. Accidental notes show both their sharp and flat names. Use **Hear note** for a reference and **Check note** to verify a single pitch.

## Test the song flow

1. Open **Songs → Try a sample song**.
2. On guitar, select **Check strings** and pluck the prompted strings separately. Briefly mute the strings, then strum the whole chord and let it ring. A matched strum completes the chord and moves to the next chord to learn. On keyboard, play the highlighted notes using the screen, microphone, or a connected MIDI keyboard.
3. On bass, check the required single notes. Each chord provides its root, and a slash chord uses the note after the slash. For example, D/F♯ uses F♯.
4. After checking the required notes or chords, select **Start full song**. Follow the progression with **Next note** on bass or **Next chord** on guitar and keyboard.

To make a song, open **Build or paste a chord chart**. Pick a root and chord type, then drag the **Add** tile into the chart or tap it to append the chord. You can also type or paste directly in the chart. Select **Use this chart** to practice it.

**M** marks an inner string to mute. Touch it lightly with your fretting hand so it stays silent as you strum across it. **×** marks a string outside the strum to skip.

Chords checked on keyboard apply to keyboard. Guitar checks apply to the selected tuning.

## Try the Planning Center test catalog

Keep `instrument-practice/` next to `practice-room-server/`. Open `practice-room-server/PracticeRoom.csproj` in Visual Studio and run the **Practice Room Test Catalog** profile. You can also run it from the extracted ZIP's root with the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0).

```powershell
dotnet run --project practice-room-server --launch-profile "Practice Room Test Catalog"
```

Open [Songs in Practice Room](http://localhost:5081/#songs) and select **Open test catalog**. Try **First Light → Acoustic → Load chord chart** to practice four chords and follow the arrangement's repeats. **First Light → PDF chart** opens the paste form. **Load more songs** adds Sunday Rehearsal. This profile uses sample data on localhost and requires zero Planning Center credentials.

## Connect your Planning Center account

1. Open your [Planning Center Developer Account](https://api.planningcenteronline.com/oauth/applications) and register an OAuth application named **Practice Room**. Enter this exact redirect URI for local testing. Save the client ID and secret that Planning Center provides.

   ```text
   http://localhost:5081/auth/planning-center/callback
   ```

2. In Visual Studio, right-click the Practice Room project, choose **Manage User Secrets**, and add these settings to the user secrets file. Replace both placeholder values with your OAuth application's values.

   ```json
   {
     "PlanningCenter": {
       "ClientId": "your-client-id",
       "ClientSecret": "your-client-secret"
     }
   }
   ```

   You can also set them from the extracted ZIP's root.

   ```powershell
   dotnet user-secrets set "PlanningCenter:ClientId" "your-client-id" --project practice-room-server
   dotnet user-secrets set "PlanningCenter:ClientSecret" "your-client-secret" --project practice-room-server
   ```

3. Run the **Practice Room** profile. In **Songs**, choose **Connect Planning Center** and sign in to Planning Center with an account that can view Services songs. Authorize Services access, choose a song and arrangement, and load its chord chart. For larger libraries, use **Load more songs** to extend the title filter.

   ```powershell
   dotnet run --project practice-room-server --launch-profile "Practice Room"
   ```

The connection uses OAuth with PKCE. Access and refresh tokens live in the server's in-memory session. Restarting the server requires a new connection.

Practice Room reads the arrangement's editable **Lyrics & Chords** text. It understands bracketed ChordPro and ordinary chord lines. When the arrangement's section names match the chart, its saved order and repeats drive the full-song exercise. For an arrangement stored as a PDF, paste the chord text into **Build or paste a chord chart**. The walkthrough is self-paced.

See [Production settings](../README.md#production-settings) for the server JSON file, the HTTPS OAuth callback, the SQLite path, and the admin allowlist.

The 3D view uses [Three.js](https://github.com/mrdoob/three.js/tree/r160) under the included MIT license.

The fretting hand uses the [WebXR Input Profiles generic hand model](https://github.com/immersive-web/webxr-input-profiles/tree/main/packages/assets) under the included MIT license.
