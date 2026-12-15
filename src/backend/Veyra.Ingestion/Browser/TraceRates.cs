namespace Veyra.Ingestion.Browser;

/// <summary>
/// The share of clicks a browser app traces, per action (ADR 0086): enough for about 30 traces of each action an hour,
/// all of them together at most 60 a minute, unless an Admin fixed the app's rate. Pure.
/// </summary>
/// <param name="DefaultRate">The rate of an action not in <paramref name="Rates"/>, from 0 to 1.</param>
/// <param name="Rates">The rate of each action Veyra has seen clicked, from 0 to 1.</param>
internal sealed record TraceRates(double DefaultRate, IReadOnlyDictionary<string, double> Rates)
{
    /// <summary>How many traces of each action an hour the rates aim at.</summary>
    public const double TargetPerHour = 30;

    /// <summary>How many traces a minute an app's rates add up to at most.</summary>
    public const double MostPerMinute = 60;

    /// <summary>The least rate of an action: one click in a thousand.</summary>
    public const double LeastRate = 0.001;

    /// <summary>The rate of an action Veyra has not seen clicked yet.</summary>
    public const double UnseenRate = 0.1;

    /// <summary>Works out an app's rates.</summary>
    /// <param name="clicksPerHour">How many clicks of each action an hour Veyra estimates.</param>
    /// <param name="fixedPercent">The app's rate an Admin fixed, from 0 to 100, or null for Veyra to adjust it.</param>
    /// <returns>The rates.</returns>
    public static TraceRates For(IReadOnlyDictionary<string, double> clicksPerHour, double? fixedPercent)
    {
        ArgumentNullException.ThrowIfNull(clicksPerHour);

        if (fixedPercent is { } percent)
        {
            return new TraceRates(Math.Clamp(percent / 100, 0, 1), new Dictionary<string, double>());
        }

        var rates = clicksPerHour
            .Where(pair => pair.Value > 0)
            .ToDictionary(
                pair => pair.Key,
                pair => Math.Clamp(TargetPerHour / pair.Value, LeastRate, 1),
                StringComparer.Ordinal);
        var perMinute = rates.Sum(pair => pair.Value * clicksPerHour[pair.Key]) / 60;

        // Many busy actions together would send more than the app's share; each gives up the same part.
        if (perMinute > MostPerMinute)
        {
            var scale = MostPerMinute / perMinute;

            foreach (var action in rates.Keys.ToList())
            {
                rates[action] = Math.Max(LeastRate, rates[action] * scale);
            }
        }

        return new TraceRates(UnseenRate, rates);
    }
}
