using Veyra.Core.LogQueries;
using Veyra.Core.Traces;
using Veyra.Query.Logs;

namespace Veyra.Query.Traces;

/// <summary>
/// Turns the terms of Explore's query into the trace query's filters, and ANDs them with those given as parameters
/// (ADR 0058), as <see cref="LogQueryFilters"/> does for logs. Words and phrases are looked for in the request's name.
/// An attribute matches a trace when any of its spans carries it, since a statement or a host a request called is on a
/// child span; the route keeps to the request's own span, its root, as the service, status, and duration do.
/// </summary>
/// <remarks>
/// The terms a trace cannot use, such as <c>level:</c>, are refused before this runs (see
/// <see cref="Explore.ExploreTerms"/>); here they are passed over. Terms that exclude each other, or the parameters,
/// leave a query that matches no trace, written as no environment at all.
/// </remarks>
internal static class TraceQueryTerms
{
    /// <summary>Adds a query's terms to the filters of a trace request.</summary>
    /// <param name="query">The filters from the request's parameters.</param>
    /// <param name="terms">The parsed terms of its <c>q</c>.</param>
    /// <returns>The query with both; the same instance without terms.</returns>
    public static TraceQuery Apply(TraceQuery query, IReadOnlyList<LogQueryTerm> terms)
    {
        ArgumentNullException.ThrowIfNull(query);
        ArgumentNullException.ThrowIfNull(terms);

        if (terms.Count == 0)
        {
            return query;
        }

        var nothing = false;
        var services = Narrow(query.Services, Values(terms, LogQueryField.Service), ref nothing);
        var environments = Narrow(query.Environments, Values(terms, LogQueryField.Environment), ref nothing);
        var hosts = Narrow(query.Hosts, Values(terms, LogQueryField.Host), ref nothing);
        var traceId = One(query.TraceId, Values(terms, LogQueryField.Trace), ref nothing);
        var attributes = Attributes(
            query.Attributes,
            terms.Where(term => term.Field == LogQueryField.Attribute && IsRootKey(term.Key)).ToList(),
            ref nothing);
        var spanAttributes = terms
            .Where(term => term.Field == LogQueryField.Attribute && !IsRootKey(term.Key))
            .Select(term => new KeyValuePair<string, string>(term.Key!, term.Value))
            .Distinct()
            .ToList();
        var words = Values(terms, LogQueryField.Text);

        return query with
        {
            Services = services,
            Environments = nothing ? [] : environments,
            Hosts = hosts,
            TraceId = traceId,
            Attributes = attributes,
            SpanAttributes = spanAttributes.Count == 0
                ? query.SpanAttributes
                : [.. query.SpanAttributes ?? [], .. spanAttributes],
            Words = words.Count == 0 ? query.Words : [.. query.Words ?? [], .. words],
        };
    }

    /// <summary>Whether a query's filters exclude each other, so no trace can match.</summary>
    /// <param name="query">The query from <see cref="Apply"/>.</param>
    /// <returns><see langword="true"/> when it matches nothing.</returns>
    public static bool MatchesNothing(TraceQuery query)
    {
        ArgumentNullException.ThrowIfNull(query);

        return query.Environments is { Count: 0 };
    }

    private static List<string> Values(IReadOnlyList<LogQueryTerm> terms, LogQueryField field) =>
        terms.Where(term => term.Field == field).Select(term => term.Value).ToList();

    // Keeps the values both allow; given without values, or wanted without, the other stands alone.
    private static IReadOnlyList<string>? Narrow(IReadOnlyList<string>? given, List<string> wanted, ref bool nothing)
    {
        if (wanted.Count == 0)
        {
            return given;
        }

        if (given is null)
        {
            return wanted.Distinct(StringComparer.Ordinal).ToList();
        }

        var both = given.Where(wanted.Contains).Distinct(StringComparer.Ordinal).ToList();
        nothing |= both.Count == 0;

        return both;
    }

    // A trace is one value; two different ones exclude each other. IDs are compared in lower case.
    private static string? One(string? given, List<string> wanted, ref bool nothing)
    {
        var values = wanted
            .Prepend(given)
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Select(value => value!.Trim().ToLowerInvariant())
            .Distinct(StringComparer.Ordinal)
            .ToList();

        nothing |= values.Count > 1;

        return values.Count == 0 ? given : values[0];
    }

    // The attributes that name the request itself, so they keep to its root span as the service does.
    private static bool IsRootKey(string? key) => key is "http.route";

    private static IReadOnlyDictionary<string, string>? Attributes(
        IReadOnlyDictionary<string, string>? given,
        List<LogQueryTerm> wanted,
        ref bool nothing)
    {
        if (wanted.Count == 0)
        {
            return given;
        }

        var attributes = given is null
            ? new Dictionary<string, string>(StringComparer.Ordinal)
            : new Dictionary<string, string>(given, StringComparer.Ordinal);

        foreach (var term in wanted)
        {
            if (attributes.TryGetValue(term.Key!, out var value)
                && !string.Equals(value, term.Value, StringComparison.Ordinal))
            {
                nothing = true;
            }

            attributes[term.Key!] = term.Value;
        }

        return attributes;
    }
}
