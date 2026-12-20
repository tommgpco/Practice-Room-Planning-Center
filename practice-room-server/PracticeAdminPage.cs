using System.Globalization;
using System.Text;
using System.Text.Encodings.Web;

internal static class PracticeAdminPage
{
    private static StringBuilder StartPage(string title, string pageClass = "")
    {
        return new StringBuilder($$"""
            <!doctype html>
            <html lang="en">
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>{{title}}</title>
            <style>
              :root { color: #19302a; background: #f5f3ec; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; }
              body { margin: 0; }
              main { max-width: 75rem; margin: auto; padding: clamp(1rem, 4vw, 3rem); }
              a { color: #17493a; text-underline-offset: .18em; }
              a[aria-current] { font-weight: 750; }
              h1 { font: 500 clamp(2.25rem, 6vw, 3.5rem)/1.1 Georgia, serif; margin: .6rem 0 1rem; }
              h2 { font-size: 1.25rem; margin: 0 0 .6rem; }
              nav { display: flex; align-items: baseline; flex-wrap: wrap; gap: .8rem; }
              section { margin-top: 1.4rem; padding: 1rem; background: #fffdf7; border: 1px solid #d4ddd0; border-radius: .75rem; }
              p { margin: .4rem 0; }
              dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: .6rem; margin: .8rem 0; }
              dl div { background: #e6eee3; border-radius: .45rem; padding: .6rem .75rem; }
              dd { margin: 0; font-size: 1.4rem; font-weight: 700; }
              div.table { overflow: auto; }
              table { width: 100%; border-collapse: collapse; }
              th, td { padding: .55rem .7rem; text-align: left; vertical-align: top; border-bottom: 1px solid #d4ddd0; }
              th { background: #e6eee3; }
              td:first-child { white-space: nowrap; }
              small { display: block; color: #4e6258; }
              details { max-width: 36rem; }
              summary { cursor: pointer; }
              pre { white-space: pre-wrap; overflow-wrap: anywhere; }
              .pager { margin-top: .65rem; }
              @media (max-width: 540px) {
                .personal th, .personal td { padding: .5rem .42rem; }
                .personal td { overflow-wrap: anywhere; }
                .personal td:first-child { white-space: normal; }
              }
            </style>
            <body><main class="{{pageClass}}">
            <a href="/">Back to Practice Room</a>
            <h1>{{title}}</h1>
            """);
    }

    public static string Render(PracticeOverview overview, int days, int errorPage, int progressPage)
    {
        var html = StartPage("Practice Room Admin");
        MetricsPeriod(html, days, range => Link(range, errorPage, progressPage), "Usage metrics");
        html.Append("<p>Activity from users signed in with Planning Center.</p>");
        Metrics(html, overview.Totals, overview.Usage, includeUsers: true);
        Progress(html, overview.Progress, "User progress", includeAccount: true, progressPage, page => Link(days, errorPage, page));
        html.Append("</section><section id=\"errors\" aria-labelledby=\"errors-title\"><h2 id=\"errors-title\">Error logs</h2>");
        if (overview.Errors.Count == 0)
            html.Append("<p>No error logs on this page.</p>");
        else
        {
            html.Append("<div class=\"table\"><table><thead><tr><th>UTC time</th><th>Status</th><th>Operation</th><th>Details</th></tr></thead><tbody>");
            foreach (var row in overview.Errors.Take(PracticeStore.PageSize))
            {
                html.Append($"<tr><td>{Timestamp(row.At)}</td><td>{row.Status}</td><td>{Encode(row.Operation)}</td><td>{Encode(row.Source)}<small>Trace {Encode(row.TraceId)}</small>");
                if (row.ExceptionType is not null)
                    html.Append($"<details><summary>{Encode(row.ExceptionType)}</summary><pre>{Encode(row.Stack)}</pre></details>");
                html.Append("</td></tr>");
            }
            html.Append("</tbody></table></div>");
        }
        Pager(html, "Error log pages", "errors", errorPage, overview.Errors.Count > PracticeStore.PageSize,
            page => Link(days, page, progressPage));
        return html.Append("</section></main></body></html>").ToString();
    }

    public static string RenderPersonal(PersonalProgress progress, string name, int days, int page)
    {
        var html = StartPage("My Progress", "personal");
        html.Append($"<p>Signed in as {Encode(name)}.</p>");
        MetricsPeriod(html, days, range => PersonalLink(range, 1), "Practice totals");
        Metrics(html, progress.Usage.Totals, progress.Usage.Features, includeUsers: false);
        Progress(html, progress.Entries, "Practice history", includeAccount: false, page, next => PersonalLink(days, next));
        return html.Append("</section></main></body></html>").ToString();
    }

    private static void MetricsPeriod(StringBuilder html, int days, Func<int, string> link, string heading)
    {
        html.Append($"<section aria-labelledby=\"usage-title\"><h2 id=\"usage-title\">{heading}</h2><nav aria-label=\"Metrics period\">");
        foreach (var range in new[] { 7, 30, 90, 0 })
        {
            var current = range == days ? " aria-current=\"page\"" : "";
            var label = range == 0 ? "All time" : $"Last {range} days";
            html.Append($"<a href=\"{link(range)}\"{current}>{label}</a>");
        }
        html.Append("</nav>");
    }

    private static void Metrics(StringBuilder html, PracticeTotals totals, List<FeatureUsage> usage, bool includeUsers)
    {
        html.Append("<dl>");
        if (includeUsers)
            html.Append($"<div><dt>Active users</dt><dd>{totals.Users:N0}</dd></div>");
        html.Append($"""
            <div><dt>Active time</dt><dd>{Duration(totals.ActiveSeconds)}</dd></div>
            <div><dt>Notes verified</dt><dd>{totals.Notes:N0}</dd></div>
            <div><dt>Chords verified</dt><dd>{totals.Chords:N0}</dd></div>
            <div><dt>Started songs</dt><dd>{totals.SongsStarted:N0}</dd></div>
            <div><dt>Finished walkthroughs</dt><dd>{totals.SongsFinished:N0}</dd></div>
            </dl>
            """);
        if (usage.Count == 0)
        {
            html.Append("<p>No practice activity for this period.</p>");
            return;
        }
        html.Append("<div class=\"table\"><table><thead><tr><th>Feature</th><th>Instrument</th>");
        if (includeUsers)
            html.Append("<th>Users</th>");
        html.Append("<th>Active time</th></tr></thead><tbody>");
        foreach (var row in usage)
        {
            html.Append($"<tr><td>{Label(row.Feature)}</td><td>{Label(row.Instrument)}</td>");
            if (includeUsers)
                html.Append($"<td>{row.Users:N0}</td>");
            html.Append($"<td>{Duration(row.ActiveSeconds)}</td></tr>");
        }
        html.Append("</tbody></table></div>");
    }

    private static void Progress(StringBuilder html, List<ProgressEntry> entries, string heading, bool includeAccount,
        int currentPage, Func<int, string> link)
    {
        html.Append($"</section><section id=\"progress\" aria-labelledby=\"progress-title\"><h2 id=\"progress-title\">{heading}</h2>");
        if (entries.Count == 0)
            html.Append("<p>No progress entries on this page.</p>");
        else
        {
            html.Append("<div class=\"table\"><table><thead><tr><th>UTC time</th>");
            if (includeAccount)
                html.Append("<th>Account</th>");
            html.Append("<th>Event</th><th>Practice</th></tr></thead><tbody>");
            foreach (var row in entries.Take(PracticeStore.PageSize))
            {
                var activity = string.Join(" · ", new[] { row.Target, row.Song, row.Arrangement }.Where(value => !string.IsNullOrWhiteSpace(value)));
                html.Append($"<tr><td>{Timestamp(row.At)}</td>");
                if (includeAccount)
                    html.Append($"<td>{Encode(row.Name)}<small>{Encode(row.AccountKey)}</small></td>");
                html.Append($"<td>{Label(row.Kind)}</td><td>{Encode(activity)}<small>{Label(row.Feature)} · {Label(row.Instrument)}{Tuning(row.Tuning)}</small></td></tr>");
            }
            html.Append("</tbody></table></div>");
        }
        Pager(html, "Progress pages", "progress", currentPage, entries.Count > PracticeStore.PageSize, link);
    }

    private static void Pager(StringBuilder html, string name, string fragment, int page, bool next, Func<int, string> link)
    {
        if (page == 1 && !next)
            return;
        html.Append($"<nav class=\"pager\" aria-label=\"{name}\"><span>Page {page}</span>");
        if (page > 1)
            html.Append($"<a href=\"{link(page - 1)}#{fragment}\">Previous page</a>");
        if (next && page < int.MaxValue)
            html.Append($"<a href=\"{link(page + 1)}#{fragment}\">Next page</a>");
        html.Append("</nav>");
    }

    private static string Link(int days, int errorPage, int progressPage) =>
        FormattableString.Invariant($"/admin?days={days}&amp;errorPage={errorPage}&amp;progressPage={progressPage}");

    private static string PersonalLink(int days, int page) =>
        FormattableString.Invariant($"/progress?days={days}&amp;page={page}");

    private static string Timestamp(long seconds) =>
        DateTimeOffset.FromUnixTimeSeconds(seconds).ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture);

    private static string Duration(long seconds) => seconds switch
    {
        >= 3600 => $"{seconds / 3600:N0}h {seconds / 60 % 60}m",
        >= 60 => $"{seconds / 60}m {seconds % 60}s",
        _ => $"{seconds}s"
    };

    private static string Tuning(string? tuning) => tuning is null ? "" : $" · {Encode(tuning)}";
    private static string Encode(string? value) => HtmlEncoder.Default.Encode(value ?? "");
    private static string Label(string value) => value switch
    {
        "chords" => "Chords", "notes" => "Notes", "tuner" => "Tuner", "songs" => "Songs", "long-tones" => "Long tones",
        "guitar" or "piano" or "bass4" or "bass5" or "trumpet" => PracticeActivity.InstrumentName(value),
        "chord-verified" => "Chord verified", "note-verified" => "Note verified",
        "song-started" => "Song started", "song-finished" => "Walkthrough finished",
        _ => Encode(value)
    };
}
