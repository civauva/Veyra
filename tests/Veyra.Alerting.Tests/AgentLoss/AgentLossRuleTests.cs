using Veyra.Alerting.AgentLoss;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Tests.AgentLoss;

public class AgentLossRuleTests
{
    [Theory]
    [InlineData("Memory usage is above soft limit. Refusing data.", "Memory")]
    [InlineData("Memory usage is above hard limit. Forcing a GC.", "Memory")]
    [InlineData("Exporting failed. Dropping data.", "Sending")]
    [InlineData(
        "Exporting failed. Dropping data. Try enabling sending_queue to survive temporary failures.",
        "Sending")]
    [InlineData("Exporting failed. Rejecting data.", "Sending")]
    public void CauseOf_LineOfLostTelemetry_NamesItsCause(string body, string expected)
    {
        Assert.Equal(expected, AgentLossRule.CauseOf(body)?.ToString());
    }

    [Theory]
    [InlineData("Memory usage after GC.")]
    [InlineData("Exporting failed. Will retry the request after interval.")]
    [InlineData("Memory usage is above soft limit. Forcing a GC.")]
    [InlineData("Login failed for user 'veyra'.")]
    public void CauseOf_OtherLine_IsNone(string body)
    {
        Assert.Null(AgentLossRule.CauseOf(body));
    }

    [Fact]
    public void Evaluate_AnyLossInTheWindow_IsAWarning()
    {
        Assert.Equal(AlertSeverity.Warning, AgentLossRule.Evaluate(1));
        Assert.Equal(AlertSeverity.Warning, AgentLossRule.Evaluate(40));
    }

    [Fact]
    public void Evaluate_NoLossInTheWindow_ClosesTheAlert()
    {
        Assert.Null(AgentLossRule.Evaluate(0));
    }
}
