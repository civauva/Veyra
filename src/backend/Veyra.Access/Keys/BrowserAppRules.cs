namespace Veyra.Access.Keys;

/// <summary>
/// What a browser app may be saved with (ADR 0038): a name, a service and an environment without spaces, one to twenty
/// sites given as origins, and limits that fit the database's checks.
/// </summary>
internal static class BrowserAppRules
{
    /// <summary>The per-visitor limit a new app gets, in records a minute: far above what one page sends.</summary>
    public const int DefaultVisitorRecordsPerMinute = 600;

    /// <summary>The per-app limit a new app gets, in records a minute.</summary>
    public const int DefaultAppRecordsPerMinute = 20_000;

    /// <summary>The most sites one app may list.</summary>
    public const int MaxOrigins = 20;

    /// <summary>The highest per-visitor limit, in records a minute.</summary>
    public const int MaxVisitorRecordsPerMinute = 100_000;

    /// <summary>The highest per-app limit, in records a minute.</summary>
    public const int MaxAppRecordsPerMinute = 1_000_000;

    /// <summary>
    /// Checks an app's input and returns it in the form Veyra stores and compares: trimmed, and with its sites as
    /// lower-case origins without a default port, each once.
    /// </summary>
    /// <param name="input">What the Admin entered.</param>
    /// <returns>The normalized input.</returns>
    /// <exception cref="AccessValidationException">Something cannot be saved; the message says what.</exception>
    public static BrowserAppInput Normalize(BrowserAppInput input)
    {
        ArgumentNullException.ThrowIfNull(input);

        var name = Required(input.Name, "name", 200);
        var service = Word(input.Service, "service", 200);
        var environment = Word(input.Environment, "environment", 100);

        // An app for a developer's own machine may list no site: local development covers it (ADR 0087).
        if (input.Origins is not { Count: > 0 } && !input.AllowLocalDevelopment)
        {
            throw new AccessValidationException(
                "A front end needs at least one site its requests come from, or local development allowed.");
        }

        var origins = (input.Origins ?? []).Select(Origin).Distinct(StringComparer.Ordinal).ToList();

        if (origins.Count > MaxOrigins)
        {
            throw new AccessValidationException($"A browser app may list at most {MaxOrigins} sites.");
        }

        if (input.VisitorRecordsPerMinute is < 1 or > MaxVisitorRecordsPerMinute)
        {
            throw new AccessValidationException(
                $"The limit per visitor must be between 1 and {MaxVisitorRecordsPerMinute:N0} records a minute.");
        }

        if (input.AppRecordsPerMinute is < 1 or > MaxAppRecordsPerMinute)
        {
            throw new AccessValidationException(
                $"The limit for the app must be between 1 and {MaxAppRecordsPerMinute:N0} records a minute.");
        }

        if (input.VisitorRecordsPerMinute > input.AppRecordsPerMinute)
        {
            throw new AccessValidationException("The limit per visitor cannot be higher than the limit for the app.");
        }

        if (input.TraceRatePercent is < 0 or > 100 || (input.TraceRatePercent is { } rate && double.IsNaN(rate)))
        {
            throw new AccessValidationException("The share of clicks traced must be between 0 and 100 percent.");
        }

        return input with { Name = name, Service = service, Environment = environment, Origins = origins };
    }

    private static string Required(string? value, string what, int maxLength)
    {
        var trimmed = value?.Trim() ?? string.Empty;

        if (trimmed.Length == 0 || trimmed.Length > maxLength)
        {
            throw new AccessValidationException($"The {what} must have 1 to {maxLength} characters.");
        }

        return trimmed;
    }

    private static string Word(string? value, string what, int maxLength)
    {
        var trimmed = Required(value, what, maxLength);

        if (trimmed.Any(char.IsWhiteSpace))
        {
            throw new AccessValidationException($"The {what} cannot contain spaces: {trimmed}.");
        }

        return trimmed;
    }

    /// <summary>
    /// Turns a site into the origin a browser sends: scheme, host, and a port other than the scheme's own.
    /// </summary>
    private static string Origin(string site)
    {
        var trimmed = site?.Trim() ?? string.Empty;

        var isOrigin = Uri.TryCreate(trimmed, UriKind.Absolute, out var uri)
            && uri.Scheme is "http" or "https"
            && uri.UserInfo.Length == 0
            && uri.AbsolutePath == "/"
            && uri.Query.Length == 0
            && uri.Fragment.Length == 0
            && !trimmed.TrimEnd('/').EndsWith('?');

        if (!isOrigin)
        {
            throw new AccessValidationException(
                $"{trimmed} is not a site: give its origin, such as https://app.example.com, without a path.");
        }

        // A browser sends an IPv6 host in brackets and a name in its ASCII form.
        var host = (uri!.HostNameType == UriHostNameType.IPv6 ? uri.Host : uri.IdnHost).ToLowerInvariant();
        var port = uri.IsDefaultPort ? string.Empty : $":{uri.Port}";

        return $"{uri.Scheme}://{host}{port}";
    }
}
