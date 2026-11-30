using System.Reflection;
using Microsoft.AspNetCore.Components;
using Microsoft.JSInterop;

namespace Veyra.Sample.BlazorWasm.Telemetry;

/// <summary>
/// Tells the OpenTelemetry SDK the route template of the page shown, such as <c>/vehicles/{id}</c>, so its Web Vitals
/// group by page as <c>url.template</c> without the IDs in the path (ADR 0042). It renders nothing.
/// </summary>
public sealed class PageRoute : ComponentBase
{
    /// <summary>The page component Blazor routed to.</summary>
    [Parameter]
    public Type? PageType { get; set; }

    [Inject]
    private IJSRuntime Js { get; set; } = default!;

    /// <inheritdoc/>
    protected override async Task OnParametersSetAsync()
    {
        if (PageType?.GetCustomAttribute<RouteAttribute>() is not { } route)
        {
            return;
        }

        try
        {
            await Js.InvokeVoidAsync("veyraTelemetry.setPage", route.Template);
        }
        catch (JSException)
        {
            // Telemetry never breaks the app: without the SDK, pages are named by their path.
        }
    }
}
