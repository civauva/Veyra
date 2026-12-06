namespace Veyra.Access.Pins;

/// <summary>What became of a request to pin a thing.</summary>
internal enum PinChange
{
    /// <summary>The thing is pinned now, newly or as before.</summary>
    Pinned,

    /// <summary>The person has the most pins already, so the thing was not pinned.</summary>
    Full,

    /// <summary>The person does not exist any more.</summary>
    NoPerson,
}
