using System.Globalization;
using System.Text;
using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Data.Sqlite;
using MimeKit;

internal sealed record PracticeMailSettings(string Host, int Port, SecureSocketOptions Security, MailboxAddress From,
    MailboxAddress To, string? Username, string? Password, TimeZoneInfo MetricsTimeZone)
{
    public static PracticeMailSettings? Read(IConfiguration configuration)
    {
        var settings = configuration.GetSection("PracticeRoom:Email");
        var host = settings["SmtpHost"]?.Trim();
        if (string.IsNullOrEmpty(host))
            return null;
        var from = Address(settings["From"]) ?? throw new InvalidOperationException("PracticeRoom:Email:From must be an email address.");
        var to = Address(settings["To"] ?? "support@macgrawworks.com")
            ?? throw new InvalidOperationException("PracticeRoom:Email:To must be an email address.");
        var mode = settings["SmtpSecurity"] ?? "StartTls";
        if (!Enum.TryParse<SecureSocketOptions>(mode, ignoreCase: true, out var security) ||
            security is not (SecureSocketOptions.StartTls or SecureSocketOptions.SslOnConnect))
            throw new InvalidOperationException("PracticeRoom:Email:SmtpSecurity must be StartTls or SslOnConnect.");
        var port = settings.GetValue<int?>("SmtpPort") ?? (security == SecureSocketOptions.StartTls ? 587 : 465);
        if (port is < 1 or > 65535)
            throw new InvalidOperationException("PracticeRoom:Email:SmtpPort must be a valid TCP port.");
        var username = settings["SmtpUsername"]?.Trim();
        var password = settings["SmtpPassword"];
        if (string.IsNullOrEmpty(username) != string.IsNullOrEmpty(password))
            throw new InvalidOperationException("Set both PracticeRoom SMTP authentication fields for an authenticated relay.");
        var zone = TimeZoneInfo.FindSystemTimeZoneById(settings["MetricsTimeZone"] ?? "America/New_York");
        return new PracticeMailSettings(host, port, security, from, to, username, password, zone);
    }

    public static MailboxAddress? Address(string? value)
    {
        var trimmed = value?.Trim();
        return trimmed is { Length: > 0 and <= 254 } && !trimmed.Any(char.IsControl) &&
            MailboxAddress.TryParse(trimmed, out var address) && address.Address == trimmed && trimmed.Contains('@') ? address : null;
    }
}

internal sealed record PracticeWeek(DateOnly FirstDay, DateOnly LastDay, long Start, long End, string TimeZone)
{
    public string Subject => FormattableString.Invariant($"Practice Room metrics, {FirstDay:yyyy-MM-dd} to {LastDay:yyyy-MM-dd}");

    public static PracticeWeek LatestDue(DateTimeOffset now, TimeZoneInfo zone)
    {
        var localNow = TimeZoneInfo.ConvertTime(now, zone).DateTime;
        var monday = DateOnly.FromDateTime(localNow).AddDays(-(((int)localNow.DayOfWeek + 6) % 7));
        if (localNow < monday.ToDateTime(new TimeOnly(8, 0)))
            monday = monday.AddDays(-7);
        var first = monday.AddDays(-7);
        return new PracticeWeek(first, monday.AddDays(-1), Midnight(first, zone), Midnight(monday, zone), zone.Id);
    }

    public string Format(PracticeUsage usage)
    {
        var report = new StringBuilder().AppendLine(Subject).AppendLine(TimeZone).AppendLine()
            .AppendLine($"Active signed-in users  {usage.Totals.Users:N0}")
            .AppendLine($"Active time  {Duration(usage.Totals.ActiveSeconds)}")
            .AppendLine($"Chords verified  {usage.Totals.Chords:N0}")
            .AppendLine($"Songs started  {usage.Totals.SongsStarted:N0}")
            .AppendLine($"Walkthroughs finished  {usage.Totals.SongsFinished:N0}")
            .AppendLine().AppendLine("Feature usage");
        if (usage.Features.Count == 0)
            report.AppendLine("No signed-in activity this week.");
        foreach (var feature in usage.Features)
        {
            var name = feature.Feature == "long-tones" ? "Long tones" : CultureInfo.InvariantCulture.TextInfo.ToTitleCase(feature.Feature);
            var instrument = PracticeActivity.InstrumentName(feature.Instrument);
            var users = feature.Users == 1 ? "1 user" : $"{feature.Users:N0} users";
            report.AppendLine($"{name} · {instrument} · {users} · {Duration(feature.ActiveSeconds)}");
        }
        return report.ToString();
    }

    private static long Midnight(DateOnly day, TimeZoneInfo zone) =>
        new DateTimeOffset(TimeZoneInfo.ConvertTimeToUtc(day.ToDateTime(TimeOnly.MinValue), zone)).ToUnixTimeSeconds();

    private static string Duration(long seconds) => seconds >= 3600 ? $"{seconds / 3600:N0}h {seconds / 60 % 60}m" :
        seconds >= 60 ? $"{seconds / 60}m {seconds % 60}s" : $"{seconds}s";
}

internal sealed class PracticeEmailJobs(PracticeStore store, PracticeMailSettings? mail, ILogger<PracticeEmailJobs> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        do
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                var deleted = store.CleanErrorLogs(now.ToUnixTimeSeconds());
                if (deleted > 0)
                    logger.LogInformation("Removed {Count} Practice Room error logs past retention.", deleted);
                if (mail is not null)
                {
                    store.ScheduleWeeklyEmail(PracticeWeek.LatestDue(now, mail.MetricsTimeZone), now.ToUnixTimeSeconds());
                    await SendDue(mail, stoppingToken);
                }
            }
            catch (SqliteException error)
            {
                logger.LogError("Practice Room background jobs could not access SQLite. Error code {Code}.", error.SqliteErrorCode);
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task SendDue(PracticeMailSettings settings, CancellationToken stoppingToken)
    {
        for (var count = 0; count < 4; count++)
        {
            if (store.ClaimEmail(DateTimeOffset.UtcNow.ToUnixTimeSeconds()) is not { } email)
                return;
            try
            {
                await Send(settings, email, stoppingToken);
            }
            catch (Exception error) when (!stoppingToken.IsCancellationRequested)
            {
                var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
                store.RetryEmail(email, now);
                store.Record(new ErrorEntry(now, StatusCodes.Status502BadGateway, "SMTP delivery", email.Kind,
                    email.Id, error.GetType().FullName, null));
                return;
            }
            store.MarkEmailSent(email, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        }
    }

    private static async Task Send(PracticeMailSettings settings, QueuedEmail email, CancellationToken stoppingToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(25));
        var cancellation = timeout.Token;
        var sender = settings.From.Address;
        using var message = new MimeMessage
        {
            Subject = email.Subject,
            MessageId = $"{email.Id}@{sender[(sender.LastIndexOf('@') + 1)..]}",
            Body = new TextPart("plain") { Text = email.Body }
        };
        message.From.Add(settings.From);
        message.To.Add(settings.To);
        if (PracticeMailSettings.Address(email.ReplyTo) is { } replyTo)
            message.ReplyTo.Add(replyTo);

        using var client = new SmtpClient();
        await client.ConnectAsync(settings.Host, settings.Port, settings.Security, cancellation);
        if (!string.IsNullOrEmpty(settings.Username))
            await client.AuthenticateAsync(settings.Username, settings.Password!, cancellation);
        var result = await client.SendAsync(new SendRequest(message), cancellation);
        if (result is not SmtpSendResult { StatusCode: SmtpStatusCode.Ok } || result.AcceptedRecipients.Count != 1)
            throw new InvalidOperationException("The SMTP relay did not accept the queued message.");
    }
}
