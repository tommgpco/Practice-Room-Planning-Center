namespace PracticeRoom.Tests;

public sealed class PlanningCenterClientTests : IDisposable
{
    private readonly HttpClient http = new(new PlanningCenterTestCatalog())
    {
        BaseAddress = new Uri("https://api.planningcenteronline.com/")
    };

    [Fact]
    public async Task IdentityContainsTheOrganizationAndPersonFromTheCatalog()
    {
        var client = CreateClient();
        var identity = await client.ReadIdentity(Session(), CancellationToken.None);

        Assert.Equal("4001:401", identity.Key);
        Assert.Equal("Test Musician", identity.Name);
    }

    [Fact]
    public async Task SongCatalogCanReadTheNextPage()
    {
        var client = CreateClient();
        var session = Session();

        var first = await client.ListSongs(session, 0, CancellationToken.None);
        Assert.Equal(new[] { "102", "101" }, first.Songs.Select(song => song.Id));
        Assert.Equal(2, first.NextOffset);

        var next = await client.ListSongs(session, first.NextOffset.GetValueOrDefault(), CancellationToken.None);
        Assert.Equal("Sunday Rehearsal", Assert.Single(next.Songs).Title);
        Assert.Null(next.NextOffset);
    }

    [Fact]
    public async Task ArrangementsKeepTheChartAndSectionRepeatsAndExcludeArchivedEntries()
    {
        var client = CreateClient();
        var session = Session();
        var available = await client.ListArrangements(session, 101, CancellationToken.None);

        Assert.Collection(available,
            chart => Assert.Equal(new ArrangementSummary("1001", "Acoustic", "G", true), chart),
            attachment => Assert.Equal(new ArrangementSummary("1002", "PDF chart", "G", false), attachment));

        var practice = await client.ReadArrangement(session, 101, 1001, CancellationToken.None);
        Assert.Equal("First Light", practice.Title);
        Assert.Equal("G", practice.Key);
        Assert.Equal(84, practice.Bpm);
        Assert.Contains("[G]", practice.Chart);
        Assert.Equal(new[] { "Verse 1", "Chorus 1", "Verse 1", "Chorus 1" }, practice.Sequence);
    }

    private PlanningCenterClient CreateClient() =>
        new(http, new PlanningCenterOptions(PlanningCenterTestCatalog.Credential, PlanningCenterTestCatalog.Credential, "PracticeRoom.Tests"));

    private static PlanningCenterSession Session() =>
        new("test-catalog-access-token", null, DateTimeOffset.UtcNow.AddHours(1));

    public void Dispose() => http.Dispose();
}
