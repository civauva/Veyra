namespace Veyra.Alerting.Digest;

/// <summary>A digest delivery claimed for sending, with what to send and where.</summary>
/// <param name="Id">The delivery's ID.</param>
/// <param name="Attempt">Which try this is, from 1.</param>
/// <param name="Digest">The digest.</param>
/// <param name="ChannelName">The channel's name.</param>
/// <param name="Wanted">Whether the channel is on and still receives the digest.</param>
/// <param name="Recipients">The channel's email addresses.</param>
internal sealed record DueDigest(
    long Id,
    int Attempt,
    WeeklyDigest Digest,
    string ChannelName,
    bool Wanted,
    IReadOnlyList<string> Recipients);
