using System.Text;
using Veyra.Core.Telemetry;

namespace Veyra.Core.Tests.Telemetry;

public class LogTemplateTests
{
    [Theory]
    [InlineData("", "cbf29ce484222325")]
    [InlineData("a", "af63dc4c8601ec8c")]
    [InlineData("foobar", "85944171f73967e8")]
    public void Hash_KnownText_IsTheFnv1aOfItsSpecification(string text, string expected)
    {
        Assert.Equal(expected, LogTemplate.Hex(LogTemplate.Hash(text)));
    }

    [Fact]
    public void Hash_TextBeyondAscii_HashesItsUtf8Bytes()
    {
        const string text = "Zahlung {Betrag} € für {Kunde} 🧾";
        var hash = 14695981039346656037UL;

        foreach (var value in Encoding.UTF8.GetBytes(text))
        {
            hash = (hash ^ value) * 1099511628211UL;
        }

        Assert.Equal(unchecked((long)hash), LogTemplate.Hash(text));
    }

    [Fact]
    public void Hash_ATemplate_AllocatesNothing()
    {
        const string text = "Order {OrderId} paid by {Customer} in {Elapsed} ms";
        LogTemplate.Hash(text);

        var before = GC.GetAllocatedBytesForCurrentThread();
        var hash = LogTemplate.Hash(text);
        var allocated = GC.GetAllocatedBytesForCurrentThread() - before;

        Assert.NotEqual(0, hash);
        Assert.Equal(0, allocated);
    }

    [Fact]
    public void Take_MicrosoftOrSerilogTemplate_IsTakenOutOfTheAttributes()
    {
        var microsoft = new Dictionary<string, string> { ["{OriginalFormat}"] = "Paid {OrderId}", ["OrderId"] = "7" };
        var serilog = new Dictionary<string, string> { ["message_template.text"] = "Paid {OrderId}" };
        var neither = new Dictionary<string, string> { ["OrderId"] = "7" };

        var fromMicrosoft = LogTemplate.Take(microsoft);
        var fromSerilog = LogTemplate.Take(serilog);

        Assert.Equal(LogTemplate.Of("Paid {OrderId}"), fromMicrosoft);
        Assert.Equal(fromMicrosoft, fromSerilog);
        Assert.Equal(["OrderId"], microsoft.Keys);
        Assert.Empty(serilog);
        Assert.Null(LogTemplate.Take(neither));
    }

    [Theory]
    [InlineData("85944171f73967e8", true)]
    [InlineData("85944171F73967E8", true)]
    [InlineData("85944171f73967e80", false)]
    [InlineData("order", false)]
    [InlineData("", false)]
    public void TryParseHex_Text_ReadsOnlyATypeAsHexWritesIt(string text, bool parsed)
    {
        Assert.Equal(parsed, LogTemplate.TryParseHex(text, out var type));

        if (parsed)
        {
            Assert.Equal(LogTemplate.Hash("foobar"), type);
        }
    }
}
