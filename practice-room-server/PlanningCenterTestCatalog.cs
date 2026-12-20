using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

// Local development provider. It exercises OAuth and the JSON:API client without network requests.
internal sealed class PlanningCenterTestCatalog : HttpMessageHandler
{
    public const string Credential = "practice-room-test-catalog";
    private const string Code = "test-authorization-code";
    private const string AccessToken = "test-catalog-access-token";
    private const string RefreshToken = "test-catalog-refresh-token";

    public static IResult Authorize(HttpRequest request, string callbackPath)
    {
        var query = request.Query;
        if (query["client_id"] != Credential || query["response_type"] != "code" || query["scope"] != "services" ||
            query["code_challenge_method"] != "S256" || string.IsNullOrEmpty(query["code_challenge"]) ||
            string.IsNullOrEmpty(query["state"]))
            return Results.BadRequest("The test catalog expected a Planning Center Services OAuth request.");

        return Results.LocalRedirect(QueryHelpers.AddQueryString(callbackPath, new Dictionary<string, string?>
        {
            ["code"] = Code,
            ["state"] = query["state"].ToString()
        }));
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellation)
    {
        var uri = request.RequestUri!;
        if (request.Method == HttpMethod.Post && uri.AbsolutePath == "/oauth/token" && request.Content is { } content)
            return await ExchangeToken(content, cancellation);
        if (request.Headers.Authorization?.Parameter != AccessToken)
            return new HttpResponseMessage(HttpStatusCode.Unauthorized);
        if (request.Method != HttpMethod.Get)
            return new HttpResponseMessage(HttpStatusCode.MethodNotAllowed);

        return uri.AbsolutePath switch
        {
            "/current/v2/me" => Ok(new
            {
                data = new { type = "Person", id = "401", attributes = new { first_name = "Test", last_name = "Musician" } },
                included = new[] { new { type = "Organization", id = "4001" } }
            }),
            "/services/v2/songs" => ListSongs(uri),
            "/services/v2/songs/101" => Ok(new { data = Song(101, "First Light") }),
            "/services/v2/songs/102" => Ok(new { data = Song(102, "Evening Practice") }),
            "/services/v2/songs/103" => Ok(new { data = Song(103, "Sunday Rehearsal") }),
            "/services/v2/songs/101/arrangements" => Ok(new
            {
                data = new[] { FirstLight(), Attachment(), Archived() }, included = IncludedKeys(uri, FirstLightCapos())
            }),
            "/services/v2/songs/101/arrangements/1001" => Ok(new { data = FirstLight(), included = IncludedKeys(uri, FirstLightCapos()) }),
            "/services/v2/songs/101/arrangements/1002" => Ok(new { data = Attachment() }),
            "/services/v2/songs/102/arrangements" => Ok(new { data = new[] { EveningPractice() }, included = IncludedKeys(uri, EveningPracticeCapos()) }),
            "/services/v2/songs/102/arrangements/1004" => Ok(new { data = EveningPractice(), included = IncludedKeys(uri, EveningPracticeCapos()) }),
            "/services/v2/songs/103/arrangements" => Ok(new { data = new[] { Rehearsal() } }),
            "/services/v2/songs/103/arrangements/1005" => Ok(new { data = Rehearsal() }),
            _ => new HttpResponseMessage(HttpStatusCode.NotFound)
        };
    }

    private static HttpResponseMessage ListSongs(Uri uri) => QueryHelpers.ParseQuery(uri.Query)["offset"].ToString() switch
    {
        "0" => Ok(new
        {
            data = new[] { Song(102, "Evening Practice"), Song(101, "First Light") },
            links = new { next = "https://api.planningcenteronline.com/services/v2/songs?offset=2" }
        }),
        "2" => Ok(new { data = new[] { Song(103, "Sunday Rehearsal") } }),
        _ => new HttpResponseMessage(HttpStatusCode.BadRequest)
    };

    private static async Task<HttpResponseMessage> ExchangeToken(HttpContent content, CancellationToken cancellation)
    {
        if (content.Headers.ContentType?.MediaType == "application/json")
        {
            var refresh = await content.ReadFromJsonAsync<JsonElement>(cancellationToken: cancellation);
            if (refresh.GetProperty("grant_type").GetString() == "refresh_token" &&
                refresh.GetProperty("refresh_token").GetString() == RefreshToken)
                return Token(AccessToken, 7200);
        }
        else
        {
            var form = QueryHelpers.ParseQuery(await content.ReadAsStringAsync(cancellation));
            if (form["grant_type"] == "authorization_code" && form["code"] == Code &&
                form["client_id"] == Credential && !string.IsNullOrEmpty(form["code_verifier"]))
                return Token("test-catalog-short-lived-token", 30);
        }

        return new HttpResponseMessage(HttpStatusCode.BadRequest)
        {
            Content = JsonContent.Create(new { error = "invalid_grant" })
        };
    }

    private static HttpResponseMessage Token(string access, int expires) =>
        Ok(new { access_token = access, token_type = "bearer", expires_in = expires, refresh_token = RefreshToken });

    private static HttpResponseMessage Ok(object value) => new(HttpStatusCode.OK) { Content = JsonContent.Create(value) };

    private static object Song(int id, string title) => new
    {
        type = "Song", id = id.ToString(CultureInfo.InvariantCulture), attributes = new { title, author = "Practice Room" }
    };

    private static object Arrangement(int id, string name, string key, int bpm, string? chart, string[] sequence, string? archivedAt = null) => new
    {
        type = "Arrangement", id = id.ToString(CultureInfo.InvariantCulture),
        attributes = new { name, chord_chart_key = key, bpm, chord_chart = chart, has_chord_chart = chart is not null, sequence, archived_at = archivedAt }
    };

    private static object[] IncludedKeys(Uri uri, params object[] keys) =>
        QueryHelpers.ParseQuery(uri.Query)["include"] == "keys" ? keys : [];

    private static object Key(string id, string arrangementId, string start, object alternates) => new
    {
        type = "Key", id,
        attributes = new { starting_key = start, starting_minor = false, alternate_keys = alternates },
        relationships = new { arrangement = new { data = new { type = "Arrangement", id = arrangementId } } }
    };

    private static object FirstLightCapos() => Key("2001", "1001", "G", new[]
    {
        new { name = "Capo 2", key = "F" },
        new { name = "Capo 7", key = "C" }
    });

    private static object EveningPracticeCapos() => Key("2002", "1004", "D",
        """[{"name":"Capo 2","key":"C"},{"name":"Capo 7","key":"G"}]""");

    private static object FirstLight() => Arrangement(1001, "Acoustic", "G", 84, """
        {start_of_verse: Verse 1}
        [G]Morning comes, [D]the room is still
        [Em]One more chord, [C]one more try
        {end_of_verse}
        {start_of_chorus: Chorus 1}
        [C]Play on, [G]take it slow
        [D]Let each [Em]note ring
        {end_of_chorus}
        """, ["Verse 1", "Chorus 1", "Verse 1", "Chorus 1"]);

    private static object Attachment() => Arrangement(1002, "PDF chart", "G", 84, null, []);
    private static object Archived() => Arrangement(1003, "Archived", "G", 84, null, [], "2026-01-01T00:00:00Z");
    private static object EveningPractice() => Arrangement(1004, "Simple", "D", 72, "VERSE 1\nD A Bm G", ["Verse 1"]);
    private static object Rehearsal() => Arrangement(1005, "Rehearsal", "C", 96, "CHORUS 1\nC F G Am", ["Chorus 1"]);
}
