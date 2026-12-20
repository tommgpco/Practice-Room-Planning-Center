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
            chart => Assert.Equal(("1001", "Acoustic", "G", true), (chart.Id, chart.Name, chart.Key, chart.HasChart)),
            attachment => Assert.Equal(("1002", "PDF chart", "G", false), (attachment.Id, attachment.Name, attachment.Key, attachment.HasChart)));

        var practice = await client.ReadArrangement(session, 101, 1001, CancellationToken.None);
        Assert.Equal("First Light", practice.Title);
        Assert.Equal("G", practice.Key);
        Assert.Equal(84, practice.Bpm);
        Assert.Contains("[G]", practice.Chart);
        Assert.Equal(new[] { "Verse 1", "Chorus 1", "Verse 1", "Chorus 1" }, practice.Sequence);
    }

    [Fact]
    public async Task ArrangementCaposAreIncludedBeforeAndAfterLoadingTheChart()
    {
        var client = CreateClient();
        var session = Session();
        var songsWithArrayOfAlternates = await client.ListArrangements(session, 101, CancellationToken.None);
        var songsWithEncodedAlternates = await client.ListArrangements(session, 102, CancellationToken.None);

        var firstLight = Assert.Single(songsWithArrayOfAlternates[0].Keys);
        Assert.Equal("G", firstLight.StartingKey);
        Assert.Equal(new[] { new AlternateKey("F", "Capo 2"), new AlternateKey("C", "Capo 7") }, firstLight.AlternateKeys);
        Assert.Empty(songsWithArrayOfAlternates[1].Keys);

        var eveningPractice = Assert.Single(Assert.Single(songsWithEncodedAlternates).Keys);
        Assert.Equal("D", eveningPractice.StartingKey);
        var expected = new[] { new AlternateKey("C", "Capo 2"), new AlternateKey("G", "Capo 7") };
        Assert.Equal(expected, eveningPractice.AlternateKeys);
        var imported = await client.ReadArrangement(session, 102, 1004, CancellationToken.None);
        Assert.Equal(expected, Assert.Single(imported.Keys).AlternateKeys);
    }

    private PlanningCenterClient CreateClient() =>
        new(http, new PlanningCenterOptions(PlanningCenterTestCatalog.Credential, PlanningCenterTestCatalog.Credential, "PracticeRoom.Tests"));

    private static PlanningCenterSession Session() =>
        new("test-catalog-access-token", null, DateTimeOffset.UtcNow.AddHours(1));

    public void Dispose() => http.Dispose();
}
