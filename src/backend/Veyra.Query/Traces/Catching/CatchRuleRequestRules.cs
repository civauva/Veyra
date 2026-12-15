using System.Globalization;

namespace Veyra.Query.Traces.Catching;

/// <summary>What a catch rule asked for may be (ADR 0086). Pure.</summary>
internal static class CatchRuleRequestRules
{
    /// <summary>How long a rule catches when the request does not say.</summary>
    public const int DefaultMinutes = 30;

    /// <summary>The longest a rule may catch: a day.</summary>
    public const int MostMinutes = 1_440;

    /// <summary>The most traces a rule may catch.</summary>
    public const int MostTraces = 1_000;

    /// <summary>The highest threshold a rule may have: ten minutes.</summary>
    public const int MostSlowerThanMs = 600_000;

    private const int _longestName = 200;

    private const int _longestRoute = 300;

    /// <summary>Says what is wrong with a request, if anything.</summary>
    /// <param name="request">The request.</param>
    /// <returns>Why it is refused, or <see langword="null"/> when it may be made.</returns>
    public static string? Problem(CatchRuleRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);

        if (string.IsNullOrWhiteSpace(request.Service))
        {
            return "Name the browser app's service.";
        }

        if (string.IsNullOrWhiteSpace(request.Environment))
        {
            return "Name the browser app's environment.";
        }

        if (request.Action is { Length: > _longestName })
        {
            return $"An action's name is at most {_longestName} characters.";
        }

        if (request.Route is { Length: > _longestRoute })
        {
            return $"A route is at most {_longestRoute} characters.";
        }

        if (request.Minutes is < 1 or > MostMinutes)
        {
            return string.Create(
                CultureInfo.InvariantCulture,
                $"A rule catches for 1 to {MostMinutes:N0} minutes.");
        }

        if (request.MaxTraces is < 1 or > MostTraces)
        {
            return string.Create(CultureInfo.InvariantCulture, $"A rule catches 1 to {MostTraces:N0} traces.");
        }

        if (request.SlowerThanMs is < 1 or > MostSlowerThanMs)
        {
            return string.Create(
                CultureInfo.InvariantCulture,
                $"A rule's threshold is 1 to {MostSlowerThanMs:N0} milliseconds.");
        }

        return null;
    }
}
