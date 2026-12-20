using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

internal static class PracticeFeedback
{
    private const string RatePolicy = "PracticeRoomFeedback";

    public static void ConfigureRateLimit(RateLimiterOptions options, Uri origin)
    {
        options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
        var expectedOrigin = origin.GetLeftPart(UriPartial.Authority);
        options.AddPolicy(RatePolicy, context => FromOrigin(context, expectedOrigin)
            ? RateLimitPartition.GetFixedWindowLimiter(context.Connection.RemoteIpAddress?.ToString() ?? "unknown", _ =>
                new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(10), QueueLimit = 0 })
            : RateLimitPartition.GetNoLimiter("other-origin"));
    }

    public static void MapEndpoints(WebApplication app, Uri origin)
    {
        var feedback = app.MapGroup("/api/feedback");
        feedback.MapGet("/status", () => Results.NoContent());
        var expectedOrigin = origin.GetLeftPart(UriPartial.Authority);
        feedback.MapPost("", (HttpContext context, FeedbackSubmission submission, PracticeStore store) =>
        {
            if (!FromOrigin(context, expectedOrigin))
                return Results.StatusCode(StatusCodes.Status403Forbidden);
            var message = submission.Message?.Trim();
            if (submission.Id == Guid.Empty || message is null || message.Length is < 1 or > 2000 ||
                message.Any(c => char.IsControl(c) && c is not ('\r' or '\n' or '\t')))
                return Results.BadRequest(new { error = "Enter feedback between 1 and 2,000 characters." });

            var replyTo = PracticeMailSettings.Address(submission.Email);
            if (!string.IsNullOrWhiteSpace(submission.Email) && replyTo is null)
                return Results.BadRequest(new { error = "Enter a valid email address or leave the email field blank." });

            store.QueueFeedback(submission.Id, message.ReplaceLineEndings("\n"), replyTo?.Address, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            return Results.Accepted();
        }).WithMetadata(new RequestSizeLimitAttribute(24 * 1024)).RequireRateLimiting(RatePolicy);
    }

    private static bool FromOrigin(HttpContext context, string origin) =>
        string.Equals(context.Request.Headers.Origin.ToString(), origin, StringComparison.OrdinalIgnoreCase);

    private sealed record FeedbackSubmission(Guid Id, string? Message, string? Email);
}
