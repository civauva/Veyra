# Installs the Veyra agent on Windows (ADR 0019): the official OpenTelemetry Collector run by its OpAMP supervisor,
# as the Windows service "veyra-agent". Veyra serves this script with its own address filled in.
#
# Run in PowerShell as an administrator, with the code from Settings -> Agents:
#   irm __VEYRA_URL__/v1/agents/install.ps1 | iex; Install-VeyraAgent -Code XXXX-XXXX-XXXX
# Update an installed agent to the version this Veyra expects, keeping its key and settings (VEY-127):
#   irm __VEYRA_URL__/v1/agents/install.ps1 | iex; Update-VeyraAgent
# Remove the agent again with:
#   irm __VEYRA_URL__/v1/agents/install.ps1 | iex; Uninstall-VeyraAgent
#
# The programs come from OpenTelemetry's releases on GitHub and are checked against the SHA-256 values below, which
# Veyra pins with the version it tests. The agent only connects out: to Veyra, and to the servers it reads.

$VeyraUrl = '__VEYRA_URL__'
$VeyraAgentVersion = '__VERSION__'
$VeyraAgentSupervisorSha256 = '__SUPERVISOR_WINDOWS_AMD64__'
$VeyraAgentCollectorSha256 = '__COLLECTOR_WINDOWS_AMD64__'
$VeyraAgentPrograms = '__WINDOWS_PROGRAMS__'
$VeyraAgentData = '__WINDOWS_DATA__'
$VeyraAgentService = 'veyra-agent'

function Assert-VeyraAgentAdministrator {
    $identity = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()

    if (-not $identity.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Run PowerShell as an administrator: installing a service needs it.'
    }
}

function Get-VeyraAgentFile([string] $Url, [string] $Path, [string] $Sha256) {
    # A file downloaded before and still intact is used again, so a second try does not download it again.
    if ((Test-Path $Path) -and ((Get-FileHash $Path -Algorithm SHA256).Hash -eq $Sha256)) {
        return
    }

    Write-Host "Downloading $(Split-Path $Url -Leaf)..."
    Invoke-WebRequest -Uri $Url -OutFile $Path -UseBasicParsing

    if ((Get-FileHash $Path -Algorithm SHA256).Hash -ne $Sha256) {
        Remove-Item $Path -Force
        throw "$(Split-Path $Url -Leaf) does not match the SHA-256 Veyra expects. Nothing was installed."
    }
}

function Initialize-VeyraAgentSession {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 'Tls12'
    Assert-VeyraAgentAdministrator
}

function Get-VeyraAgentPrograms {
    # Downloads the pinned programs into the agent's folder and checks them, before anything installed changes.
    $downloads = Join-Path $VeyraAgentData 'downloads'
    $release = 'https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download'
    New-Item -ItemType Directory -Force -Path $VeyraAgentPrograms, $downloads | Out-Null

    $supervisorFile = Join-Path $downloads "opampsupervisor_$($VeyraAgentVersion)_windows_amd64.exe"
    $collectorFile = Join-Path $downloads "otelcol-contrib_$($VeyraAgentVersion)_windows_amd64.tar.gz"
    Get-VeyraAgentFile "$release/cmd%2Fopampsupervisor%2Fv$VeyraAgentVersion/$(Split-Path $supervisorFile -Leaf)" `
        $supervisorFile $VeyraAgentSupervisorSha256
    Get-VeyraAgentFile "$release/v$VeyraAgentVersion/$(Split-Path $collectorFile -Leaf)" `
        $collectorFile $VeyraAgentCollectorSha256

    return @{ Supervisor = $supervisorFile; Collector = $collectorFile }
}

function Copy-VeyraAgentPrograms($Files) {
    Copy-Item $Files.Supervisor (Join-Path $VeyraAgentPrograms 'opampsupervisor.exe') -Force
    tar.exe -xzf $Files.Collector -C $VeyraAgentPrograms otelcol-contrib.exe

    if ($LASTEXITCODE -ne 0) {
        throw 'The Collector could not be unpacked.'
    }
}

function Install-VeyraAgent {
    [CmdletBinding()]
    param(
        # The one-time code from Settings -> Agents, such as K7QM-4TWX-9PRA.
        [Parameter(Mandatory = $true)] [string] $Code
    )

    # Dot-sourced, so its preferences hold in the calling function and not in the person's session.
    . Initialize-VeyraAgentSession

    $state = Join-Path $VeyraAgentData 'state'
    $config = Join-Path $VeyraAgentData 'supervisor.yaml'
    New-Item -ItemType Directory -Force -Path $VeyraAgentData, $state | Out-Null

    # Only the system and administrators may read the agent's folder: its start-up file holds the agent's key.
    icacls $VeyraAgentData /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null

    $files = Get-VeyraAgentPrograms

    Write-Host 'Asking Veyra for the agent''s settings...'
    $body = @{ code = $Code; platform = 'Windows' } | ConvertTo-Json

    try {
        $startup = Invoke-RestMethod -Method Post -Uri "$VeyraUrl/v1/agents/enroll" -ContentType 'application/json' `
            -Body $body -UseBasicParsing
    }
    catch {
        throw 'Veyra did not accept the code: it is wrong, used, or older than an hour. Make a new one under Settings -> Agents.'
    }

    $existing = Get-Service -Name $VeyraAgentService -ErrorAction SilentlyContinue

    if ($existing -and $existing.Status -ne 'Stopped') {
        Stop-Service -Name $VeyraAgentService -Force
    }

    Copy-VeyraAgentPrograms $files

    # Without a byte-order mark, which YAML readers do not expect.
    [IO.File]::WriteAllText($config, $startup, (New-Object Text.UTF8Encoding $false))

    # The supervisor writes to the Application event log under its service's name.
    if (-not [Diagnostics.EventLog]::SourceExists($VeyraAgentService)) {
        [Diagnostics.EventLog]::CreateEventSource($VeyraAgentService, 'Application')
    }

    if (-not $existing) {
        New-Service -Name $VeyraAgentService -DisplayName 'Veyra agent' -StartupType Automatic `
            -Description 'Reads database servers for Veyra: the OpenTelemetry Collector run by its OpAMP supervisor.' `
            -BinaryPathName "`"$(Join-Path $VeyraAgentPrograms 'opampsupervisor.exe')`" --config `"$config`"" | Out-Null

        # Restarted a minute after it stops unexpectedly.
        sc.exe failure $VeyraAgentService reset= 86400 actions= restart/60000/restart/60000/restart/60000 | Out-Null
    }

    Start-Service -Name $VeyraAgentService
    Write-Host 'The Veyra agent is installed and running. Settings -> Agents shows it online within a minute.'
}

function Test-VeyraAgentCollectorRuns([string] $Collector) {
    # The service runs the supervisor, which stays up while it restarts a Collector that fails, so the Collector itself
    # is looked for: a process started from the installed program.
    $running = Get-Process -Name 'otelcol-contrib' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $Collector }

    return $null -ne $running
}

function Update-VeyraAgent {
    [CmdletBinding()]
    param()

    # Dot-sourced, so its preferences hold in the calling function and not in the person's session.
    . Initialize-VeyraAgentSession

    $config = Join-Path $VeyraAgentData 'supervisor.yaml'
    $supervisor = Join-Path $VeyraAgentPrograms 'opampsupervisor.exe'
    $collector = Join-Path $VeyraAgentPrograms 'otelcol-contrib.exe'
    $installed = (Get-Service -Name $VeyraAgentService -ErrorAction SilentlyContinue) -and
        (Test-Path $config) -and (Test-Path $supervisor) -and (Test-Path $collector)

    if (-not $installed) {
        throw 'No Veyra agent is installed on this machine. Install it with a code from Settings -> Agents.'
    }

    # Downloaded, checked, and tried first: until the service stops, a failure leaves the running agent as it was.
    $files = Get-VeyraAgentPrograms
    $next = Join-Path $VeyraAgentData 'downloads\next'
    New-Item -ItemType Directory -Force -Path $next | Out-Null
    tar.exe -xzf $files.Collector -C $next otelcol-contrib.exe

    if ($LASTEXITCODE -ne 0) {
        throw 'The Collector could not be unpacked. Nothing was changed.'
    }

    & (Join-Path $next 'otelcol-contrib.exe') --version | Out-Null

    if ($LASTEXITCODE -ne 0) {
        throw "The Collector of version $VeyraAgentVersion does not run on this machine. Nothing was changed."
    }

    # The programs that run now are kept beside the new ones, to come back if the new ones do not run.
    Copy-Item $supervisor "$supervisor.previous" -Force
    Copy-Item $collector "$collector.previous" -Force

    Write-Host "Updating the Veyra agent to version $VeyraAgentVersion..."
    Stop-Service -Name $VeyraAgentService -Force

    try {
        Copy-Item $files.Supervisor $supervisor -Force
        Copy-Item (Join-Path $next 'otelcol-contrib.exe') $collector -Force
        Start-Service -Name $VeyraAgentService
        Start-Sleep -Seconds 20

        if ((Get-Service -Name $VeyraAgentService).Status -ne 'Running') {
            throw 'its service stopped after it started'
        }

        if (-not (Test-VeyraAgentCollectorRuns $collector)) {
            throw 'its Collector did not keep running'
        }
    }
    catch {
        $reason = $_.Exception.Message

        try {
            Stop-Service -Name $VeyraAgentService -Force -ErrorAction SilentlyContinue
            Copy-Item "$supervisor.previous" $supervisor -Force
            Copy-Item "$collector.previous" $collector -Force
        }
        finally {
            # Started again whatever the restore met, so the agent is never left stopped.
            Start-Service -Name $VeyraAgentService -ErrorAction SilentlyContinue
        }

        throw "Version $VeyraAgentVersion did not run ($reason), so the agent runs its previous version again. Its log is in the Application event log under $VeyraAgentService."
    }

    # Its start-up file, with its key, and its settings stay as they were.
    Write-Host "The Veyra agent runs version $VeyraAgentVersion. Settings -> Agents shows it within a minute."
}

function Uninstall-VeyraAgent {
    [CmdletBinding()]
    param()

    $ErrorActionPreference = 'Stop'
    Assert-VeyraAgentAdministrator

    if (Get-Service -Name $VeyraAgentService -ErrorAction SilentlyContinue) {
        Stop-Service -Name $VeyraAgentService -Force
        sc.exe delete $VeyraAgentService | Out-Null
    }

    if ([Diagnostics.EventLog]::SourceExists($VeyraAgentService)) {
        [Diagnostics.EventLog]::DeleteEventSource($VeyraAgentService)
    }

    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $VeyraAgentPrograms, $VeyraAgentData
    Write-Host 'The Veyra agent is removed. Remove it under Settings -> Agents too, which revokes its key.'
}
