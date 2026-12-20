# Practice Room

Practice Room opens to the tuner and supports acoustic guitar, 4-string and 5-string bass, keyboard, and B♭ trumpet. Microphone samples stay in the browser.

Give the microphone a moment to measure the room before playing. Practice Room filters rumble and hiss and uses that measurement to ignore steady background sound during pitch and chord checks.

## GitHub Pages

Copy both folders in the ZIP into your repository root. Open `/instrument-practice/` on your Pages site. The tuner, lessons, sample song, and pasted charts all work there. Planning Center connects through the companion server below.

On the guitar, open **Tuner** and choose Standard, Drop D, Double Drop D, Half Step Down, D Standard, Drop C, Open G, Open D, or DADGAD. Choose a string or use Auto. **Hear note** plays the selected string's target pitch. The selected tuning also changes the guitar fingerings and notes in practice.

Choose **4-string bass** for an amber-burst model inspired by the Peavey Millennium with a maple fretboard in standard E1–A1–D2–G2 tuning. Choose **5-string bass** for an offset sunburst model inspired by the Fender Jazz Bass V with an additional low B0 string. In **Notes**, select a string to practice all its frets. Accidental notes show both their sharp and flat names. Use **Hear note** for a reference and **Check note** to verify a single pitch.

## Use a capo

Select **Acoustic guitar** and set **Capo** to the fret where you placed it, from 1 through 12. The guitar view shows the capo and the numbered frets where you place your fingers. The tuner and reference notes use the pitches the guitar produces with the capo on. For tuning before fitting a capo, choose **No capo**.

In **Chords**, a G shape at capo 2 sounds as A. In **Songs**, selecting a capo transposes the displayed guitar chords and key for the capo chart. For a concert D song at capo 2, the practice targets show C and C/E for D and D/F♯. Reference audio and microphone checks use the pitches the capoed guitar produces. Guitar progress is tracked for the selected tuning and capo position.

For multiple capo versions in Planning Center, save one **Lyrics & Chords** chart in the sounding key. On that key's **Capos** settings, add the guitar shape keys. For a song in D, use C shapes for capo 2 and G shapes for capo 7. In Practice Room, select **Acoustic guitar**, open **Songs**, and choose the arrangement. The saved options appear under **Planning Center** in the **Capo** dropdown beside the arrangement. Bass and keyboard use the concert chords. [Planning Center key settings](https://help.planningcenter.com/en/139429-add-or-edit-a-key.html)

For the Services integration, `GET /services/v2/songs/{song_id}/arrangements/{arrangement_id}?include=keys` returns the arrangement's `chord_chart` and `chord_chart_key` with its associated keys. The matching key's `alternate_keys` contains the saved capo names and shape keys. The capo fret is the number of semitones from the shape key up to the concert key. Shift the chart's chord roots and slash basses down by that fret count to find the guitar shapes. [Arrangement API](https://api.planningcenteronline.com/docs/apps/services/versions/2018-11-01/vertices/arrangement) · [Key API](https://api.planningcenteronline.com/docs/apps/services/versions/2018-11-01/vertices/key)

## Test a USB instrument cable

1. Connect a ¼-inch USB audio cable or interface and set the instrument's volume up. Look for the USB device in your operating system's sound input settings. A guitar or bass cable such as the Rocksmith Real Tone Cable provides USB audio. See [Ubisoft's cable setup](https://www.ubisoft.com/en-gb/help/rocksmith-plus/gameplay/article/connecting-the-real-tone-cable-to-rocksmith/000103852).
2. Pick the matching instrument and click **Start tuner**. Allow browser microphone access if prompted. In **Audio input**, choose the USB device by name, restart the tuner, and wait for the input to settle. If the device is already listed, you can select it before starting.
3. Play the low E on guitar or four-string bass, or the low B on five-string bass. Check for **E2**, **E1**, or **B0** respectively. Switch to **Notes** to test pitch checking.
4. Select **Monitor to speakers** while the USB device is listening, then raise **Monitor volume** to a comfortable level. The sound uses your system's current audio output. Use a direct instrument input to avoid microphone feedback. Wired speakers or headphones can help reduce latency.

## Practice B♭ trumpet

Select **B♭ trumpet** and open **Notes** to practice written C4, D4, E4, F4, and G4 with valve positions and a reference tone. In **Tuner**, choose a written note or use **Auto** to see the detected pitch. The tuner shows written and sounding concert pitch together. Written C4, for example, sounds as concert B♭3.

In **Long tones**, choose a note and select **Start long tone**. Hold the pitch for three seconds. Practice Room reports your pitch range in cents and your average deviation from the target after trimming a few outlying readings. A break in the note resets the hold.

## Test the song flow

1. Open **Songs → Try a sample song**.
2. On guitar, select **Check strings** and pluck the prompted strings separately. Briefly mute the strings, then strum the whole chord and let it ring. A matched strum completes the chord and moves to the next chord to learn. On keyboard, play the highlighted notes using the screen, microphone, or a connected MIDI keyboard. A matched keyboard chord advances to the next chord to learn.
3. On bass, check the required single notes. Each chord provides its root, and a slash chord uses the note after the slash. For example, D/F♯ uses F♯. With a song loaded, **Notes** shows those same targets and shares their checks with **Songs**. Select **Clear song** to return to all bass notes.
4. On B♭ trumpet, check the written notes for the chart's chord roots. A concert G chord gives you written A4. The guide shows which valves to press and **Hear note** plays the concert pitch. [Yamaha trumpet fingering chart](https://www.yamaha.com/en/musical_instrument_guide/trumpet/play/play002.html)
5. After checking the required notes or chords, select **Start full song**. Follow the progression with **Next note** on bass and trumpet or **Next chord** on guitar and keyboard.

To make a song, open **Build or paste a chord chart**. Pick a root and chord type, then drag the **Add** tile into the chart or tap it to append the chord. You can also type or paste directly in the chart. Select **Use this chart** to practice it.

Select **Export song** after loading your chart to download a Practice Room JSON file with its title and chord text. Keep the files together as your song library. In **Songs**, select **Open song file** and choose a file to practice it again. **Build or paste a chord chart** opens the restored text for editing. These controls work without signing in.

**M** marks an inner string to mute. Touch it lightly with your fretting hand so it stays silent as you strum across it. **×** marks a string outside the strum to skip.

Chords checked on keyboard apply to keyboard. Guitar checks apply to the selected tuning.

## Try the Planning Center test catalog

Keep `instrument-practice/` next to `practice-room-server/`. Open `practice-room-server/PracticeRoom.csproj` in Visual Studio and run the **Practice Room Test Catalog** profile. You can also run it from the extracted ZIP's root with the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0).

```powershell
dotnet run --project practice-room-server --launch-profile "Practice Room Test Catalog"
```

Open [Practice Room](http://localhost:5081/), go to **Songs**, and select **Open test catalog**. Practice Room returns to **Songs** with your instrument selected. Try **First Light → Acoustic → Load chord chart** to practice the arrangement and follow its repeats. **First Light → PDF chart** opens the paste form. **Load more songs** adds Sunday Rehearsal. This profile uses sample data on localhost and requires zero Planning Center credentials.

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

3. Run the **Practice Room** profile. In **Songs**, choose **Connect Planning Center** and sign in to Planning Center with an account that can view Services songs. Authorize Services access and choose a song and arrangement when Practice Room returns to **Songs**. For larger libraries, use **Load more songs** to extend the title filter.

   ```powershell
   dotnet run --project practice-room-server --launch-profile "Practice Room"
   ```

The connection uses OAuth with PKCE. Access and refresh tokens live in the server's in-memory session. Restarting the server requires a new connection.

Practice Room reads the arrangement's editable **Lyrics & Chords** text. It understands bracketed ChordPro and ordinary chord lines. When the arrangement's section names match the chart, its saved order and repeats drive the full-song exercise. For an arrangement stored as a PDF, paste the chord text into **Build or paste a chord chart**. The walkthrough is self-paced.

See [Production settings](../README.md#production-settings) for the server JSON file, the HTTPS OAuth callback, the SQLite path, and the admin allowlist.

The 3D view uses [Three.js](https://github.com/mrdoob/three.js/tree/r160) under the included MIT license.

The fretting hand uses the [WebXR Input Profiles generic hand model](https://github.com/immersive-web/webxr-input-profiles/tree/main/packages/assets) under the included MIT license.
