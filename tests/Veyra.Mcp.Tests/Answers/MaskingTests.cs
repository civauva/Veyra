using Veyra.Mcp.Answers;

namespace Veyra.Mcp.Tests.Answers;

/// <summary>
/// Values shaped like secrets or personal data never reach an AI agent, whatever its key allows (ADR 0084). Each case
/// is a line as it turns up in real logs.
/// </summary>
public sealed class MaskingTests
{
    [Theory]
    [InlineData("login failed: password=Hunter2! for sa", "login failed: password=[masked] for sa")]
    [InlineData("Server=sql01;Database=shop;User Id=app;Password=S3cr3t;", "Server=sql01;Database=shop;User Id=app;Password=[masked];")]
    [InlineData("{\"client_secret\": \"abc123def456\"}", "{\"client_secret\": \"[masked]\"}")]
    [InlineData("api_key: 9f8e7d6c5b4a", "api_key: [masked]")]
    [InlineData("calling https://svc:p4ssw0rd@internal.example.com/x", "calling https://svc:[masked]@internal.example.com/x")]
    [InlineData("Authorization: Bearer abcdefghijklmnop.qrstuvwx", "Authorization: Bearer [masked]")]
    public void Mask_SecretsWithTheirNames_KeepTheNameAndHideTheValue(string text, string masked)
    {
        Assert.Equal(masked, Masking.Mask(text).Text);
    }

    // The keys are split, so the source holds no string shaped like a real key for secret scanners to stop.
    [Theory]
    [InlineData("token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U used")]
    [InlineData("aws AKIAIOSFODNN7EXAMPLE in env")]
    [InlineData("gh ghp" + "_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789 pushed")]
    [InlineData("anthropic sk-ant" + "-api03-abcdefghijklmnopqrstuvwxyz0123 set")]
    [InlineData("slack xox" + "b-123456789012-abcdefghijkl posted")]
    [InlineData("veyra vyk_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg sent")]
    [InlineData("stripe sk_" + "live_abcdefghijklmnopqrstuvwx charged")]
    public void Mask_KnownKeyShapes_AreHidden(string text)
    {
        var masked = Masking.Mask(text);

        Assert.Equal(1, masked.Count);
        Assert.Contains("[masked]", masked.Text);
        Assert.DoesNotContain("AKIA", masked.Text);
        Assert.DoesNotContain("abcdefghij", masked.Text);
    }

    [Fact]
    public void Mask_PrivateKey_IsHiddenWhole()
    {
        var text = "key:\n-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA7\nabc\n-----END RSA PRIVATE KEY-----\ndone";

        Assert.Equal("key:\n[masked private key]\ndone", Masking.Mask(text).Text);
    }

    [Theory]
    [InlineData("mail to ana.kovac@example.com failed", "mail to [masked email] failed")]
    [InlineData("from 10.20.3.4 and 192.168.1.255", "from [masked address] and [masked address]")]
    [InlineData("client 2001:db8::8a2e:370:7334 closed", "client [masked address] closed")]
    [InlineData("card 4111 1111 1111 1111 declined", "card [masked card] declined")]
    [InlineData("card 5500-0000-0000-0004 declined", "card [masked card] declined")]
    public void Mask_PersonalData_IsHidden(string text, string masked)
    {
        Assert.Equal(masked, Masking.Mask(text).Text);
    }

    [Theory]
    [InlineData("version 10.0.16 deployed")]
    [InlineData("took 1234 ms at 12:30:45")]
    [InlineData("order 4111111111111112 shipped")]
    [InlineData("trace 4bf92f3577b34da6a3ce929d0e0e4736")]
    [InlineData("id 0195a000-0000-7000-8000-000000000251")]
    [InlineData("SELECT * FROM orders WHERE id = @id")]
    [InlineData("password reset requested")]
    [InlineData("token expired")]
    public void Mask_OrdinaryText_IsLeftAlone(string text)
    {
        var masked = Masking.Mask(text);

        Assert.Equal((text, 0), (masked.Text, masked.Count));
    }

    [Fact]
    public void Mask_SeveralValues_CountsEach()
    {
        Assert.Equal(3, Masking.Mask("password=a1 from 10.0.0.1 by x@y.io").Count);
    }
}
