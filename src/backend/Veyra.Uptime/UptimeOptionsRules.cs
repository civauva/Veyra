using Microsoft.Extensions.Options;

namespace Veyra.Uptime;

/// <summary>The limits <see cref="UptimeOptions"/> must keep, checked at startup and when Settings change.</summary>
internal sealed class UptimeOptionsRules : IValidateOptions<UptimeOptions>
{
    /// <inheritdoc />
    public ValidateOptionsResult Validate(string? name, UptimeOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var failures = new List<string>();

        if (options.MaxParallel is < 1 or > 64)
        {
            failures.Add("Veyra:Uptime:MaxParallel must be between 1 and 64.");
        }

        if (options.ResultDays is < 1 or > 90)
        {
            failures.Add("Veyra:Uptime:ResultDays must be between 1 and 90.");
        }

        if (options.OutageDays is < 7 or > 365)
        {
            failures.Add("Veyra:Uptime:OutageDays must be between 7 and 365.");
        }

        return failures.Count == 0 ? ValidateOptionsResult.Success : ValidateOptionsResult.Fail(failures);
    }
}
