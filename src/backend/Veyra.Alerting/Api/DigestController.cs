using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Digest;
using Veyra.Alerting.Notifications;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// The weekly digest (ADR 0037): a preview of it, for the administrators who set it up on the Settings screen.
/// </summary>
[ApiController]
[Route("api/v1/digest")]
[Authorize(Policy = AreaPolicies.SettingsView)]
public sealed class DigestController : ControllerBase
{
    private readonly DigestBuilder _builder;

    private readonly ChannelStore _channels;

    private readonly IOptionsMonitor<AlertingOptions> _options;

    private readonly TimeProvider _clock;

    /// <summary>Creates the controller. The Alerting module builds it, so its services can stay internal.</summary>
    /// <param name="builder">Reads the week's facts.</param>
    /// <param name="channels">The channels, to say who receives it.</param>
    /// <param name="options">The digest's settings and Veyra's address.</param>
    /// <param name="clock">The current time.</param>
    internal DigestController(
        DigestBuilder builder,
        ChannelStore channels,
        IOptionsMonitor<AlertingOptions> options,
        TimeProvider clock)
    {
        _builder = builder;
        _channels = channels;
        _options = options;
        _clock = clock;
    }

    /// <summary>
    /// Builds the digest of the last seven days as it would go out now, with the settings as they are saved. Nothing
    /// is sent or stored.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The subject, the body, and who receives it.</returns>
    [HttpGet("preview")]
    public async Task<DigestPreviewResponse> PreviewAsync(CancellationToken cancellationToken)
    {
        var settings = _options.CurrentValue;
        var now = _clock.GetUtcNow();
        var week = new DigestWeek(now.AddDays(-7), now);
        var facts = await _builder.BuildAsync(week, cancellationToken);
        var digest = DigestText.Compose(facts, settings.PublicBaseUri(), settings.Digest.Zone());
        var channels = await _channels.ListAsync(cancellationToken);

        return new DigestPreviewResponse(
            week.From,
            week.To,
            EmailSender.SubjectPrefix + digest.Subject,
            digest.Body,
            channels
                .Where(channel => channel is { Enabled: true, Kind: ChannelKind.Email, SendDigest: true })
                .Select(channel => channel.Name)
                .ToList());
    }
}
