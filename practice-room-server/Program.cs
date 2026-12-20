using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.Caching.Memory;

var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    WebRootPath = Path.Combine(AppContext.BaseDirectory, "wwwroot")
});

var origin = ReadOrigin(builder.Configuration["PracticeRoom:Origin"] ?? "http://localhost:5081");
var testCatalog = builder.Configuration.GetValue<bool>("PracticeRoom:UseTestCatalog");
if (testCatalog && (!builder.Environment.IsDevelopment() || !origin.IsLoopback))
    throw new InvalidOperationException("The Planning Center test catalog requires Development and a localhost origin.");
if (testCatalog)
    builder.WebHost.UseUrls(origin.GetLeftPart(UriPartial.Authority));
else if (string.IsNullOrWhiteSpace(builder.Configuration["urls"]))
    builder.WebHost.UseUrls("http://localhost:5081");

var userAgent = builder.Configuration["PlanningCenter:UserAgent"] ?? "PracticeRoom/1.0 (https://tommgpco.github.io/)";
var settings = testCatalog
    ? new PlanningCenterOptions(PlanningCenterTestCatalog.Credential, PlanningCenterTestCatalog.Credential, userAgent)
    : new PlanningCenterOptions(builder.Configuration["PlanningCenter:ClientId"]?.Trim() ?? "",
        builder.Configuration["PlanningCenter:ClientSecret"]?.Trim() ?? "", userAgent);
HttpMessageHandler CreatePlanningCenterHandler() => testCatalog
    ? new PlanningCenterTestCatalog()
    : new HttpClientHandler { AllowAutoRedirect = false };

builder.Services.AddSingleton(settings);
builder.Services.AddSingleton(new PracticeStore(PracticeActivity.DatabasePath(builder, testCatalog)));
builder.Services.AddHostedService(services => new PracticeEmailJobs(services.GetRequiredService<PracticeStore>(),
    testCatalog ? null : PracticeMailSettings.Read(builder.Configuration), services.GetRequiredService<ILogger<PracticeEmailJobs>>()));
builder.Services.AddMemoryCache();
builder.Services.AddAuthorization(PracticeActivity.ConfigureAuthorization);
builder.Services.AddRateLimiter(options => PracticeFeedback.ConfigureRateLimit(options, origin));
builder.Services.AddHttpClient<PlanningCenterClient>(client =>
{
    client.BaseAddress = new Uri("https://api.planningcenteronline.com/");
    client.DefaultRequestHeaders.UserAgent.ParseAdd(settings.UserAgent);
    client.Timeout = TimeSpan.FromSeconds(20);
}).ConfigurePrimaryHttpMessageHandler(CreatePlanningCenterHandler);

const string cookieScheme = CookieAuthenticationDefaults.AuthenticationScheme;
const string providerScheme = "PlanningCenter";
const string callbackPath = "/auth/planning-center/callback";
const string testAuthorizationPath = "/auth/planning-center/test-authorize";
var auth = builder.Services.AddAuthentication(cookieScheme).AddCookie(options =>
{
    options.Cookie.Name = "PracticeRoom.Session";
    options.Cookie.HttpOnly = true;
    options.Cookie.SameSite = SameSiteMode.Lax;
    options.Cookie.SecurePolicy = origin.Scheme == "https" ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
    options.ExpireTimeSpan = PlanningCenterSession.Duration;
    options.SlidingExpiration = false;
    options.Events.OnRedirectToLogin = context =>
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return context.Response.WriteAsync("Connect Planning Center in Practice Room to continue.");
    };
    options.Events.OnRedirectToAccessDenied = context =>
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return context.Response.WriteAsync("This Planning Center account does not have access to the admin page.");
    };
});

if (settings.Enabled)
{
    auth.AddOAuth(providerScheme, options =>
    {
        options.SignInScheme = cookieScheme;
        options.ClientId = settings.ClientId;
        options.ClientSecret = settings.ClientSecret;
        options.CallbackPath = callbackPath;
        options.AuthorizationEndpoint = testCatalog
            ? new Uri(origin, testAuthorizationPath).AbsoluteUri
            : "https://api.planningcenteronline.com/oauth/authorize";
        options.TokenEndpoint = "https://api.planningcenteronline.com/oauth/token";
        options.Scope.Add("services");
        options.UsePkce = true;
        options.SaveTokens = false;
        options.Backchannel = new HttpClient(CreatePlanningCenterHandler())
        {
            Timeout = TimeSpan.FromSeconds(20)
        };
        options.Backchannel.DefaultRequestHeaders.UserAgent.ParseAdd(settings.UserAgent);
        options.Events.OnCreatingTicket = async context =>
        {
            var value = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var http = context.HttpContext;
            var session = new PlanningCenterSession(
                context.AccessToken!,
                context.RefreshToken,
                DateTimeOffset.UtcNow.AddSeconds(TokenLifetime(context.TokenResponse.ExpiresIn)));
            var client = http.RequestServices.GetRequiredService<PlanningCenterClient>();
            try
            {
                session.Identity = await client.ReadIdentity(session, http.RequestAborted);
            }
            catch (Exception error) when (error is PlanningCenterException or HttpRequestException or JsonException ||
                error is OperationCanceledException && !http.RequestAborted.IsCancellationRequested)
            {
                PracticeErrorLogging.Record(http, error is PlanningCenterException provider ? provider.Status : 502,
                    "Planning Center account lookup", error);
            }
            http.RequestServices.GetRequiredService<IMemoryCache>().Set(value, session, PlanningCenterSession.Duration);
            context.Identity!.AddClaim(new Claim(PlanningCenterSession.ClaimName, value));
        };
        options.Events.OnRemoteFailure = context =>
        {
            PracticeErrorLogging.Record(context.HttpContext, 400, "Planning Center sign-in", context.Failure);
            context.HandleResponse();
            context.Response.Redirect("/?planning-center=connection-error");
            return Task.CompletedTask;
        };
    });
}

var app = builder.Build();
app.Services.GetRequiredService<PracticeStore>().Initialize();
app.UseMiddleware<PracticeErrorLogging>();
app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/auth/planning-center"))
    {
        context.Response.Headers.CacheControl = "no-store";
        if (settings.Enabled &&
            !string.Equals(context.Request.Host.Value, origin.Authority, StringComparison.OrdinalIgnoreCase))
        {
            context.Response.StatusCode = 400;
            await context.Response.WriteAsync("Open Practice Room at its configured URL before connecting Planning Center.");
            return;
        }
        // The operator configures one public origin so reverse-proxied and local OAuth use the same redirect URI.
        if (settings.Enabled)
            context.Request.Scheme = origin.Scheme;
    }
    var statsPage = context.Request.Path.StartsWithSegments("/admin") || context.Request.Path.StartsWithSegments("/progress");
    if (context.Request.Path.StartsWithSegments("/api/planning-center") || context.Request.Path.StartsWithSegments("/api/practice") ||
        context.Request.Path.StartsWithSegments("/api/feedback") || statsPage)
        context.Response.Headers.CacheControl = "no-store";
    if (statsPage)
        context.Response.Headers.ContentSecurityPolicy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";
    await next();
});
app.UseDefaultFiles();
var staticTypes = new FileExtensionContentTypeProvider();
staticTypes.Mappings[".glb"] = "model/gltf-binary";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = staticTypes });
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

if (testCatalog)
    app.MapGet(testAuthorizationPath, (HttpRequest request) => PlanningCenterTestCatalog.Authorize(request, callbackPath));

app.MapGet("/auth/planning-center/connect", () => settings.Enabled
    ? Results.Challenge(new AuthenticationProperties { RedirectUri = "/?planning-center=connected" }, [providerScheme])
    : Results.Redirect("/?planning-center=setup-required"));

app.MapPost("/auth/planning-center/disconnect", async (HttpContext context, IMemoryCache cache) =>
{
    var expectedOrigin = origin.GetLeftPart(UriPartial.Authority);
    if (context.Request.Headers.TryGetValue("Origin", out var value) && value != expectedOrigin)
        return Results.StatusCode(403);
    if (PlanningCenterSession.Id(context) is { } id)
        cache.Remove(id);
    await context.SignOutAsync(cookieScheme);
    return Results.NoContent();
});

var api = app.MapGroup("/api/planning-center");
api.MapGet("/status", (HttpContext context, IMemoryCache cache) =>
    Results.Ok(new { enabled = settings.Enabled, connected = PlanningCenterSession.Find(context, cache) is not null, testCatalog }));

api.MapGet("/songs", (int? offset, HttpContext context, IMemoryCache cache, PlanningCenterClient client) =>
    ReadPlanningCenter(context, cache, session => client.ListSongs(session, Math.Max(0, offset ?? 0), context.RequestAborted)));

api.MapGet("/songs/{songId:long:min(1)}/arrangements", (long songId, HttpContext context, IMemoryCache cache, PlanningCenterClient client) =>
    ReadPlanningCenter(context, cache, session => client.ListArrangements(session, songId, context.RequestAborted)));

api.MapGet("/songs/{songId:long:min(1)}/arrangements/{arrangementId:long:min(1)}",
    (long songId, long arrangementId, HttpContext context, IMemoryCache cache, PlanningCenterClient client) =>
        ReadPlanningCenter(context, cache, session => client.ReadArrangement(session, songId, arrangementId, context.RequestAborted)));

PracticeActivity.MapEndpoints(app, origin);
PracticeFeedback.MapEndpoints(app, origin);
app.Run();

async Task<IResult> ReadPlanningCenter<T>(HttpContext context, IMemoryCache cache, Func<PlanningCenterSession, Task<T>> query)
{
    if (!settings.Enabled)
        return Results.Json(new { error = "Configure the Planning Center connection on the server." }, statusCode: 503);
    if (PlanningCenterSession.Find(context, cache) is not { } session)
        return Results.Json(new { error = "Connect your Planning Center account to continue." }, statusCode: 401);
    try
    {
        return Results.Ok(await query(session));
    }
    catch (PlanningCenterException error)
    {
        if (error.Status == 401 && PlanningCenterSession.Id(context) is { } id)
            cache.Remove(id);
        if (error.Status is 403 or 429 || error.Status >= 500)
            PracticeErrorLogging.Record(context, error.Status, "Planning Center request", error);
        return Results.Json(new { error = error.Message }, statusCode: error.Status);
    }
    catch (OperationCanceledException error) when (!context.RequestAborted.IsCancellationRequested)
    {
        PracticeErrorLogging.Record(context, 504, "Planning Center timeout", error);
        return Results.Json(new { error = "Planning Center took too long to respond. Try again." }, statusCode: 504);
    }
    catch (HttpRequestException error)
    {
        PracticeErrorLogging.Record(context, 502, "Planning Center unreachable", error);
        return Results.Json(new { error = "Planning Center is unreachable. Try again." }, statusCode: 502);
    }
    catch (JsonException error)
    {
        PracticeErrorLogging.Record(context, 502, "Planning Center response", error);
        return Results.Json(new { error = "Planning Center returned an unreadable response. Try again." }, statusCode: 502);
    }
}

static int TokenLifetime(string? value) =>
    int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out var seconds) && seconds > 0 ? seconds : 7200;

static Uri ReadOrigin(string value)
{
    if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
        (uri.Scheme != "https" && !(uri.Scheme == "http" && uri.IsLoopback)) ||
        uri.AbsolutePath != "/" || uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0)
        throw new InvalidOperationException("PracticeRoom:Origin must be an HTTPS origin or an HTTP localhost origin.");
    return uri;
}
