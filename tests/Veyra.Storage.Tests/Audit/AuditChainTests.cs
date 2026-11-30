using Veyra.Core.Audit;
using Veyra.Storage.Audit;

namespace Veyra.Storage.Tests.Audit;

/// <summary>The audit trail's hash: SHA-256 of the previous hash and a record's content (ADR 0041).</summary>
public class AuditChainTests
{
    private static readonly DateTimeOffset _chained = new(2026, 11, 30, 9, 0, 0, TimeSpan.Zero);

    [Fact]
    public void Hash_SameRecord_IsTheSameAndSixtyFourHexCharacters()
    {
        var first = AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record());
        var again = AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record());

        Assert.Equal(first, again);
        Assert.Matches("^[0-9a-f]{64}$", first);
        Assert.Equal(new string('0', 64), AuditChain.Genesis);
    }

    [Fact]
    public void Hash_AttributesInAnotherOrder_IsTheSame()
    {
        var one = Record() with
        {
            Attributes = new Dictionary<string, string> { ["a"] = "1", ["b"] = "2" },
        };
        var other = Record() with
        {
            Attributes = new Dictionary<string, string> { ["b"] = "2", ["a"] = "1" },
        };

        Assert.Equal(
            AuditChain.Hash(AuditChain.Genesis, 1, _chained, one),
            AuditChain.Hash(AuditChain.Genesis, 1, _chained, other));
    }

    [Fact]
    public void Hash_AnyChange_ChangesIt()
    {
        var hash = AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record());

        Assert.NotEqual(hash, AuditChain.Hash(AuditChain.Genesis, 2, _chained, Record()));
        Assert.NotEqual(hash, AuditChain.Hash(hash, 1, _chained, Record()));
        Assert.NotEqual(hash, AuditChain.Hash(AuditChain.Genesis, 1, _chained.AddTicks(10), Record()));
        Assert.NotEqual(hash, AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record() with { Actor = "ivan.r" }));
        Assert.NotEqual(hash, AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record() with { Target = null }));
        Assert.NotEqual(
            hash,
            AuditChain.Hash(
                AuditChain.Genesis,
                1,
                _chained,
                Record() with { Attributes = new Dictionary<string, string> { ["x"] = "1" } }));
    }

    [Fact]
    public void Hash_FieldsThatRunTogether_AreTold()
    {
        // Without a length on each field, "ab" + "c" and "a" + "bc" would be one text.
        var one = Record() with { Actor = "ab", Target = "c" };
        var other = Record() with { Actor = "a", Target = "bc" };

        Assert.NotEqual(
            AuditChain.Hash(AuditChain.Genesis, 1, _chained, one),
            AuditChain.Hash(AuditChain.Genesis, 1, _chained, other));
    }

    [Fact]
    public void Hash_TimesBeyondMicroseconds_AreCutAsTheDatabaseKeepsThem()
    {
        var time = new DateTimeOffset(2026, 11, 30, 8, 0, 0, TimeSpan.Zero);

        Assert.Equal(
            AuditChain.Hash(AuditChain.Genesis, 1, _chained, Record() with { Time = time }),
            AuditChain.Hash(AuditChain.Genesis, 1, _chained.AddTicks(9), Record() with { Time = time.AddTicks(7) }));
    }

    internal static AuditRecord Record() => new(
        new DateTimeOffset(2026, 11, 30, 7, 52, 0, TimeSpan.Zero),
        "vpower",
        "production",
        "audit.role.granted",
        "ana.k",
        "user marko.p",
        "success",
        "Gave marko.p the Admin role",
        "4bf92f3577b34da6a3ce929d0e0e4736",
        "00f067aa0ba902b7",
        new Dictionary<string, string> { ["event.name"] = "audit.role.granted", ["role"] = "Admin" },
        new Dictionary<string, string> { ["service.name"] = "vpower" });
}
