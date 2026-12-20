using Microsoft.Data.Sqlite;

internal sealed record QueuedEmail(string Id, string Kind, string Subject, string Body, string? ReplyTo, int Attempts, string Lease);

internal sealed partial class PracticeStore
{
    private const long ErrorRetentionSeconds = 90L * 24 * 60 * 60;

    public void QueueFeedback(Guid id, string message, string? replyTo, long now)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        Enqueue(transaction, $"feedback-{id:N}", "Feedback", "Practice Room feedback", message, replyTo, now);
        transaction.Commit();
    }

    public void ScheduleWeeklyEmail(PracticeWeek week, long now)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        const string job = "weekly-metrics";
        var previousWeek = LastRun(transaction, job);
        if (previousWeek >= week.End)
            return;
        if (previousWeek is not null)
        {
            var usage = ReadUsage(connection, transaction, week.Start, week.End);
            Enqueue(transaction, $"metrics-{week.End}", "Weekly metrics", week.Subject, week.Format(usage), null, now);
        }
        // On first configuration, wait for the next scheduled report.
        SaveRun(transaction, job, week.End);
        transaction.Commit();
    }

    public int CleanErrorLogs(long now)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        const string job = "error-log-cleanup";
        var cutoff = now - ErrorRetentionSeconds;
        if (LastRun(transaction, job) > cutoff)
            return 0;

        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "DELETE FROM error_logs WHERE at < $cutoff;";
        command.Parameters.AddWithValue("$cutoff", cutoff);
        var deleted = command.ExecuteNonQuery();
        SaveRun(transaction, job, now);
        transaction.Commit();
        return deleted;
    }

    public QueuedEmail? ClaimEmail(long now)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        var lease = Guid.NewGuid().ToString("N");
        command.CommandText = """
            UPDATE email_outbox SET lease_token = $lease, lease_until = $expires, attempts = attempts + 1
            WHERE id = (
                SELECT id FROM email_outbox WHERE sent_at IS NULL AND next_attempt <= $now AND lease_until <= $now
                ORDER BY next_attempt, id LIMIT 1
            )
            RETURNING id, kind, subject, body, reply_to, attempts;
            """;
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$expires", now + 120);
        command.Parameters.AddWithValue("$lease", lease);
        using var reader = command.ExecuteReader();
        return reader.Read() ? new QueuedEmail(reader.GetString(0), reader.GetString(1), reader.GetString(2),
            reader.GetString(3), Optional(reader, 4), reader.GetInt32(5), lease) : null;
    }

    public void MarkEmailSent(QueuedEmail email, long now)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE email_outbox SET sent_at = $now, body = NULL, reply_to = NULL, lease_token = NULL, lease_until = 0
            WHERE id = $id AND lease_token = $lease;
            """;
        command.Parameters.AddWithValue("$now", now);
        command.Parameters.AddWithValue("$id", email.Id);
        command.Parameters.AddWithValue("$lease", email.Lease);
        command.ExecuteNonQuery();
    }

    public void RetryEmail(QueuedEmail email, long now)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            UPDATE email_outbox SET next_attempt = $next, lease_token = NULL, lease_until = 0
            WHERE id = $id AND lease_token = $lease;
            """;
        var retryMinutes = Math.Min(360, 1 << Math.Min(email.Attempts, 9));
        command.Parameters.AddWithValue("$next", now + retryMinutes * 60L);
        command.Parameters.AddWithValue("$id", email.Id);
        command.Parameters.AddWithValue("$lease", email.Lease);
        command.ExecuteNonQuery();
    }

    private static void Enqueue(SqliteTransaction transaction, string id, string kind, string subject, string body, string? replyTo, long now)
    {
        using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO email_outbox (id, kind, subject, body, reply_to, next_attempt)
            VALUES ($id, $kind, $subject, $body, $replyTo, $now)
            ON CONFLICT (id) DO NOTHING;
            """;
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$kind", kind);
        command.Parameters.AddWithValue("$subject", subject);
        command.Parameters.AddWithValue("$body", body);
        AddOptional(command, "$replyTo", replyTo);
        command.Parameters.AddWithValue("$now", now);
        command.ExecuteNonQuery();
    }

    private static long? LastRun(SqliteTransaction transaction, string name)
    {
        using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT last_run FROM scheduled_jobs WHERE name = $name;";
        command.Parameters.AddWithValue("$name", name);
        return command.ExecuteScalar() is long last ? last : null;
    }

    private static void SaveRun(SqliteTransaction transaction, string name, long now)
    {
        using var command = transaction.Connection!.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO scheduled_jobs (name, last_run) VALUES ($name, $now)
            ON CONFLICT (name) DO UPDATE SET last_run = excluded.last_run;
            """;
        command.Parameters.AddWithValue("$name", name);
        command.Parameters.AddWithValue("$now", now);
        command.ExecuteNonQuery();
    }
}
