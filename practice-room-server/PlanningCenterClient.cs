using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;

internal sealed record PlanningCenterOptions(string ClientId, string ClientSecret, string UserAgent)
{
    public bool Enabled => ClientId.Length > 0 && ClientSecret.Length > 0;
}

internal sealed class PlanningCenterSession(string accessToken, string? refreshToken, DateTimeOffset expiresAt)
{
    public const string ClaimName = "practice-room-session";
    public static readonly TimeSpan Duration = TimeSpan.FromHours(8);
    public SemaphoreSlim RefreshLock { get; } = new(1);
    public string AccessToken { get; set; } = accessToken;
    public string? RefreshToken { get; set; } = refreshToken;
    public DateTimeOffset ExpiresAt { get; set; } = expiresAt;
    public PracticeIdentity? Identity { get; set; }

    public static string? Id(HttpContext context) => context.User.FindFirstValue(ClaimName);

    public static PlanningCenterSession? Find(HttpContext context, IMemoryCache cache) =>
        Id(context) is { } id ? cache.Get<PlanningCenterSession>(id) : null;
}

internal sealed record PracticeIdentity(string OrganizationId, string PersonId, string Name)
{
    public string Key => $"{OrganizationId}:{PersonId}";
}

internal sealed class PlanningCenterException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

internal sealed record SongSummary(string Id, string Title, string? Author);
internal sealed record SongPage(SongSummary[] Songs, int? NextOffset);
internal sealed record AlternateKey(string Key, string? Name);
internal sealed record ArrangementKey(string StartingKey, AlternateKey[] AlternateKeys);
internal sealed record ArrangementSummary(string Id, string Name, string? Key, bool HasChart, ArrangementKey[] Keys);
internal sealed record SongArrangement(string Title, string Arrangement, string? Key, double? Bpm, string? Chart, string[] Sequence, ArrangementKey[] Keys);

internal sealed class PlanningCenterClient(HttpClient client, PlanningCenterOptions options)
{
    private const int PageSize = 100;

    public async Task<PracticeIdentity> ReadIdentity(PlanningCenterSession session, CancellationToken cancellation)
    {
        using var document = await Get(session, "current/v2/me?include=organization", cancellation);
        var root = document.RootElement;
        var person = RequireProperty(root, "data", JsonValueKind.Object);
        var personId = ResourceId(person, "Person") ?? throw new JsonException("Planning Center did not identify the person.");
        var attributes = Attributes(person);
        var name = string.Join(' ', new[] { Text(attributes, "first_name"), Text(attributes, "last_name") }
            .Where(part => !string.IsNullOrWhiteSpace(part))).Trim();

        string? organizationId = null;
        if (root.TryGetProperty("included", out var included) && included.ValueKind == JsonValueKind.Array)
        {
            var organizations = included.EnumerateArray().Select(item => ResourceId(item, "Organization"))
                .OfType<string>().Distinct().ToArray();
            if (organizations.Length == 1)
                organizationId = organizations[0];
        }
        if (organizationId is null)
        {
            using var organization = await Get(session, "current/v2", cancellation);
            organizationId = ResourceId(RequireProperty(organization.RootElement, "data", JsonValueKind.Object), "Organization")
                ?? throw new JsonException("Planning Center did not identify the person's organization.");
        }
        return new PracticeIdentity(organizationId, personId, name.Length > 160 ? name[..160] : name);
    }

    private static string? ResourceId(JsonElement resource, string type) =>
        Text(resource, "type") == type && long.TryParse(Text(resource, "id"), NumberStyles.None, CultureInfo.InvariantCulture, out var id) && id > 0
            ? id.ToString(CultureInfo.InvariantCulture) : null;

    public async Task<SongPage> ListSongs(PlanningCenterSession session, int offset, CancellationToken cancellation)
    {
        var url = $"services/v2/songs?where%5Bhidden%5D=false&order=title&per_page={PageSize}&offset={offset.ToString(CultureInfo.InvariantCulture)}";
        using var document = await Get(session, url, cancellation);
        var root = document.RootElement;
        var songs = RequireProperty(root, "data", JsonValueKind.Array).EnumerateArray()
            .Select(row =>
            {
                var attributes = Attributes(row);
                return new SongSummary(Text(row, "id") ?? "", Text(attributes, "title") ?? "Untitled song", Text(attributes, "author"));
            })
            .Where(song => song.Id.Length > 0)
            .ToArray();
        return new SongPage(songs, NextOffset(root, offset));
    }

    public async Task<ArrangementSummary[]> ListArrangements(PlanningCenterSession session, long songId, CancellationToken cancellation)
    {
        var arrangements = new List<ArrangementSummary>();
        int? offset = 0;
        do
        {
            using var document = await Get(session, $"services/v2/songs/{songId}/arrangements?include=keys&per_page={PageSize}&offset={offset}", cancellation);
            var root = document.RootElement;
            var keys = ReadArrangementKeys(root);
            foreach (var row in RequireProperty(root, "data", JsonValueKind.Array).EnumerateArray())
            {
                var id = Text(row, "id");
                if (id is null)
                    continue;
                var a = Attributes(row);
                if (Text(a, "archived_at") is not null)
                    continue;
                var hasChart = !string.IsNullOrWhiteSpace(Text(a, "chord_chart")) ||
                               a.TryGetProperty("has_chord_chart", out var flag) && flag.ValueKind == JsonValueKind.True;
                arrangements.Add(new ArrangementSummary(id, Text(a, "name") ?? "Arrangement", Text(a, "chord_chart_key"),
                    hasChart, keys[id].ToArray()));
            }
            offset = NextOffset(root, offset!.Value);
        } while (offset is not null);
        return arrangements.ToArray();
    }

    public async Task<SongArrangement> ReadArrangement(PlanningCenterSession session, long songId, long arrangementId, CancellationToken cancellation)
    {
        using var song = await Get(session, $"services/v2/songs/{songId}", cancellation);
        using var arrangement = await Get(session, $"services/v2/songs/{songId}/arrangements/{arrangementId}?include=keys", cancellation);
        var title = Text(Attributes(RequireProperty(song.RootElement, "data", JsonValueKind.Object)), "title") ?? "Untitled song";
        var row = RequireProperty(arrangement.RootElement, "data", JsonValueKind.Object);
        var a = Attributes(row);
        var keys = ReadArrangementKeys(arrangement.RootElement);
        return new SongArrangement(title, Text(a, "name") ?? "Arrangement", Text(a, "chord_chart_key"),
            a.TryGetProperty("bpm", out var bpm) && bpm.ValueKind == JsonValueKind.Number ? bpm.GetDouble() : null,
            Text(a, "chord_chart"), Sequence(a), keys[Text(row, "id") ?? ""].ToArray());
    }

    private static ILookup<string, ArrangementKey> ReadArrangementKeys(JsonElement root)
    {
        var keys = new List<(string ArrangementId, ArrangementKey Key)>();
        if (root.TryGetProperty("included", out var included) && included.ValueKind == JsonValueKind.Array)
        {
            foreach (var row in included.EnumerateArray())
            {
                if (Text(row, "type") != "Key" ||
                    !row.TryGetProperty("relationships", out var relationships) || relationships.ValueKind != JsonValueKind.Object ||
                    !relationships.TryGetProperty("arrangement", out var arrangement) || arrangement.ValueKind != JsonValueKind.Object ||
                    !arrangement.TryGetProperty("data", out var resource) || Text(resource, "type") != "Arrangement" ||
                    Text(resource, "id") is not { } arrangementId ||
                    !row.TryGetProperty("attributes", out var a) || a.ValueKind != JsonValueKind.Object ||
                    Text(a, "starting_key") is not { } startingKey || !a.TryGetProperty("alternate_keys", out var alternates))
                    continue;

                var alternateKeys = ReadAlternateKeys(alternates);
                if (alternateKeys.Length == 0)
                    continue;
                startingKey = startingKey.Trim();
                if (!startingKey.EndsWith('m') && a.TryGetProperty("starting_minor", out var minor) && minor.ValueKind == JsonValueKind.True)
                    startingKey += "m";
                keys.Add((arrangementId, new ArrangementKey(startingKey, alternateKeys)));
            }
        }
        return keys.ToLookup(item => item.ArrangementId, item => item.Key);
    }

    private static AlternateKey[] ReadAlternateKeys(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.String)
        {
            try
            {
                using var document = JsonDocument.Parse(value.GetString()!);
                return ReadAlternateKeyArray(document.RootElement);
            }
            catch (JsonException)
            {
                return [];
            }
        }
        return ReadAlternateKeyArray(value);
    }

    private static AlternateKey[] ReadAlternateKeyArray(JsonElement value) =>
        value.ValueKind == JsonValueKind.Array
            ? value.EnumerateArray()
                .Select(row => new AlternateKey(Text(row, "key")?.Trim() ?? "", Text(row, "name")?.Trim()))
                .Where(item => item.Key.Length > 0).ToArray()
            : [];

    private async Task<JsonDocument> Get(PlanningCenterSession session, string path, CancellationToken cancellation)
    {
        var token = await GetToken(session, null, cancellation);
        using var response = await Send(token, path, cancellation);
        if (response.StatusCode != HttpStatusCode.Unauthorized)
            return await Read(response, cancellation);
        token = await GetToken(session, token, cancellation);
        using var retry = await Send(token, path, cancellation);
        return await Read(retry, cancellation);
    }

    private async Task<HttpResponseMessage> Send(string token, string path, CancellationToken cancellation)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.Accept.ParseAdd("application/json");
        request.Headers.Add("X-PCO-API-Version", path.StartsWith("current/", StringComparison.Ordinal) ? "2018-08-01" : "2018-11-01");
        return await client.SendAsync(request, cancellation);
    }

    private async Task<string> GetToken(PlanningCenterSession session, string? rejectedToken, CancellationToken cancellation)
    {
        await session.RefreshLock.WaitAsync(cancellation);
        try
        {
            if (session.ExpiresAt > DateTimeOffset.UtcNow.AddMinutes(1) && session.AccessToken != rejectedToken)
                return session.AccessToken;
            if (string.IsNullOrEmpty(session.RefreshToken))
                throw Reconnect();
            using var response = await client.PostAsJsonAsync("oauth/token", new
            {
                grant_type = "refresh_token",
                client_id = options.ClientId,
                client_secret = options.ClientSecret,
                refresh_token = session.RefreshToken
            }, cancellation);
            if (response.StatusCode is HttpStatusCode.BadRequest or HttpStatusCode.Unauthorized)
                throw Reconnect();
            using var json = await Read(response, cancellation);
            var root = json.RootElement;
            session.AccessToken = Text(root, "access_token") ?? throw Reconnect();
            session.RefreshToken = Text(root, "refresh_token") ?? session.RefreshToken;
            session.ExpiresAt = DateTimeOffset.UtcNow.AddSeconds(
                root.TryGetProperty("expires_in", out var lifetime) && lifetime.ValueKind == JsonValueKind.Number && lifetime.TryGetInt32(out var seconds)
                    ? Math.Max(1, seconds) : 7200);
            return session.AccessToken;
        }
        finally { session.RefreshLock.Release(); }
    }

    private static PlanningCenterException Reconnect() => new(401, "Your Planning Center session ended. Connect again.");

    private static async Task<JsonDocument> Read(HttpResponseMessage response, CancellationToken cancellation)
    {
        switch (response.StatusCode)
        {
            case HttpStatusCode.Unauthorized: throw Reconnect();
            case HttpStatusCode.Forbidden: throw new PlanningCenterException(403, "This Planning Center account needs access to Services and Songs.");
            case HttpStatusCode.NotFound: throw new PlanningCenterException(404, "Planning Center could not find this song or arrangement.");
            case HttpStatusCode.TooManyRequests: throw new PlanningCenterException(429, "Planning Center is limiting requests. Wait a moment and try again.");
        }
        if (!response.IsSuccessStatusCode)
            throw new PlanningCenterException(502, "Planning Center could not load the song data. Try again.");
        await using var stream = await response.Content.ReadAsStreamAsync(cancellation);
        return await JsonDocument.ParseAsync(stream, cancellationToken: cancellation);
    }

    private int? NextOffset(JsonElement root, int offset)
    {
        var next = root.TryGetProperty("links", out var links) ? Text(links, "next") : null;
        if (next is null || !Uri.TryCreate(client.BaseAddress, next, out var page))
            return null;
        var query = QueryHelpers.ParseQuery(page.Query);
        return query.TryGetValue("offset", out var value) &&
            int.TryParse(value.ToString(), NumberStyles.None, CultureInfo.InvariantCulture, out var nextOffset) &&
            nextOffset > offset ? nextOffset : null;
    }

    private static string[] Sequence(JsonElement a) =>
        a.TryGetProperty("sequence", out var rows) && rows.ValueKind == JsonValueKind.Array
            ? rows.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToArray()
            : [];

    private static string? Text(JsonElement owner, string name) =>
        owner.ValueKind == JsonValueKind.Object && owner.TryGetProperty(name, out var property) &&
        property.ValueKind == JsonValueKind.String ? property.GetString() : null;

    private static JsonElement Attributes(JsonElement resource) => RequireProperty(resource, "attributes", JsonValueKind.Object);

    private static JsonElement RequireProperty(JsonElement value, string name, JsonValueKind kind)
    {
        if (value.ValueKind != JsonValueKind.Object || !value.TryGetProperty(name, out var property) || property.ValueKind != kind)
            throw new JsonException($"Planning Center response is missing a valid {name} property.");
        return property;
    }
}
