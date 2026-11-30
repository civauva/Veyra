using Microsoft.AspNetCore.Components.Web;
using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using Microsoft.JSInterop;
using Veyra.Sample.BlazorWasm;
using Veyra.Sample.BlazorWasm.Telemetry;

// A Blazor WebAssembly app that sends its errors, failed and slow API calls, and Web Vitals to Veyra with the standard
// OpenTelemetry JavaScript web SDK (wwwroot/js/otel.js, built from browser-sdk/). Where to send is read from
// wwwroot/appsettings.json:
//
//   "Telemetry": { "Endpoint": "https://veyra.example.com/browser/v1", "Key": "vbk_..." }
//
// The key is a browser app's send key from Veyra's Settings → Browser apps: it can only send, only from the app's own
// sites. Without both values the app sends nothing. See docs/integrations/blazor-webassembly.md.
var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<App>("#app");
builder.RootComponents.Add<HeadOutlet>("head::after");
builder.Services.AddScoped(_ => new HttpClient { BaseAddress = new Uri(builder.HostEnvironment.BaseAddress) });

var endpoint = builder.Configuration["Telemetry:Endpoint"];
var key = builder.Configuration["Telemetry:Key"];
var sends = !string.IsNullOrEmpty(endpoint) && !string.IsNullOrEmpty(key);

// Blazor reports unhandled exceptions through ILogger, so one logger provider forwards them and every other error.
var errors = new BrowserTelemetryLoggerProvider();

if (sends)
{
    builder.Logging.AddProvider(errors);
}

var host = builder.Build();

if (sends)
{
    var js = host.Services.GetRequiredService<IJSRuntime>();

    // Started before the first API call, so every call carries traceparent to the app's own API.
    await js.InvokeVoidAsync(
        "veyraTelemetry.start",
        new
        {
            endpoint,
            key,
            version = typeof(App).Assembly.GetName().Version?.ToString(),
            slowMilliseconds = 2000,
        });

    errors.Attach((IJSInProcessRuntime)js);
}

await host.RunAsync();
