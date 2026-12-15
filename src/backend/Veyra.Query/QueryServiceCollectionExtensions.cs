using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Core;
using Veyra.Core.Advice;
using Veyra.Core.Agents;
using Veyra.Core.Alerts;
using Veyra.Core.Assistant;
using Veyra.Core.Audit;
using Veyra.Core.Flow;
using Veyra.Core.Maintenance;
using Veyra.Core.Metrics;
using Veyra.Core.Metrics.Health;
using Veyra.Core.Schema;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Core.Telemetry;
using Veyra.Core.Things;
using Veyra.Core.Topology;
using Veyra.Core.Uptime;
using Veyra.Query.Advice;
using Veyra.Query.Assistant;
using Veyra.Query.Backups;
using Veyra.Query.Blocking;
using Veyra.Query.City;
using Veyra.Query.Code;
using Veyra.Query.Flow;
using Veyra.Query.Home;
using Veyra.Query.Incidents;
using Veyra.Query.Jobs;
using Veyra.Query.Live;
using Veyra.Query.Logs.Lines;
using Veyra.Query.Metrics;
using Veyra.Query.Overview;
using Veyra.Query.Overview.Headline;
using Veyra.Query.Queries;
using Veyra.Query.Resources;
using Veyra.Query.Routes;
using Veyra.Query.Search;
using Veyra.Query.Server;
using Veyra.Query.ServerOverview;
using Veyra.Query.Settings;
using Veyra.Query.Storage;
using Veyra.Query.Streams;
using Veyra.Query.Things;
using Veyra.Query.Topology;
using Veyra.Query.Topology.Catalog;
using Veyra.Query.Topology.Maps;
using Veyra.Query.Waits;

namespace Veyra.Query;

/// <summary>
/// Registers the Query module with the dependency injection container. <c>Veyra.Api</c> calls it at startup.
/// </summary>
public static class QueryServiceCollectionExtensions
{
    /// <summary>Registers the Query module: search, filtering, and cross-signal correlation.</summary>
    /// <param name="services">The service collection to add the module to.</param>
    /// <param name="configuration">
    /// The application configuration. The module reads its <c>Veyra:Query</c> section.
    /// </param>
    /// <returns>The same <paramref name="services"/> instance, so calls can be chained.</returns>
    /// <exception cref="ArgumentNullException">
    /// <paramref name="services"/> or <paramref name="configuration"/> is null.
    /// </exception>
    public static IServiceCollection AddVeyraQuery(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptions<QueryOptions>()
            .Bind(configuration.GetSection(VeyraOptionNames.Query))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<QueryOptions>, QueryOptionsRules>();
        services.AddSingleton<IModuleSettings, QuerySettings>();

        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<HomeSnapshotBuilder>();
        services.AddSingleton(provider => new SharedHomeSnapshots(
            provider.GetRequiredService<HomeSnapshotBuilder>().BuildAsync,
            provider.GetRequiredService<TimeProvider>()));
        services.AddSingleton<MetricViewBuilder>();
        services.AddSingleton<DatabaseViewBuilder>();
        services.AddSingleton<RouteViewBuilder>();
        services.AddSingleton<RouteRequestBuilder>();
        services.AddSingleton<DatabaseServerScope>();
        services.AddSingleton<LiveViewBuilder>();
        services.AddSingleton<QueriesViewBuilder>();
        services.AddSingleton<BlockingViewBuilder>();
        services.AddSingleton<LineInsightBuilder>();
        services.AddSingleton<WaitsViewBuilder>();
        services.AddSingleton<StorageViewBuilder>();
        services.AddSingleton<IndexViewBuilder>();
        services.AddSingleton<ServerViewBuilder>();
        services.AddSingleton<JobsViewBuilder>();
        services.AddSingleton<EventsViewBuilder>();
        services.AddSingleton<AvailabilityViewBuilder>();
        services.AddSingleton<ConfigurationViewBuilder>();
        services.AddSingleton<PermissionsViewBuilder>();
        services.AddSingleton<BackupsViewBuilder>();
        services.AddSingleton<ServerOverviewBuilder>();

        // The advice sweep (ADR 0067): every 15 minutes it reads the SQL Servers' findings and tuning advice with the
        // builders above and hands them to the Alerting module, which stores them for the Advice list.
        services.AddSingleton<IServerAdviceReader, ServerAdviceReader>();
        services.AddSingleton(provider => new AdviceSweepRun(
            provider.GetRequiredService<IMetricSearch>(),
            provider.GetRequiredService<IServerAdviceReader>(),
            provider.GetRequiredService<IFindingWriter>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ILogger<AdviceSweepRun>>()));
        services.AddHostedService<AdviceSweep>();
        services.AddSingleton<ServiceListBuilder>();
        services.AddSingleton<HostListBuilder>();
        services.AddSingleton<DatabaseListBuilder>();
        services.AddSingleton<OverviewBuilder>();
        services.AddSingleton<JobsBuilder>();
        services.AddSingleton<IMetricHealth>(provider => provider.GetRequiredService<MetricHealth>());

        // Incidents (ADR 0026): the Alerting module groups alerts with the relations read here, and the incident's
        // context is gathered here from the incident Alerting keeps; an alert's context too (ADR 0029).
        services.AddSingleton<BlockRelations>();
        services.AddSingleton<TopologyCatalogStore>();
        services.AddSingleton<TopologySeenStore>();

        // The blocks of each system, for the teams that list systems (ADR 0047): Access resolves them on each request.
        services.AddSingleton<CatalogSystemBlocks>();
        services.AddSingleton<ISystemBlocks>(provider => provider.GetRequiredService<CatalogSystemBlocks>());
        services.AddSingleton<IBlockRelations>(provider => provider.GetRequiredService<BlockRelations>());
        services.AddSingleton<IncidentContextBuilder>();
        services.AddSingleton(provider => new IncidentSummaryBuilder(
            provider.GetRequiredService<IIncidentReader>(),
            provider.GetRequiredService<BlockRelations>(),
            provider.GetRequiredService<ICallCounts>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetService<IUptimeHealth>()));
        services.AddSingleton<AlertContextBuilder>();

        // The live streams (ADR 0022). Ingestion's writers hand the hub what they store; it replaces Ingestion's
        // stand-in, so it is added, not tried.
        services.AddSingleton<LiveTelemetryHub>();
        services.AddSingleton<ILiveTelemetry>(provider => provider.GetRequiredService<LiveTelemetryHub>());
        services.AddHostedService(provider => provider.GetRequiredService<LiveTelemetryHub>());

        // Search across signals (ADR 0022). Tests replace the budget to make a group run out.
        services.AddSingleton(SearchBudget.Default);
        services.AddSingleton<SearchBuilder>();

        // The controller is public, as MVC requires, but its builder is internal, so the module builds it. The host's
        // AddControllersAsServices() only adds controllers that are not registered yet.
        services.AddTransient(provider => new HomeController(
            provider.GetRequiredService<SharedHomeSnapshots>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddSingleton<BackgroundWorkBoard>();
        services.AddSingleton<IBackgroundWork>(provider => provider.GetRequiredService<BackgroundWorkBoard>());
        var otlpEndpoints = OtlpEndpoints.Describe(configuration);
        services.AddTransient(provider => new DataFlowController(
            new DataFlowSources(
                provider.GetRequiredService<IIngestionFlow>(),
                provider.GetRequiredService<IAgentReads>(),
                provider.GetRequiredService<IAgentStatuses>(),
                provider.GetRequiredService<ILogStorageUsage>(),
                provider.GetRequiredService<IMetricSearch>(),
                provider.GetRequiredService<IStorageSizes>(),
                provider.GetRequiredService<IAlertStates>(),
                provider.GetRequiredService<LiveTelemetryHub>(),
                provider.GetRequiredService<IBackgroundWork>(),
                otlpEndpoints),
            provider.GetRequiredService<ICallerAccess>()));
        // The map and the city read one model through one reader (ADR 0052).
        services.AddTransient(provider => new TopologyReader(
            provider.GetRequiredService<ICallCounts>(),
            provider.GetRequiredService<BlockRelations>(),
            provider.GetRequiredService<IAlertStates>(),
            provider.GetRequiredService<TopologyCatalogStore>(),
            provider.GetRequiredService<IAgentReads>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetService<IUptimeHealth>()));
        services.AddSingleton<CityLotStore>();
        services.AddSingleton<TopologyMapStore>();
        services.AddTransient(provider => new TopologyMapsController(
            provider.GetRequiredService<TopologyMapStore>(),
            provider.GetRequiredService<TopologyReader>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IAuditWriter>(),
            provider.GetRequiredService<TimeProvider>()));
        services.AddTransient(provider => new TopologyController(
            provider.GetRequiredService<TopologyReader>(),
            provider.GetRequiredService<TopologyCatalogStore>(),
            provider.GetRequiredService<CatalogSystemBlocks>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IAuditWriter>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallCounts>(),
            provider.GetRequiredService<TopologySeenStore>()));
        services.AddTransient(provider => new CityController(
            provider.GetRequiredService<TopologyReader>(),
            provider.GetRequiredService<CityLotStore>(),
            provider.GetRequiredService<TimeProvider>()));
        services.AddTransient(provider => new MetricsController(
            provider.GetRequiredService<MetricViewBuilder>(),
            provider.GetRequiredService<DatabaseViewBuilder>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IAlertStates>()));
        services.AddTransient(provider => new ServiceRoutesController(
            provider.GetRequiredService<RouteViewBuilder>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new RouteRequestsController(
            provider.GetRequiredService<RouteRequestBuilder>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new DatabaseLiveController(
            provider.GetRequiredService<LiveViewBuilder>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseQueriesController(
                provider.GetRequiredService<QueriesViewBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseWaitsController(
                provider.GetRequiredService<WaitsViewBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseBlockingController(
                provider.GetRequiredService<BlockingViewBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new LogLineController(
                provider.GetRequiredService<LineInsightBuilder>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseStorageController(
                provider.GetRequiredService<StorageViewBuilder>(),
                provider.GetRequiredService<IndexViewBuilder>()));
        services.AddTransient(provider =>
            new DatabaseServerController(
                provider.GetRequiredService<ServerViewBuilder>(),
                provider.GetRequiredService<JobsViewBuilder>(),
                provider.GetRequiredService<EventsViewBuilder>(),
                provider.GetRequiredService<AvailabilityViewBuilder>(),
                provider.GetRequiredService<ConfigurationViewBuilder>(),
                provider.GetRequiredService<PermissionsViewBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseOverviewController(
                provider.GetRequiredService<ServerOverviewBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new DatabaseBackupsController(
                provider.GetRequiredService<BackupsViewBuilder>(),
                provider.GetRequiredService<TimeProvider>()));

        services.AddTransient(provider =>
            new ResourcesController(
                provider.GetRequiredService<ServiceListBuilder>(),
                provider.GetRequiredService<HostListBuilder>(),
                provider.GetRequiredService<DatabaseListBuilder>(),
                provider.GetRequiredService<IOptionsMonitor<QueryOptions>>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new OverviewController(
                provider.GetRequiredService<OverviewBuilder>(),
                provider.GetRequiredService<IAuthorizationService>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));

        // The Overview's opening (ADR 0081): incidents, checks, and agents only when their modules are hosted.
        services.AddSingleton(provider => new HeadlineBuilder(
            provider.GetRequiredService<ThingReader>(),
            provider.GetRequiredService<IAlertStates>(),
            provider.GetRequiredService<IMetricSearch>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetService<IIncidentReader>(),
            provider.GetService<IUptimeHealth>(),
            provider.GetService<IAgentStatuses>()));
        services.AddTransient(provider => new HeadlineController(
            provider.GetRequiredService<HeadlineBuilder>(),
            provider.GetRequiredService<ICallerAccess>()));

        services.AddTransient(provider =>
            new IncidentContextController(
                provider.GetRequiredService<IncidentContextBuilder>(),
                provider.GetRequiredService<IncidentSummaryBuilder>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new AlertContextController(
                provider.GetRequiredService<AlertContextBuilder>(),
                provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider =>
            new JobsController(
                provider.GetRequiredService<JobsBuilder>(),
                provider.GetRequiredService<TimeProvider>(),
                provider.GetRequiredService<ICallerAccess>()));

        // The menu and a thing's page (ADR 0058) read the lists' own sources; checks only when Uptime is hosted.
        services.AddSingleton(provider => new ThingReader(
            provider.GetRequiredService<IAlertStates>(),
            provider.GetRequiredService<IMetricSearch>(),
            provider.GetRequiredService<JobsBuilder>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<IOptionsMonitor<QueryOptions>>(),
            provider.GetService<IUptimeHealth>(),
            provider.GetService<IAdviceCounts>()));
        services.AddTransient(provider => new ThingsController(
            provider.GetRequiredService<ThingReader>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IOptionsMonitor<QueryOptions>>()));

        // What belongs with a thing, for the Assistant (ADR 0070): its callers here, the other modules' own parts.
        services.AddTransient<IRelatedThings, TopologyRelatedThings>();
        services.AddTransient(provider => new AssistantController(
            provider.GetServices<IRelatedThings>(),
            provider.GetRequiredService<ThingReader>(),
            provider.GetRequiredService<ICallerAccess>()));

        services.AddTransient(provider => new SearchController(
            provider.GetRequiredService<SearchBuilder>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new LiveController(
            provider.GetRequiredService<LiveTelemetryHub>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<IOptions<JsonOptions>>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new LogStreamController(
            provider.GetRequiredService<LiveTelemetryHub>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<IOptions<JsonOptions>>(),
            provider.GetRequiredService<ICallerAccess>()));

        AddCode(services);

        // "Clear all telemetry" (VEY-59): what this module keeps in memory of the telemetry goes with it.
        services.AddSingleton<MetricHealth>();
        services.AddSingleton<ITelemetryClearer, QueryCaches>();

        return services;
    }

    /// <summary>Code sources and the code around a stack frame (ADR 0034), kept in the module's own schema.</summary>
    private static void AddCode(IServiceCollection services)
    {
        services.AddSingleton<ISchemaMigrationSource, QueryMigrations>();

        // Tokens are encrypted with the same key ring as session cookies. Access names the application; adding Data
        // Protection here as well keeps this module working on its own, and a second call changes nothing.
        services.AddDataProtection();

        // No redirects: the code source names the provider's address, and a redirect could send the token elsewhere.
        services.AddHttpClient(CodeReader.ClientName)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            });

        services.AddSingleton<CodeSourceStore>();
        services.AddSingleton<CodeTokenProtector>();
        services.AddSingleton<CodeSourceService>();
        services.AddSingleton<CodeFileCache>();
        services.AddSingleton<CodeReader>();

        services.AddTransient(provider => new CodeSourcesController(provider.GetRequiredService<CodeSourceService>()));
        services.AddTransient(provider => new CodeController(
            provider.GetRequiredService<CodeReader>(),
            provider.GetRequiredService<ICallerAccess>()));

        // Display names (ADR 0072): labels people give things, kept apart from the names everything is filed under.
        services.AddSingleton<DisplayNameStore>();
        services.AddSingleton<DisplayNameService>();
        services.AddSingleton<IThingNames, DisplayNameReader>();
        services.AddTransient(provider => new DisplayNamesController(
            provider.GetRequiredService<DisplayNameService>(),
            provider.GetRequiredService<ICallerAccess>(),
            provider.GetRequiredService<IAuditWriter>(),
            provider.GetRequiredService<TimeProvider>()));
    }
}
