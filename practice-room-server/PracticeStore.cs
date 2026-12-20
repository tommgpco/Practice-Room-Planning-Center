using Microsoft.Data.Sqlite;

internal sealed record PracticeEvent(Guid EventId, string Kind, string Feature, string Instrument, string? Tuning,
    string? Target, string? Song, string? Arrangement, int ActiveSeconds);
internal sealed record ErrorEntry(long At, int Status, string Operation, string Source, string TraceId,
    string? ExceptionType, string? Stack);
internal sealed record ProgressEntry(long At, string AccountKey, string Name, string Kind, string Feature,
    string Instrument, string? Tuning, string? Target, string? Song, string? Arrangement);
internal sealed record FeatureUsage(string Feature, string Instrument, long Users, long ActiveSeconds);
internal sealed record PracticeTotals(long Users, long ActiveSeconds, long Chords, long SongsStarted, long SongsFinished, long Notes);
internal sealed record PracticeUsage(PracticeTotals Totals, List<FeatureUsage> Features);
internal sealed record PracticeOverview(PracticeTotals Totals, List<FeatureUsage> Usage,
    List<ErrorEntry> Errors, List<ProgressEntry> Progress);
internal sealed record PersonalProgress(PracticeUsage Usage, List<ProgressEntry> Entries);

internal sealed partial class PracticeStore(string path)
{
    public const int PageSize = 50;
    private readonly string _connectionString = new SqliteConnectionStringBuilder
    {
        DataSource = path,
        DefaultTimeout = 3
    }.ToString();

    public void Initialize()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            PRAGMA journal_mode = WAL;

            CREATE TABLE IF NOT EXISTS practice_events (
                id INTEGER PRIMARY KEY,
                at INTEGER NOT NULL,
                account_key TEXT NOT NULL,
                person_name TEXT NOT NULL,
                event_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                feature TEXT NOT NULL,
                instrument TEXT NOT NULL,
                tuning TEXT,
                target TEXT,
                song TEXT,
                arrangement TEXT,
                active_seconds INTEGER NOT NULL,
                UNIQUE (account_key, event_id)
            );
            CREATE INDEX IF NOT EXISTS ix_practice_events_at ON practice_events (at);
            CREATE INDEX IF NOT EXISTS ix_practice_progress_recent ON practice_events (at DESC, id DESC)
                WHERE kind <> 'activity';
            CREATE INDEX IF NOT EXISTS ix_practice_account_recent ON practice_events (account_key, at DESC, id DESC);

            CREATE TABLE IF NOT EXISTS error_logs (
                id INTEGER PRIMARY KEY,
                at INTEGER NOT NULL,
                status INTEGER NOT NULL,
                operation TEXT NOT NULL,
                source TEXT NOT NULL,
                trace_id TEXT NOT NULL,
                exception_type TEXT,
                stack TEXT
            );
            CREATE INDEX IF NOT EXISTS ix_error_logs_recent ON error_logs (at DESC, id DESC);

            CREATE TABLE IF NOT EXISTS scheduled_jobs (
                name TEXT PRIMARY KEY NOT NULL,
                last_run INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS email_outbox (
                id TEXT PRIMARY KEY NOT NULL,
                kind TEXT NOT NULL,
                subject TEXT NOT NULL,
                body TEXT,
                reply_to TEXT,
                next_attempt INTEGER NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                lease_until INTEGER NOT NULL DEFAULT 0,
                lease_token TEXT,
                sent_at INTEGER
            );
            CREATE INDEX IF NOT EXISTS ix_email_outbox_due ON email_outbox (next_attempt) WHERE sent_at IS NULL;
            """;
        command.ExecuteNonQuery();
    }

    public void Record(PracticeIdentity identity, PracticeEvent entry)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO practice_events (at, account_key, person_name, event_id, kind, feature, instrument,
                tuning, target, song, arrangement, active_seconds)
            VALUES ($at, $account, $name, $event, $kind, $feature, $instrument, $tuning, $target, $song, $arrangement, $seconds)
            ON CONFLICT (account_key, event_id) DO NOTHING;
            """;
        command.Parameters.AddWithValue("$at", DateTimeOffset.UtcNow.ToUnixTimeSeconds());
        command.Parameters.AddWithValue("$account", identity.Key);
        command.Parameters.AddWithValue("$name", identity.Name);
        command.Parameters.AddWithValue("$event", entry.EventId.ToString("N"));
        command.Parameters.AddWithValue("$kind", entry.Kind);
        command.Parameters.AddWithValue("$feature", entry.Feature);
        command.Parameters.AddWithValue("$instrument", entry.Instrument);
        AddOptional(command, "$tuning", entry.Tuning);
        AddOptional(command, "$target", entry.Target);
        AddOptional(command, "$song", entry.Song);
        AddOptional(command, "$arrangement", entry.Arrangement);
        command.Parameters.AddWithValue("$seconds", entry.ActiveSeconds);
        command.ExecuteNonQuery();
    }

    public void Record(ErrorEntry entry)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = """
            INSERT INTO error_logs (at, status, operation, source, trace_id, exception_type, stack)
            VALUES ($at, $status, $operation, $source, $trace, $exception, $stack);
            """;
        command.Parameters.AddWithValue("$at", entry.At);
        command.Parameters.AddWithValue("$status", entry.Status);
        command.Parameters.AddWithValue("$operation", entry.Operation);
        command.Parameters.AddWithValue("$source", entry.Source);
        command.Parameters.AddWithValue("$trace", entry.TraceId);
        AddOptional(command, "$exception", entry.ExceptionType);
        AddOptional(command, "$stack", entry.Stack);
        command.ExecuteNonQuery();
    }

    public PracticeOverview ReadOverview(long since, int errorPage, int progressPage)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction(deferred: true);
        var usage = ReadUsage(connection, transaction, since, long.MaxValue);
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT at, status, operation, source, trace_id, exception_type, stack
            FROM error_logs ORDER BY at DESC, id DESC LIMIT $limit OFFSET $errorOffset;

            SELECT at, account_key, person_name, kind, feature, instrument, tuning, target, song, arrangement
            FROM practice_events WHERE kind <> 'activity'
            ORDER BY at DESC, id DESC LIMIT $limit OFFSET $progressOffset;
            """;
        command.Parameters.AddWithValue("$limit", PageSize + 1);
        command.Parameters.AddWithValue("$errorOffset", (long)(errorPage - 1) * PageSize);
        command.Parameters.AddWithValue("$progressOffset", (long)(progressPage - 1) * PageSize);

        var errors = new List<ErrorEntry>();
        using var reader = command.ExecuteReader();
        while (reader.Read())
            errors.Add(new ErrorEntry(reader.GetInt64(0), reader.GetInt32(1), reader.GetString(2), reader.GetString(3),
                reader.GetString(4), Optional(reader, 5), Optional(reader, 6)));
        reader.NextResult();
        return new PracticeOverview(usage.Totals, usage.Features, errors, ReadProgressEntries(reader));
    }

    public PersonalProgress ReadPersonalProgress(PracticeIdentity identity, long since, int page)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction(deferred: true);
        var usage = ReadUsage(connection, transaction, since, long.MaxValue, identity.Key);
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            SELECT at, account_key, person_name, kind, feature, instrument, tuning, target, song, arrangement
            FROM practice_events WHERE account_key = $account AND at >= $since AND kind <> 'activity'
            ORDER BY at DESC, id DESC LIMIT $limit OFFSET $offset;
            """;
        command.Parameters.AddWithValue("$account", identity.Key);
        command.Parameters.AddWithValue("$since", since);
        command.Parameters.AddWithValue("$limit", PageSize + 1);
        command.Parameters.AddWithValue("$offset", (long)(page - 1) * PageSize);
        using var reader = command.ExecuteReader();
        return new PersonalProgress(usage, ReadProgressEntries(reader));
    }

    private static List<ProgressEntry> ReadProgressEntries(SqliteDataReader reader)
    {
        var progress = new List<ProgressEntry>();
        while (reader.Read())
            progress.Add(new ProgressEntry(reader.GetInt64(0), reader.GetString(1), reader.GetString(2), reader.GetString(3),
                reader.GetString(4), reader.GetString(5), Optional(reader, 6), Optional(reader, 7), Optional(reader, 8), Optional(reader, 9)));
        return progress;
    }

    private static PracticeUsage ReadUsage(SqliteConnection connection, SqliteTransaction transaction, long since, long until,
        string? account = null)
    {
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        var accountFilter = account is null ? "" : " AND account_key = $account";
        command.CommandText = $"""
            SELECT COUNT(DISTINCT account_key), COALESCE(SUM(active_seconds), 0),
                COUNT(CASE WHEN kind = 'chord-verified' THEN 1 END),
                COUNT(CASE WHEN kind = 'song-started' THEN 1 END),
                COUNT(CASE WHEN kind = 'song-finished' THEN 1 END),
                COUNT(CASE WHEN kind = 'note-verified' THEN 1 END)
            FROM practice_events WHERE at >= $since AND at < $until{accountFilter};

            SELECT feature, instrument, COUNT(DISTINCT account_key), SUM(active_seconds)
            FROM practice_events WHERE at >= $since AND at < $until{accountFilter}
            GROUP BY feature, instrument ORDER BY SUM(active_seconds) DESC, feature, instrument;
            """;
        command.Parameters.AddWithValue("$since", since);
        command.Parameters.AddWithValue("$until", until);
        if (account is not null)
            command.Parameters.AddWithValue("$account", account);
        using var reader = command.ExecuteReader();
        reader.Read();
        var totals = new PracticeTotals(reader.GetInt64(0), reader.GetInt64(1), reader.GetInt64(2), reader.GetInt64(3),
            reader.GetInt64(4), reader.GetInt64(5));
        reader.NextResult();
        var features = new List<FeatureUsage>();
        while (reader.Read())
            features.Add(new FeatureUsage(reader.GetString(0), reader.GetString(1), reader.GetInt64(2), reader.GetInt64(3)));
        return new PracticeUsage(totals, features);
    }

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(_connectionString);
        try
        {
            connection.Open();
            return connection;
        }
        catch
        {
            connection.Dispose();
            throw;
        }
    }

    private static void AddOptional(SqliteCommand command, string parameter, string? value) =>
        command.Parameters.AddWithValue(parameter, (object?)value ?? DBNull.Value);

    private static string? Optional(SqliteDataReader reader, int column) => reader.IsDBNull(column) ? null : reader.GetString(column);
}
