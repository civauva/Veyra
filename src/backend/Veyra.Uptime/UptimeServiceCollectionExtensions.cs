using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
using Veyra.Core;
using Veyra.Core.Audit;
using Veyra.Core.Schema;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Core.Uptime;
using Veyra.Uptime.Api;
using Veyra.Uptime.Probes;
using Veyra.Uptime.Runner;
using Veyra.Uptime.Services;
using Veyra.Uptime.Settings;
using Veyra.Uptime.Store;

namespace Veyra.Uptime;

/// <summary>
/// Registers the Uptime module with the dependency injection container. <c>Veyra.Api</c> calls it at startup.
/// </summary>
public static class UptimeServiceCollectionExtensions
{
    /// <summary>
    /// Registers the Uptime module: the checks, the runner that runs them, and the inbox for Windows service events
    /// (ADR 0049).
    /// </summary>
    /// <remarks>
    /// The module offers its checks to Alerting as <see cref="IUptimeHealth"/>, the hosts with a Windows service
    /// checked to Agents as <see cref="IWatchedServices"/>, and takes service events from Ingestion as
    /// <see cref="IServiceEventReports"/>. It needs the <c>NpgsqlDataSource</c> the Storage module registers.
    /// </remarks>
    /// <param name="services">The service collection to add the module to.</param>
    /// <param name="configuration">
    /// The application configuration. The module reads its <c>Veyra:Uptime</c> section.
    /// </param>
    /// <returns>The same <paramref name="services"/> instance, so calls can be chained.</returns>
    /// <exception cref="ArgumentNullException">
    /// <paramref name="services"/> or <paramref name="configuration"/> is null.
    /// </exception>
    public static IServiceCollection AddVeyraUptime(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptions<UptimeOptions>()
            .Bind(configuration.GetSection(VeyraOptionNames.Uptime))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<UptimeOptions>, UptimeOptionsRules>();
        services.AddSingleton<IModuleSettings, UptimeSettings>();
        services.AddSingleton<ISchemaMigrationSource, UptimeMigrations>();
        services.TryAddSingleton(TimeProvider.System);

        services.AddSingleton<CheckStore>();
        services.AddSingleton(new NetworkProbe());
        services.AddHostedService<UptimeRunner>();

        services.AddSingleton<ServiceEventInbox>();
        services.AddSingleton<IServiceEventReports>(provider => provider.GetRequiredService<ServiceEventInbox>());
        services.AddHostedService(provider => provider.GetRequiredService<ServiceEventInbox>());

        services.AddSingleton<UptimeHealth>();
        services.AddSingleton<IUptimeHealth>(provider => provider.GetRequiredService<UptimeHealth>());
        services.AddSingleton<IWatchedServices>(provider => provider.GetRequiredService<UptimeHealth>());

        // The controller is public, as MVC requires, but the services it uses stay internal to this module, so the
        // module builds it. The host's AddControllersAsServices() only adds controllers that are not registered yet.
        services.AddTransient(provider => new UptimeController(
            provider.GetRequiredService<CheckStore>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IAuditWriter>()));

        return services;
    }
}
