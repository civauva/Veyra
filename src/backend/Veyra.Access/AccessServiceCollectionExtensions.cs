using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Veyra.Access.About;
using Veyra.Access.Agents;
using Veyra.Access.Api;
using Veyra.Access.History;
using Veyra.Access.Keys;
using Veyra.Access.Overview;
using Veyra.Access.Pins;
using Veyra.Access.SecondFactor;
using Veyra.Access.Sessions;
using Veyra.Access.Settings;
using Veyra.Access.Setup;
using Veyra.Access.SingleSignOn;
using Veyra.Access.Teams;
using Veyra.Access.Users;
using Veyra.Access.Views;
using Veyra.Core;
using Veyra.Core.Audit;
using Veyra.Core.Maintenance;
using Veyra.Core.Schema;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Core.Telemetry;

namespace Veyra.Access;

/// <summary>
/// Registers the Access module with the dependency injection container. <c>Veyra.Api</c> calls it at startup.
/// </summary>
public static class AccessServiceCollectionExtensions
{
    /// <summary>The header that carries the antiforgery token on requests that change state.</summary>
    public const string AntiforgeryHeaderName = "X-Veyra-Antiforgery";

    /// <summary>The rate limiting policy for sign-in and first-run setup.</summary>
    public const string SignInRateLimitPolicy = "veyra.sign-in";

    private const string _sessionCookieName = "veyra.session";

    private const string _antiforgeryCookieName = "veyra.antiforgery";

    // Between the password and the second factor (ADR 0011).
    private const string _pendingCookieName = "veyra.pending";

    // What the single sign-on provider vouched for, between its callback and the session (VEY-13).
    private const string _externalCookieName = "veyra.external";

    private static readonly TimeSpan _pendingLifetime = TimeSpan.FromMinutes(5);

    /// <summary>
    /// Registers the Access module: users, roles, sessions, ingestion keys, and first-run setup (ADR 0008).
    /// </summary>
    /// <remarks>
    /// <para>
    /// Everything is denied by default: the fallback authorization policy requires a signed-in user, so an endpoint
    /// is only public when it says <c>[AllowAnonymous]</c>.
    /// </para>
    /// <para>
    /// The host still has to add the middleware: authentication, authorization, and rate limiting.
    /// </para>
    /// </remarks>
    /// <param name="services">The service collection to add the module to.</param>
    /// <param name="configuration">
    /// The application configuration. The module reads its <c>Veyra:Access</c> section.
    /// </param>
    /// <returns>The same <paramref name="services"/> instance, so calls can be chained.</returns>
    /// <exception cref="ArgumentNullException">
    /// <paramref name="services"/> or <paramref name="configuration"/> is null.
    /// </exception>
    public static IServiceCollection AddVeyraAccess(this IServiceCollection services, IConfiguration configuration)
    {
        ArgumentNullException.ThrowIfNull(services);
        ArgumentNullException.ThrowIfNull(configuration);

        services.AddOptions<AccessOptions>()
            .Bind(configuration.GetSection(VeyraOptionNames.Access))
            .ValidateOnStart();
        services.AddSingleton<IValidateOptions<AccessOptions>, AccessOptionsRules>();
        services.AddSingleton<IModuleSettings, AccessSettings>();

        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<ISchemaMigrationSource, AccessMigrations>();

        services.AddSingleton<BuildIdentity>();

        services.AddSingleton<IPasswordHasher<AccessUser>, PasswordHasher<AccessUser>>();
        services.AddSingleton<PasswordPolicy>();
        services.AddSingleton<UserStore>();
        services.AddSingleton<TeamStore>();
        services.AddSingleton<AccessCache>();

        // Alerting asks who hears an incident through these (ADR 0065). Systems come from the Query module, when it
        // is registered.
        services.AddSingleton<ITeamAudiences>(provider => new TeamAudiences(
            provider.GetRequiredService<AccessCache>(),
            provider.GetService<ISystemBlocks>()));
        services.AddSingleton<IPeopleAudiences>(provider => new PeopleAudiences(
            provider.GetRequiredService<UserStore>(),
            provider.GetRequiredService<AccessCache>(),
            provider.GetService<ISystemBlocks>()));
        services.AddSingleton<TeamService>();
        services.AddHttpContextAccessor();
        services.AddSingleton<ICallerAccess, HttpCallerAccess>();
        services.AddSingleton<UserService>();
        services.AddSingleton<AuditReaders>();
        services.AddSingleton<SignInService>();
        services.AddSingleton<ProviderSignIn>();
        services.AddSingleton<SingleSignOnTests>();
        services.AddSingleton<SessionStore>();
        services.AddSingleton<SessionService>();
        services.AddSingleton<SignInEventStore>();
        services.AddSingleton<UserEventStore>();
        services.AddSingleton<SecondFactorStore>();
        services.AddSingleton<SecondFactorService>();
        services.AddSingleton<AccessSettingStore>();
        services.AddSingleton<SavedSettingsRuntime>();
        services.AddSingleton<SettingStore>();
        services.AddSingleton<SettingsService>();
        services.AddSingleton<IMonitoringHistory, MonitoringHistory>();
        services.AddSingleton<ISavedSettings, SavedSettings>();
        services.AddHostedService<SavedSettingsRefreshService>();
        services.AddSingleton<UserDirectory>();
        services.AddSingleton<SavedViewStore>();
        services.AddSingleton<SavedViewService>();
        services.AddSingleton<OverviewLayoutStore>();
        services.AddSingleton<OverviewLayoutService>();
        services.AddSingleton<PinStore>();
        services.AddSingleton<AccessCleanup>();
        services.AddHostedService<AccessCleanupService>();
        services.AddSingleton<SetupService>();
        services.AddSingleton<IngestionKeyStore>();
        services.AddSingleton<IngestionKeyService>();
        services.AddSingleton<IngestionKeyValidator>();
        services.AddSingleton<IIngestionKeyValidator>(provider => provider.GetRequiredService<IngestionKeyValidator>());
        services.AddSingleton<IIngestionKeyIssuer, IngestionKeyIssuer>();
        services.AddSingleton<BrowserAppStore>();
        services.AddSingleton<BrowserAppKeys>();
        services.AddSingleton<IBrowserAppKeys>(provider => provider.GetRequiredService<BrowserAppKeys>());
        services.AddSingleton<BrowserAppService>();

        // Agent keys for AI agents over MCP (ADR 0084), and the secret that marks the MCP server's own reads.
        services.AddSingleton<AgentKeyStore>();
        services.AddSingleton<AgentKeyService>();
        services.TryAddSingleton<AgentCalls>();

        // The Ingestion module counts what browser apps send; its registration wins over this stand-in whichever
        // module is added first.
        services.TryAddSingleton<IBrowserTraffic, NoBrowserTraffic>();

        // A fixed application name keeps cookies readable when the image or its path changes between versions.
        services.AddDataProtection().SetApplicationName("Veyra");

        AddControllers(services);
        AddSessions(services, configuration);
        AddPolicies(services);
        AddAntiforgery(services);
        AddSignInRateLimit(services);

        return services;
    }

    // The controllers are public, as MVC requires, but the services they use stay internal to this module. So the
    // module builds its controllers itself. The host must call AddControllersAsServices() for MVC to use these.
    private static void AddControllers(IServiceCollection services)
    {
        // Every request that names an environment the person does not see answers 404 (ADR 0047).
        services.Configure<MvcOptions>(options => options.Filters.Add<EnvironmentScopeFilter>());

        services.AddTransient(provider => new SetupController(provider.GetRequiredService<SetupService>()));
        services.AddTransient(provider => new SessionController(
            provider.GetRequiredService<SignInService>(),
            provider.GetRequiredService<SessionService>(),
            provider.GetRequiredService<SecondFactorService>(),
            provider.GetRequiredService<UserService>(),
            provider.GetRequiredService<UserStore>(),
            provider.GetRequiredService<IAntiforgery>(),
            provider.GetRequiredService<IOptionsMonitor<AccessOptions>>(),
            provider.GetRequiredService<AccessCache>(),
            provider.GetRequiredService<PinStore>()));
        services.AddTransient(provider => new SingleSignOnController(
            provider.GetRequiredService<ProviderSignIn>(),
            provider.GetRequiredService<SessionService>(),
            provider.GetRequiredService<SingleSignOnTests>(),
            provider.GetRequiredService<IOptionsMonitor<AccessOptions>>()));
        services.AddTransient(provider => new PreviewController(
            provider.GetRequiredService<UserStore>(),
            provider.GetRequiredService<AccessCache>(),
            provider.GetRequiredService<IAuditWriter>(),
            provider.GetRequiredService<IOptionsMonitor<AccessOptions>>(),
            provider.GetRequiredService<TimeProvider>(),
            provider.GetRequiredService<PinStore>()));
        services.AddTransient(provider => new TeamsController(
            provider.GetRequiredService<TeamService>(),
            provider.GetRequiredService<UserStore>(),
            provider.GetRequiredService<AccessCache>()));
        services.AddTransient(provider => new UsersController(
            provider.GetRequiredService<UserService>(),
            provider.GetRequiredService<UserDirectory>(),
            provider.GetRequiredService<SecondFactorService>(),
            provider.GetRequiredService<SessionService>(),
            provider.GetRequiredService<AuditReaders>(),
            provider.GetRequiredService<TeamService>(),
            provider.GetRequiredService<TimeProvider>()));
        services.AddTransient(provider => new AccountController(
            provider.GetRequiredService<UserDirectory>(),
            provider.GetRequiredService<UserService>(),
            provider.GetRequiredService<SignInService>(),
            provider.GetRequiredService<SecondFactorService>(),
            provider.GetRequiredService<SessionService>(),
            provider.GetRequiredService<PinStore>()));
        services.AddTransient(provider =>
            new IngestionKeysController(provider.GetRequiredService<IngestionKeyService>()));
        services.AddTransient(provider => new AgentKeysController(
            provider.GetRequiredService<AgentKeyService>(),
            provider.GetRequiredService<TimeProvider>()));
        services.AddTransient(provider => new BrowserAppsController(
            provider.GetRequiredService<BrowserAppService>(),
            provider.GetRequiredService<IBrowserTraffic>()));
        services.AddTransient(provider => new FrontEndsController(
            provider.GetRequiredService<BrowserAppService>(),
            provider.GetRequiredService<IBrowserTraffic>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new SettingsController(
            provider.GetRequiredService<SettingsService>(),
            provider.GetRequiredService<ICallerAccess>()));
        services.AddTransient(provider => new ViewsController(provider.GetRequiredService<SavedViewService>()));
        services.AddTransient(provider => new OverviewLayoutController(
            provider.GetRequiredService<OverviewLayoutService>()));
        services.AddTransient(provider => new ClearTelemetryController(
            provider.GetServices<ITelemetryClearer>(),
            provider.GetRequiredService<IMonitoringHistory>(),
            provider.GetRequiredService<ILogger<ClearTelemetryController>>()));
        services.AddTransient(provider => new AboutController(provider.GetRequiredService<BuildIdentity>()));
    }

    private static void AddSessions(IServiceCollection services, IConfiguration configuration)
    {
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = _sessionCookieName;
                options.Cookie.HttpOnly = true;

                // Lax, not Strict: a Strict cookie is not sent on the redirect back from single sign-on (ADR 0008).
                options.Cookie.SameSite = SameSiteMode.Lax;
                options.SlidingExpiration = true;

                // An API answers with status codes; redirects to a login page would confuse every client.
                options.Events.OnRedirectToLogin = context =>
                    WriteStatusAsync(context, StatusCodes.Status401Unauthorized);
                options.Events.OnRedirectToAccessDenied = context =>
                    WriteStatusAsync(context, StatusCodes.Status403Forbidden);
                options.Events.OnValidatePrincipal = SessionPrincipal.ValidateAsync;

                // A request with an agent key is the agent's, never a session's (ADR 0084).
                options.ForwardDefaultSelector = context =>
                    AgentAuthentication.Presents(context) ? AgentAuthentication.SchemeName : null;
            })
            .AddCookie(SessionPrincipal.PendingScheme, options =>
            {
                // Only allows the next sign-in step, for five minutes. Strict, because it never follows a redirect
                // from elsewhere, so no other site can make a browser send it.
                options.Cookie.Name = _pendingCookieName;
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Strict;
                options.ExpireTimeSpan = _pendingLifetime;
                options.SlidingExpiration = false;
                options.Events.OnRedirectToLogin = context =>
                    WriteStatusAsync(context, StatusCodes.Status401Unauthorized);
                options.Events.OnRedirectToAccessDenied = context =>
                    WriteStatusAsync(context, StatusCodes.Status403Forbidden);
            })
            .AddCookie(SingleSignOnSetup.ExternalScheme, options =>
            {
                // What the provider vouched for, from its callback to Veyra's own sign-in, for five minutes. Lax, as it
                // is set on the provider's redirect back.
                options.Cookie.Name = _externalCookieName;
                options.Cookie.HttpOnly = true;
                options.Cookie.SameSite = SameSiteMode.Lax;
                options.ExpireTimeSpan = SingleSignOnSetup.ExternalLifetime;
                options.SlidingExpiration = false;
                options.Events.OnRedirectToLogin = context =>
                    WriteStatusAsync(context, StatusCodes.Status401Unauthorized);
                options.Events.OnRedirectToAccessDenied = context =>
                    WriteStatusAsync(context, StatusCodes.Status403Forbidden);
            })
            .AddOpenIdConnect(SingleSignOnSetup.Scheme, _ => { })
            .AddScheme<AuthenticationSchemeOptions, AgentAuthentication>(AgentAuthentication.SchemeName, _ => { });

        // The session lasts as long as the idle timeout on the Settings screen. The cookie options are built again
        // whenever the Access section reloads, so a saved change applies to the next request (ADR 0017). They read
        // configuration itself, not IOptionsMonitor<AccessOptions>: a monitor rebuilds its options inside the reload
        // callback, possibly before the Access options have dropped their old value.
        var access = configuration.GetSection(VeyraOptionNames.Access);
        services.AddOptions<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme)
            .Configure(options => options.ExpireTimeSpan =
                access.GetValue<TimeSpan?>(nameof(AccessOptions.SessionIdleTimeout))
                    ?? new AccessOptions().SessionIdleTimeout);
        services.AddSingleton<IOptionsChangeTokenSource<CookieAuthenticationOptions>>(
            new ConfigurationChangeTokenSource<CookieAuthenticationOptions>(
                CookieAuthenticationDefaults.AuthenticationScheme,
                access));

        // Secure cookies everywhere except local development over plain HTTP.
        services.AddOptions<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme)
            .Configure<IHostEnvironment>((options, environment) =>
                options.Cookie.SecurePolicy = SecurePolicy(environment));
        services.AddOptions<CookieAuthenticationOptions>(SessionPrincipal.PendingScheme)
            .Configure<IHostEnvironment>((options, environment) =>
                options.Cookie.SecurePolicy = SecurePolicy(environment));
        services.AddOptions<CookieAuthenticationOptions>(SingleSignOnSetup.ExternalScheme)
            .Configure<IHostEnvironment>((options, environment) =>
                options.Cookie.SecurePolicy = SecurePolicy(environment));

        // Single sign-on (VEY-13): the handler's options come from the saved settings and are built again when they
        // change, as the session cookie's are, so a new provider or secret applies to the next sign-in.
        services.AddOptions<OpenIdConnectOptions>(SingleSignOnSetup.Scheme)
            .Configure<IHostEnvironment>((options, environment) => SingleSignOnSetup.Configure(
                options,
                access.GetSection(nameof(AccessOptions.SingleSignOn)).Get<SingleSignOnOptions>()
                    ?? new SingleSignOnOptions(),
                SecurePolicy(environment) == CookieSecurePolicy.Always));
        services.AddSingleton<IOptionsChangeTokenSource<OpenIdConnectOptions>>(
            new ConfigurationChangeTokenSource<OpenIdConnectOptions>(SingleSignOnSetup.Scheme, access));
    }

    private static void AddPolicies(IServiceCollection services)
    {
        services.AddAuthorizationBuilder()
            .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
            .AddPolicy(VeyraPolicies.Viewer, policy => RequireRole(policy, VeyraRole.Viewer))
            .AddPolicy(VeyraPolicies.Editor, policy => RequireRole(policy, VeyraRole.Editor))
            .AddPolicy(VeyraPolicies.Admin, policy => RequireRole(policy, VeyraRole.Admin))
            .AddPolicy(VeyraPolicies.Audit, policy => policy.RequireAuthenticatedUser().RequireAssertion(context =>
                context.User.Role() == VeyraRole.Admin
                || context.User.HasClaim(VeyraPolicies.AuditorClaimType, "true")));

        // One policy per area and level, and the Simple view's limit (ADR 0047), all read from the access the
        // session check computed for the request.
        var builder = services.AddAuthorizationBuilder();

        foreach (var area in AccessAreas.All)
        {
            foreach (var level in new[] { AreaLevel.View, AreaLevel.Edit })
            {
                builder.AddPolicy(AccessAreas.Policy(area, level), policy => policy.RequireAuthenticatedUser()
                    .RequireAssertion(context => CallerOf(context).May(area, level)));
            }
        }

        builder.AddPolicy(AreaPolicies.AdvancedView, policy => policy.RequireAuthenticatedUser()
            .RequireAssertion(context => !CallerOf(context).SimpleOnly));
    }

    // In endpoint routing the resource being authorized is the request itself.
    private static CallerAccess CallerOf(AuthorizationHandlerContext context) =>
        context.Resource is HttpContext http
            ? http.RequestServices.GetRequiredService<ICallerAccess>().Current
            : CallerAccess.Nobody;

    private static void AddAntiforgery(IServiceCollection services)
    {
        services.AddAntiforgery(options =>
        {
            options.HeaderName = AntiforgeryHeaderName;
            options.Cookie.Name = _antiforgeryCookieName;
            options.Cookie.HttpOnly = true;
            options.Cookie.SameSite = SameSiteMode.Strict;
        });

        services.AddOptions<AntiforgeryOptions>()
            .Configure<IHostEnvironment>((options, environment) =>
                options.Cookie.SecurePolicy = SecurePolicy(environment));
    }

    private static void AddSignInRateLimit(IServiceCollection services)
    {
        services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

            // Ten attempts per minute per client address, or per IPv6 network (SignInRateLimit). Lockout protects
            // each account; this protects Veyra from one address trying many accounts.
            options.AddPolicy(SignInRateLimitPolicy, context => RateLimitPartition.GetFixedWindowLimiter(
                SignInRateLimit.Partition(context.Connection.RemoteIpAddress),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) }));
        });
    }

    private static void RequireRole(AuthorizationPolicyBuilder policy, VeyraRole minimum) =>
        policy.RequireAuthenticatedUser().RequireAssertion(context => context.User.Role() >= minimum);

    private static CookieSecurePolicy SecurePolicy(IHostEnvironment environment) =>
        environment.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;

    private static Task WriteStatusAsync(
        Microsoft.AspNetCore.Authentication.RedirectContext<CookieAuthenticationOptions> context,
        int status)
    {
        context.Response.StatusCode = status;

        return Task.CompletedTask;
    }
}
