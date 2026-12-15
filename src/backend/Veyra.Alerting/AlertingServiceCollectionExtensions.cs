using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Npgsql;
using Veyra.Alerting.Advice;
using Veyra.Alerting.AgentLoss;
using Veyra.Alerting.AgentOutdated;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Api;
using Veyra.Alerting.Assistant;
using Veyra.Alerting.Digest;
using Veyra.Alerting.ErrorRates;
using Veyra.Alerting.Ignores;
using Veyra.Alerting.Incidents;
using Veyra.Alerting.Issues;
using Veyra.Alerting.Jobs;
using Veyra.Alerting.LogRules;
using Veyra.Alerting.MetricRules;
using Veyra.Alerting.Notifications;
using Veyra.Alerting.NotReporting;
using Veyra.Alerting.NPlusOne;
using Veyra.Alerting.Routing;
using Veyra.Alerting.Settings;
using Veyra.Alerting.Uptime;
using Veyra.Core;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Assistant;
using Veyra.Core.Maintenance;
using Veyra.Core.Schema;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Core.Things;
using Veyra.Core.Uptime;

namespace Veyra.Alerting;

/// <summary>
/// Registers the Alerting module with the dependency injection container. <c>Veyra.Api</c> calls it at startup.
/// </summary>
public static class AlertingServiceCollectionExtensions
{
    /// <summary>
    /// Registers the Alerting module: rule evaluation, the alerts it raises, and their notifications.
    /// </summary>
    /// <remarks>
    /// The module reads log rates through <see cref="Veyra.Core.Telemetry.ILogRates"/>, which the Storage module
    /// registers, and disk and latency figures through <see cref="Veyra.Core.Metrics.Health.IMetricHealth"/>, which
    /// the Query module registers. It offers its alerts to other modules as <see cref="IAlertStates"/>, one alert as
    /// <see cref="IAlertReader"/>, their history as <see cref="IAlertHistory"/>, and the backup rules' thresholds as
    /// <see cref="IBackupThresholds"/>.
    /// </remarks>
    /// <param name="services">The service collection to add the module to.</param>
    /// <param name="configuration">
    /// The application configuration. The module reads its <c>Veyra:Alerting</c> section.
    /// </param>
    /// <returns>The same <paramref name="services"/> instance, so calls can be chained.</returns>
    /// <exception cref="ArgumentNullException">
    /// <paramref name="services"/> or <paramref name="configuration"/> is null.
    /// </exception>
    public static IServiceCollection AddVeyraAlerting(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptions<AlertingOptions>()
            .Bind(configuration.GetSection(VeyraOptionNames.Alerting))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<AlertingOptions>, AlertingOptionsRules>();
        services.AddSingleton<IModuleSettings, AlertingSettings>();

        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<ISchemaMigrationSource, AlertingMigrations>();
        // Relations between blocks come from the Query module, when it is registered (ADR 0026).
        services.AddSingleton(provider => new IncidentGrouping(
            provider.GetService<IBlockRelations>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<ILogger<IncidentGrouping>>()));
        // Who hears an alert (ADR 0065): routes kept for a minute; teams and people come from Access when it is
        // registered.
        services.AddSingleton(provider => new ChannelRouting(
            provider.GetRequiredService<NpgsqlDataSource>(),
            provider.GetService<ITeamAudiences>(),
            provider.GetService<IPeopleAudiences>(),
            provider.GetRequiredService<TimeProvider>(),
            TimeSpan.FromMinutes(1),
            provider.GetService<IUptimeHealth>()));
        services.AddSingleton<FollowStore>();
        services.AddSingleton(provider => new PersonalChannels(
            provider.GetRequiredService<ChannelStore>(),
            provider.GetRequiredService<FollowStore>(),
            provider.GetRequiredService<ChannelRouting>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetService<IPeopleAudiences>(),
            provider.GetService<IUptimeHealth>()));
        services.AddSingleton(provider => new AlertStore(
            provider.GetRequiredService<NpgsqlDataSource>(),
            provider.GetRequiredService<IncidentGrouping>(),
            provider.GetRequiredService<ChannelRouting>()));
        services.AddSingleton<IncidentStore>();
        services.AddSingleton<IIncidentReader>(provider => provider.GetRequiredService<IncidentStore>());
        services.AddSingleton<IncidentDetailsBuilder>();
        services.AddSingleton(provider => new IncidentSweep(
            provider.GetRequiredService<NpgsqlDataSource>(),
            provider.GetRequiredService<IncidentGrouping>(),
            provider.GetRequiredService<ChannelRouting>()));
        services.AddSingleton<ITelemetryClearer, AlertClearer>();
        services.AddSingleton<IAlertStates>(provider => provider.GetRequiredService<AlertStore>());
        services.AddSingleton<IAlertReader>(provider => provider.GetRequiredService<AlertStore>());
        services.AddSingleton<IAlertHistory>(provider => provider.GetRequiredService<AlertStore>());
        services.AddSingleton<IBackupThresholds, BackupRuleThresholds>();
        services.AddSingleton<AlertIgnoreStore>();
        services.AddSingleton<AlertIgnores>();
        services.AddSingleton<AlertTransitions>();
        services.AddSingleton<ErrorRateEvaluator>();
        services.AddSingleton<MetricRuleEvaluator>();
        services.AddSingleton<AgentLossEvaluator>();
        services.AddSingleton<AgentOutdatedEvaluator>();
        services.AddSingleton<SilentBlocks>();
        services.AddSingleton<NotReportingEvaluator>();
        services.AddSingleton<UptimeEvaluator>();
        services.AddSingleton<NPlusOneFindingStore>();
        services.AddSingleton<NPlusOneEvaluator>();

        // The Advice list (ADR 0067): the findings the Query module's sweep hands over, and the one read over the
        // three tables of its sources, which also counts a thing's rows for its strip.
        services.AddSingleton<FindingStore>();
        services.AddSingleton<IFindingWriter>(provider => provider.GetRequiredService<FindingStore>());
        services.AddSingleton(provider => new AdviceReader(
            provider.GetRequiredService<NpgsqlDataSource>(),
            provider.GetService<IUptimeHealth>()));
        services.AddSingleton<IAdviceCounts>(provider => provider.GetRequiredService<AdviceReader>());

        // What belongs with a thing, for the Assistant (ADR 0070): its alerts, its advice, and its settings.
        services.AddSingleton<IRelatedThings, AlertingRelatedThings>();
        services.AddSingleton<IssueAlertEvaluator>();
        services.AddSingleton<JobFailedEvaluator>();

        // Alert rules on log queries (VEY-196, ADR 0060 section 5): counted by the log writer, checked from the counts.
        services.AddSingleton<LogRuleStore>();
        services.AddSingleton<LogRuleBook>();
        services.AddSingleton<LogRuleEvaluator>();
        services.AddSingleton<LogRuleService>();
        services.AddSingleton<AlertRuleRun>();
        services.AddSingleton<AlertDetailsBuilder>();
        services.AddHostedService<AlertEvaluation>();

        // Issues (VEY-98, ADR 0036): errors grouped as they arrive, read by the Issues screen.
        services.AddSingleton<IssueStore>();
        services.AddSingleton<IssueTracker>();
        services.AddHostedService<IssueTracking>();

        AddNotifications(services);
        AddControllers(services);

        return services;
    }

    private static void AddNotifications(IServiceCollection services)
    {
        // Webhook URLs are encrypted with the same key ring as session cookies. Access names the application; adding
        // Data Protection here as well keeps this module working on its own, and a second call changes nothing.
        services.AddDataProtection();

        // No redirects: a webhook that moved should be updated, and following one could send the message, and the
        // token in it, somewhere nobody chose.
        services.AddHttpClient(WebhookSender.ClientName)
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            });

        services.AddSingleton<ChannelStore>();
        services.AddSingleton<INotificationChannels>(provider => provider.GetRequiredService<ChannelStore>());
        services.AddSingleton<DeliveryStore>();
        services.AddSingleton<WebhookUrlProtector>();
        services.AddSingleton<WebhookSender>();
        services.AddSingleton<EmailSender>();
        services.AddSingleton<ChannelSender>();
        services.AddSingleton(provider => new ChannelService(
            provider.GetRequiredService<ChannelStore>(),
            provider.GetRequiredService<DeliveryStore>(),
            provider.GetRequiredService<WebhookUrlProtector>(),
            provider.GetRequiredService<ChannelSender>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ChannelRouting>(),
            provider.GetService<ITeamAudiences>()));
        services.AddSingleton(provider => new NotificationDispatcher(
            provider.GetRequiredService<DeliveryStore>(),
            provider.GetRequiredService<ChannelSender>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ILogger<NotificationDispatcher>>(),
            provider.GetRequiredService<IncidentSweep>(),
            provider.GetRequiredService<ChannelRouting>(),
            provider.GetService<IThingNames>()));
        services.AddHostedService<NotificationDispatch>();

        services.AddSingleton<DigestStore>();
        services.AddSingleton<DigestBuilder>();
        services.AddSingleton<DigestRun>();
        services.AddHostedService<DigestSending>();
    }

    // The controllers are public, as MVC requires, but the services they use stay internal to this module. So the
    // module builds its controllers itself. The host's AddControllersAsServices() only adds controllers that are not
    // registered yet.
    private static void AddControllers(IServiceCollection services)
    {
        services.AddTransient(provider => new AlertsController(
            provider.GetRequiredService<AlertDetailsBuilder>(),
            provider.GetRequiredService<AlertStore>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new IncidentsController(
            provider.GetRequiredService<IncidentStore>(),
            provider.GetRequiredService<IncidentDetailsBuilder>(),
            provider.GetRequiredService<AlertIgnores>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new IssuesController(
            provider.GetRequiredService<IssueStore>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new NPlusOneFindingsController(
            provider.GetRequiredService<NPlusOneFindingStore>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new AdviceController(
            provider.GetRequiredService<AdviceReader>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new AlertIgnoresController(
            provider.GetRequiredService<AlertIgnores>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new AlertLimitsController(
            provider.GetRequiredService<AlertIgnores>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new LogRulesController(
            provider.GetRequiredService<LogRuleService>(),
            provider.GetRequiredService<AlertStore>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new NotificationChannelsController(
            provider.GetRequiredService<ChannelService>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>()));
        services.AddTransient(provider => new AccountNotificationsController(
            provider.GetRequiredService<PersonalChannels>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new DigestController(
            provider.GetRequiredService<DigestBuilder>(),
            provider.GetRequiredService<ChannelStore>(),
            provider.GetRequiredService<IOptionsMonitor<AlertingOptions>>(),
            provider.GetRequiredService<TimeProvider>()));
    }
}
