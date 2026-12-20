using Microsoft.Data.Sqlite;

namespace PracticeRoom.Tests;

public sealed class PracticeStoreTests : IDisposable
{
    private readonly DirectoryInfo directory = Directory.CreateTempSubdirectory("practice-room-tests-");
    private readonly PracticeIdentity musician = new("4001", "401", "Test Musician");
    private readonly PracticeStore store;

    public PracticeStoreTests()
    {
        store = new PracticeStore(Path.Combine(directory.FullName, "practice.db"));
        store.Initialize();
    }

    [Fact]
    public void PersonalProgressUsesThePersonAndOrganizationFromTheAccount()
    {
        var samePersonOtherOrganization = new PracticeIdentity("4002", "401", "Other organization");
        var otherPerson = new PracticeIdentity("4001", "402", "Other person");
        var ownNote = Note("C4");

        store.Record(musician, ownNote);
        store.Record(musician, ownNote);
        store.Record(musician, Activity(18));
        store.Record(samePersonOtherOrganization, ownNote with { Target = "D4" });
        store.Record(samePersonOtherOrganization, Activity(22));
        store.Record(otherPerson, Note("E4"));

        var personal = store.ReadPersonalProgress(musician, since: 0, page: 1);
        Assert.Equal(1, personal.Usage.Totals.Notes);
        Assert.Equal(18, personal.Usage.Totals.ActiveSeconds);
        Assert.Equal("C4", Assert.Single(personal.Entries).Target);
        var feature = Assert.Single(personal.Usage.Features);
        Assert.Equal(("long-tones", "trumpet", 18L), (feature.Feature, feature.Instrument, feature.ActiveSeconds));

        var admin = store.ReadOverview(since: 0, errorPage: 1, progressPage: 1);
        Assert.Equal(3, admin.Totals.Users);
        Assert.Equal(3, admin.Totals.Notes);
        Assert.Equal(40, admin.Totals.ActiveSeconds);
    }

    [Fact]
    public void CleanupRunsEveryNinetyDaysAndPreservesPracticeProgress()
    {
        const long retention = 90 * 24 * 60 * 60;
        var now = DateTimeOffset.UtcNow.AddYears(1).ToUnixTimeSeconds();
        store.Record(musician, Note("G4"));
        store.Record(new ErrorEntry(now - retention - 1, 500, "GET /sample", "Old failure", "old", null, null));
        store.Record(new ErrorEntry(now - retention, 500, "GET /sample", "At the cutoff", "cutoff", null, null));
        store.Record(new ErrorEntry(now, 500, "GET /sample", "Recent failure", "recent", null, null));

        Assert.Equal(1, store.CleanErrorLogs(now));
        Assert.Equal(0, store.CleanErrorLogs(now + retention - 1));
        Assert.Equal(1, store.CleanErrorLogs(now + retention));

        var overview = store.ReadOverview(since: 0, errorPage: 1, progressPage: 1);
        Assert.Equal("recent", Assert.Single(overview.Errors).TraceId);
        Assert.Equal("G4", Assert.Single(overview.Progress).Target);
        Assert.Equal("G4", Assert.Single(store.ReadPersonalProgress(musician, since: 0, page: 1).Entries).Target);
    }

    [Fact]
    public void FeedbackRetryPreservesTheOriginalSubmission()
    {
        const long now = 2_000_000_000;
        var id = Guid.NewGuid();
        store.QueueFeedback(id, "Please add another trumpet note.", "musician@example.invalid", now);
        store.QueueFeedback(id, "Duplicate submission.", null, now);

        var first = Assert.IsType<QueuedEmail>(store.ClaimEmail(now));
        Assert.Equal(1, first.Attempts);
        Assert.Null(store.ClaimEmail(now));
        store.RetryEmail(first, now);

        Assert.Null(store.ClaimEmail(now + 119));
        var retry = Assert.IsType<QueuedEmail>(store.ClaimEmail(now + 120));
        Assert.Equal(first.Id, retry.Id);
        Assert.Equal("Please add another trumpet note.", retry.Body);
        Assert.Equal("musician@example.invalid", retry.ReplyTo);
        Assert.Equal(2, retry.Attempts);
        store.MarkEmailSent(retry, now + 120);
        Assert.Null(store.ClaimEmail(now + 900));
    }

    private static PracticeEvent Note(string target) =>
        new(Guid.NewGuid(), "note-verified", "long-tones", "trumpet", null, target, null, null, 0);

    private static PracticeEvent Activity(int seconds) =>
        new(Guid.NewGuid(), "activity", "long-tones", "trumpet", null, null, null, null, seconds);

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        directory.Delete(recursive: true);
    }
}
