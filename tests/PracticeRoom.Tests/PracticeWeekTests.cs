namespace PracticeRoom.Tests;

public sealed class PracticeWeekTests
{
    [Theory]
    [InlineData(11, 59, 2, 23)]
    [InlineData(12, 0, 3, 2)]
    public void WeeklyReportBecomesDueAtEightAmInTheConfiguredZone(int hour, int minute, int month, int day)
    {
        var eastern = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var now = new DateTimeOffset(2026, 3, 9, hour, minute, 0, TimeSpan.Zero);

        var week = PracticeWeek.LatestDue(now, eastern);

        Assert.Equal(new DateOnly(2026, month, day), week.FirstDay);
        Assert.Equal(week.FirstDay.AddDays(6), week.LastDay);
    }

    [Fact]
    public void ReportingWindowTracksLocalMidnightAcrossDaylightSaving()
    {
        var eastern = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        var now = new DateTimeOffset(2026, 3, 9, 12, 0, 0, TimeSpan.Zero);

        var week = PracticeWeek.LatestDue(now, eastern);

        Assert.Equal(new DateTimeOffset(2026, 3, 2, 5, 0, 0, TimeSpan.Zero).ToUnixTimeSeconds(), week.Start);
        Assert.Equal(167 * 60 * 60, week.End - week.Start);
        Assert.Equal("Practice Room metrics, 2026-03-02 to 2026-03-08", week.Subject);
    }
}
