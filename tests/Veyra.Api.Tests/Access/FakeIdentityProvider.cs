using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace Veyra.Api.Tests.Access;

/// <summary>
/// An OpenID Connect provider inside the test (VEY-13): Veyra's handler is pointed at its configuration and its token
/// endpoint, which answers with an ID token it signs, carrying the nonce Veyra asked for. Nothing leaves the process.
/// </summary>
internal sealed class FakeIdentityProvider : HttpMessageHandler
{
    /// <summary>The provider's issuer.</summary>
    public const string Issuer = "https://login.example.com/tenant/v2.0";

    /// <summary>The client ID Veyra is registered with.</summary>
    public const string ClientId = "veyra-test";

    private readonly RsaSecurityKey _key = new(RSA.Create(2048)) { KeyId = "test-key" };

    /// <summary>The settings that switch single sign-on on and point it at this provider.</summary>
    public static (string Key, string Value)[] Settings(string defaultRole = "Viewer") =>
    [
        ("Veyra:Access:SingleSignOn:Enabled", "true"),
        ("Veyra:Access:SingleSignOn:Name", "Example"),
        ("Veyra:Access:SingleSignOn:Authority", Issuer),
        ("Veyra:Access:SingleSignOn:ClientId", ClientId),
        ("Veyra:Access:SingleSignOn:ClientSecret", "test-secret"),
        ("Veyra:Access:SingleSignOn:DefaultRole", defaultRole),
    ];

    /// <summary>The person the next token names: subject, email, name, and roles.</summary>
    public (string Subject, string Email, string Name, string[] Roles) Person { get; set; } =
        ("ana-subject", "ana@example.com", "Ana K", ["Veyra.Editor"]);

    /// <summary>The nonce Veyra sent with the sign-in, which the token must carry back.</summary>
    public string? Nonce { get; set; }

    /// <summary>The code_verifier Veyra sent to the token endpoint, for the PKCE check.</summary>
    public string? CodeVerifier { get; private set; }

    /// <summary>The factory with Veyra's handler pointed at this provider.</summary>
    /// <param name="factory">The Veyra factory.</param>
    /// <returns>The factory to make clients from.</returns>
    public WebApplicationFactory<Program> Serve(WebApplicationFactory<Program> factory) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            services.PostConfigure<OpenIdConnectOptions>(_singleSignOnScheme, options =>
            {
                var configuration = new OpenIdConnectConfiguration
                {
                    Issuer = Issuer,
                    AuthorizationEndpoint = "https://login.example.com/authorize",
                    TokenEndpoint = "https://login.example.com/token",
                };
                configuration.SigningKeys.Add(_key);
                options.Configuration = configuration;
                options.ConfigurationManager =
                    new StaticConfigurationManager<OpenIdConnectConfiguration>(configuration);
                options.Backchannel = new HttpClient(this);
            })));

    /// <summary>A client of the factory that follows no redirect, so each step can be checked.</summary>
    /// <param name="factory">The factory from <see cref="Serve"/>.</param>
    /// <returns>The client, over HTTPS, keeping cookies.</returns>
    public static HttpClient Client(WebApplicationFactory<Program> factory) =>
        factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            AllowAutoRedirect = false,
        });

    /// <summary>
    /// Runs the browser's part of a sign-in from the start's redirect: reads the state and nonce the provider gets,
    /// and posts its answer back to Veyra's callback, as the provider's form would.
    /// </summary>
    /// <param name="client">The browser.</param>
    /// <param name="toProvider">Veyra's redirect to the provider.</param>
    /// <returns>Veyra's answer to the callback.</returns>
    public async Task<HttpResponseMessage> AnswerAsync(HttpClient client, HttpResponseMessage toProvider)
    {
        var location = toProvider.Headers.Location
            ?? throw new InvalidOperationException("No redirect to the provider.");
        var query = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(location.Query);
        Nonce = query["nonce"];

        using var form = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["code"] = "the-code",
            ["state"] = query["state"]!,
        });

        return await client.PostAsync(new Uri("/signin-oidc", UriKind.Relative), form);
    }

    /// <inheritdoc />
    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        var body = request.Content is null ? string.Empty : await request.Content.ReadAsStringAsync(cancellationToken);
        CodeVerifier = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(body).TryGetValue(
            "code_verifier",
            out var verifier)
            ? verifier.ToString()
            : null;

        var claims = new Dictionary<string, object>
        {
            ["sub"] = Person.Subject,
            ["email"] = Person.Email,
            ["name"] = Person.Name,
            ["roles"] = Person.Roles,
            ["nonce"] = Nonce ?? string.Empty,
        };
        var token = new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = Issuer,
            Audience = ClientId,
            Claims = claims,
            IssuedAt = DateTime.UtcNow,
            NotBefore = DateTime.UtcNow.AddMinutes(-1),
            Expires = DateTime.UtcNow.AddMinutes(5),
            SigningCredentials = new SigningCredentials(_key, SecurityAlgorithms.RsaSha256),
        });
        var answer = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["id_token"] = token,
            ["access_token"] = "an-access-token",
            ["token_type"] = "Bearer",
            ["expires_in"] = 300,
        });

        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(answer, Encoding.UTF8, "application/json"),
        };
    }

    // The handler's scheme, as Veyra names it.
    private const string _singleSignOnScheme = "Veyra.SingleSignOn";
}
