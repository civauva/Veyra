namespace Veyra.Uptime.Checks;

/// <summary>What <see cref="CheckRules.Validate"/> made of a check.</summary>
/// <param name="Settings">The settings, with defaults; <see langword="null"/> when there are problems.</param>
/// <param name="Problems">What is wrong, per field in the API's spelling; empty when nothing is.</param>
public sealed record CheckValidation(CheckSettings? Settings, IReadOnlyDictionary<string, string> Problems);
