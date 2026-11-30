namespace Veyra.Query.Code;

/// <summary>Where a service's repository is kept (ADR 0034). Each has its own API for reading a file.</summary>
public enum CodeProvider
{
    /// <summary>GitHub, or GitHub Enterprise Server at the code source's server address.</summary>
    GitHub,

    /// <summary>GitLab, or a GitLab server of its own.</summary>
    GitLab,

    /// <summary>Azure DevOps Services, or Azure DevOps Server at the code source's server address.</summary>
    AzureDevOps,

    /// <summary>Bitbucket Cloud, or Bitbucket Data Center at the code source's server address.</summary>
    Bitbucket,
}
