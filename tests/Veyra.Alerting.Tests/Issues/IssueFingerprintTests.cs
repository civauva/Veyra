using Veyra.Alerting.Issues;

namespace Veyra.Alerting.Tests.Issues;

/// <summary>Errors of one kind from one place are one issue (VEY-98, ADR 0036).</summary>
public class IssueFingerprintTests
{
    [Fact]
    public void Of_TypeAndFunction_AreTheIssue_WhateverTheMessageSays()
    {
        var first = IssueFingerprint.Of("shop-api", Error("Order 1 not found", "OrdersController.Get"), "a");
        var second = IssueFingerprint.Of("shop-api", Error("Order 2 not found", "OrdersController.Get"), "b");
        var elsewhere = IssueFingerprint.Of("shop-api", Error("Order 1 not found", "CartController.Get"), "a");
        var otherService = IssueFingerprint.Of("billing", Error("Order 1 not found", "OrdersController.Get"), "a");

        Assert.NotNull(first);
        Assert.Equal(first.Key, second!.Key);
        Assert.NotEqual(first.Key, elsewhere!.Key);
        Assert.NotEqual(first.Key, otherService!.Key);
        Assert.Equal(32, first.Key.Length);
        Assert.Equal(("System.InvalidOperationException", "OrdersController.Get"), (first.Type, first.Function));
    }

    [Fact]
    public void Of_WithoutFunction_GroupsByTheMessageWithItsValuesTakenOut()
    {
        var one = IssueFingerprint.Of(
            "shop-api",
            Error("Order 12 for 'lena@example.com' failed: 0f8fad5b-d9cb-469f-a165-70867728950e", null),
            "");
        var two = IssueFingerprint.Of(
            "shop-api",
            Error("Order 345 for 'tom@example.com' failed: 7c9e6679-7425-40de-944b-e07fc1f90ae7", null),
            "");
        var other = IssueFingerprint.Of("shop-api", Error("Payment declined", null), "");

        Assert.Equal(one!.Key, two!.Key);
        Assert.NotEqual(one.Key, other!.Key);
        Assert.Equal("Order <n> for <text> failed: <id>", one.Message);
    }

    [Fact]
    public void Of_SenderFingerprint_WinsOverEverythingElse()
    {
        var attributes = Error("Anything", "Anywhere");
        attributes["error.fingerprint"] = "psp-timeouts";
        var other = Error("Something else", "Elsewhere");
        other["error.fingerprint"] = "psp-timeouts";

        Assert.Equal(
            IssueFingerprint.Of("shop-api", attributes, "")!.Key,
            IssueFingerprint.Of("shop-api", other, "")!.Key);
    }

    [Fact]
    public void Of_OlderFunctionKey_CountsToo()
    {
        var attributes = new Dictionary<string, string>
        {
            ["exception.type"] = "System.TimeoutException",
            ["code.function"] = "PspClient.Authorize",
        };

        Assert.Equal("PspClient.Authorize", IssueFingerprint.Of("shop-api", attributes, "")!.Function);
    }

    [Fact]
    public void Of_RecordWithoutAnException_IsNoIssue()
    {
        Assert.Null(IssueFingerprint.Of("shop-api", new Dictionary<string, string>(), "Order created"));
    }

    [Fact]
    public void Of_MessageFromTheBody_WhenTheExceptionHasNone()
    {
        var attributes = new Dictionary<string, string> { ["exception.type"] = "System.Exception" };

        Assert.Equal(
            "Order <n> failed",
            IssueFingerprint.Of("shop-api", attributes, "Order 42 failed\n   at Shop.Orders()")!.Message);
    }

    private static Dictionary<string, string> Error(string message, string? function)
    {
        var attributes = new Dictionary<string, string>
        {
            ["exception.type"] = "System.InvalidOperationException",
            ["exception.message"] = message,
        };

        if (function is not null)
        {
            attributes["code.function.name"] = function;
        }

        return attributes;
    }
}
