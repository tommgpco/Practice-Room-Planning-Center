using System.Diagnostics;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Caching.Memory;

internal static class PracticeActivity
{
    private const string AdminPolicy = "PracticeRoomAdmin";

    public static void ConfigureAuthorization(AuthorizationOptions options) =>
        options.AddPolicy(AdminPolicy, policy => policy.RequireAuthenticatedUser().RequireAssertion(auth =>
            auth.Resource is HttpContext context && FindSession(context)?.Identity is { } identity && IsAdmin(context, identity)));

    public static void MapEndpoints(WebApplication app, Uri origin)
    {
        var api = app.MapGroup("/api/practice").RequireAuthorization();
        api.MapGet("/account", (HttpContext context) =>
        {
            if (FindSession(context) is not { } session)
                return Results.Unauthorized();
            if (session.Identity is not { } identity)
                return Results.Json(new { error = "Reconnect Planning Center to verify your Practice Room account." }, statusCode: 409);
            return Results.Ok(new { accountKey = identity.Key, name = identity.Name, isAdmin = IsAdmin(context, identity) });
        });

        var expectedOrigin = origin.GetLeftPart(UriPartial.Authority);
        api.MapPost("/events", (HttpContext context, PracticeEvent entry, PracticeStore store) =>
        {
            if (!string.Equals(context.Request.Headers.Origin.ToString(), expectedOrigin, StringComparison.OrdinalIgnoreCase))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            if (FindSession(context)?.Identity is not { } identity)
                return Results.Unauthorized();
            if (!ValidEvent(entry))
                return Results.BadRequest(new { error = "Invalid practice event." });
            store.Record(identity, entry);
            return Results.NoContent();
        });

        app.MapGet("/admin", (int? days, int? errorPage, int? progressPage, PracticeStore store) =>
        {
            var range = PracticeRange(days);
            var errors = Math.Max(1, errorPage ?? 1);
            var progress = Math.Max(1, progressPage ?? 1);
            var overview = store.ReadOverview(PracticeSince(range), errors, progress);
            return Results.Content(PracticeAdminPage.Render(overview, range, errors, progress), "text/html; charset=utf-8");
        }).RequireAuthorization(AdminPolicy);

        app.MapGet("/progress", (HttpContext context, int? days, int? page, PracticeStore store) =>
        {
            if (FindSession(context)?.Identity is not { } identity)
                return Results.Unauthorized();
            var range = PracticeRange(days);
            var currentPage = Math.Max(1, page ?? 1);
            var progress = store.ReadPersonalProgress(identity, PracticeSince(range), currentPage);
            return Results.Content(PracticeAdminPage.RenderPersonal(progress, identity.Name, range, currentPage), "text/html; charset=utf-8");
        }).RequireAuthorization();
    }

    private static int PracticeRange(int? days) => days is 0 or 30 or 90 ? days.Value : 7;

    private static long PracticeSince(int days) => days == 0 ? 0 : DateTimeOffset.UtcNow.AddDays(-days).ToUnixTimeSeconds();

    public static string DatabasePath(WebApplicationBuilder builder, bool testCatalog)
    {
        var root = builder.Environment.ContentRootPath;
        var configured = builder.Configuration["PracticeRoom:DatabasePath"];
        var path = Path.GetFullPath(string.IsNullOrWhiteSpace(configured)
            ? Path.Combine("App_Data", testCatalog ? "practice-room-test.db" : "practice-room.db") : configured, root);
        var relative = Path.GetRelativePath(builder.Environment.WebRootPath, path);
        if (!Path.IsPathRooted(relative) && relative != ".." && !relative.StartsWith($"..{Path.DirectorySeparatorChar}", StringComparison.Ordinal))
            throw new InvalidOperationException("PracticeRoom:DatabasePath must be outside the public web root.");
        return path;
    }

    private static PlanningCenterSession? FindSession(HttpContext context) =>
        PlanningCenterSession.Find(context, context.RequestServices.GetRequiredService<IMemoryCache>());

    private static bool IsAdmin(HttpContext context, PracticeIdentity identity) => context.RequestServices
        .GetRequiredService<IConfiguration>().GetSection("PracticeRoom:AdminUsers").GetChildren()
        .Any(user => string.Equals(user.Value?.Trim(), identity.Key, StringComparison.Ordinal));

    private static bool ValidEvent(PracticeEvent entry)
    {
        if (entry.EventId == Guid.Empty || entry.Feature is not ("chords" or "notes" or "tuner" or "songs" or "long-tones") ||
            entry.Instrument is not ("guitar" or "piano" or "bass4" or "bass5" or "trumpet") || !ValidLabel(entry.Tuning, 40) ||
            !ValidLabel(entry.Target, 60) || !ValidLabel(entry.Song, 160) || !ValidLabel(entry.Arrangement, 160))
            return false;
        var bass = entry.Instrument is "bass4" or "bass5";
        var trumpet = entry.Instrument == "trumpet";
        if (bass && entry.Feature == "chords" || trumpet && entry.Feature is ("chords" or "songs") ||
            !trumpet && entry.Feature == "long-tones")
            return false;

        if (entry.Kind == "activity")
            return entry.ActiveSeconds is >= 1 and <= 30 && entry.Target is null && entry.Song is null && entry.Arrangement is null;
        if (entry.ActiveSeconds != 0 || (entry.Feature != "songs" && (entry.Song is not null || entry.Arrangement is not null)))
            return false;

        return entry.Kind switch
        {
            "chord-verified" => !bass && (entry.Feature is "chords" or "songs") && !string.IsNullOrWhiteSpace(entry.Target),
            "note-verified" => (entry.Feature is "notes" or "long-tones" || bass && entry.Feature == "songs") && !string.IsNullOrWhiteSpace(entry.Target),
            "song-started" or "song-finished" => entry.Feature == "songs" && !string.IsNullOrWhiteSpace(entry.Song) && entry.Target is null,
            _ => false
        };
    }

    private static bool ValidLabel(string? value, int maximum) => value is null ||
        (value.Length <= maximum && !value.Any(char.IsControl));

    public static string InstrumentName(string instrument) => instrument switch
    {
        "guitar" => "Guitar", "piano" => "Keyboard", "bass4" => "4-string bass", "bass5" => "5-string bass",
        "trumpet" => "B♭ trumpet",
        _ => instrument
    };
}

internal sealed class PracticeErrorLogging(RequestDelegate next)
{
    private static readonly object Logged = new();

    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
            if (context.Response.StatusCode >= 500)
                Record(context, context.Response.StatusCode, "Server response");
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // There is no response to send once the browser disconnects.
        }
        catch (BadHttpRequestException error) when (!context.Response.HasStarted && error.StatusCode < 500)
        {
            context.Response.StatusCode = error.StatusCode;
            await context.Response.WriteAsJsonAsync(new { error = "Practice Room could not read the request." });
        }
        catch (Exception error)
        {
            Record(context, StatusCodes.Status500InternalServerError, "Unhandled exception", error);
            if (context.Response.HasStarted)
                throw;
            context.Response.Clear();
            context.Response.StatusCode = StatusCodes.Status500InternalServerError;
            context.Response.Headers.CacheControl = "no-store";
            await context.Response.WriteAsJsonAsync(new { error = "Practice Room encountered a server error.", traceId = context.TraceIdentifier });
        }
    }

    public static void Record(HttpContext context, int status, string source, Exception? error = null)
    {
        if (!context.Items.TryAdd(Logged, true))
            return;
        var route = (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText ?? "Request middleware";
        var method = context.Request.Method is "GET" or "POST" or "HEAD" ? context.Request.Method : "HTTP";
        var stack = error is null ? null : new StackTrace(error, fNeedFileInfo: false).ToString();
        try
        {
            context.RequestServices.GetRequiredService<PracticeStore>().Record(new ErrorEntry(
                DateTimeOffset.UtcNow.ToUnixTimeSeconds(), status, $"{method} {route}", source, context.TraceIdentifier,
                error?.GetType().FullName, stack is { Length: > 6000 } ? stack[..6000] : stack));
        }
        catch (Exception storeError) when (storeError is SqliteException or IOException or UnauthorizedAccessException)
        {
            context.RequestServices.GetRequiredService<ILogger<PracticeErrorLogging>>()
                .LogError("Could not save Practice Room error {TraceId}. Status {Status}, source {Source}, storage error {StorageError}.",
                    context.TraceIdentifier, status, source, storeError.GetType().Name);
        }
    }
}
