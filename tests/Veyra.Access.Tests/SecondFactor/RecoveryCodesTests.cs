using System.Text.RegularExpressions;
using Veyra.Access.SecondFactor;

namespace Veyra.Access.Tests.SecondFactor;

public partial class RecoveryCodesTests
{
    private static readonly Guid _ana = Guid.Parse("0193a7a2-1f00-7000-8000-000000000001");

    private static readonly Guid _ben = Guid.Parse("0193a7a2-1f00-7000-8000-000000000002");

    [Fact]
    public void Generate_TenCodes_AreDistinctAndReadable()
    {
        var codes = RecoveryCodes.Generate();

        Assert.Equal(10, codes.Count);
        Assert.Equal(10, codes.Distinct(StringComparer.Ordinal).Count());
        Assert.All(codes, code => Assert.Matches(CodeShape(), code));
    }

    [Theory]
    [InlineData("K7QF-29XM")]
    [InlineData("k7qf29xm")]
    [InlineData(" K7QF 29XM ")]
    public void Hash_SameCodeTypedDifferently_IsTheSameHash(string typed)
    {
        Assert.Equal(RecoveryCodes.Hash(_ana, "K7QF-29XM"), RecoveryCodes.Hash(_ana, typed));
    }

    [Fact]
    public void Hash_DifferentCodes_Differ()
    {
        Assert.NotEqual(RecoveryCodes.Hash(_ana, "K7QF-29XM"), RecoveryCodes.Hash(_ana, "K7QF-29XN"));
    }

    [Fact]
    public void Hash_SameCodeOfTwoPeople_Differs()
    {
        Assert.NotEqual(RecoveryCodes.Hash(_ana, "K7QF-29XM"), RecoveryCodes.Hash(_ben, "K7QF-29XM"));
    }

    [Fact]
    public void Hash_IsNotTheUnsaltedHash()
    {
        Assert.NotEqual(RecoveryCodes.UnsaltedHash("K7QF-29XM"), RecoveryCodes.Hash(_ana, "K7QF-29XM"));
    }

    [Theory]
    [InlineData("K7QF-29XM", true)]
    [InlineData("k7qf 29xm", true)]
    [InlineData("482093", false)]
    [InlineData("", false)]
    public void LooksLikeOne_TellsRecoveryCodesFromAppCodes(string typed, bool expected)
    {
        Assert.Equal(expected, RecoveryCodes.LooksLikeOne(typed));
    }

    // Four and four characters from the alphabet without 0, O, 1, and I, which look alike.
    [GeneratedRegex("^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$")]
    private static partial Regex CodeShape();
}
