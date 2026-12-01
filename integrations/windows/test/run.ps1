<#
.SYNOPSIS
Checks integrations/windows against a real Collector on this Windows machine (VEY-35).

.DESCRIPTION
Runs otelcol-contrib with collector.yaml, iis.yaml, and services.yaml for 45 seconds, writing to a file instead of
Veyra, then checks what it wrote with check.mjs: the host's metrics, Event Log errors, IIS requests as logs of a
site's service, and the Service Control Manager's changes of services (ADR 0049). Without -WithIis, the W3C log
reader reads a sample log written here, and IIS's own metrics are not checked. Either way a test site, W3SVC90, has
an old daily log and gets a new day's file while the Collector runs, so the check sees that only each site's two
newest files are read (VEY-142). Needs Node.js.

.PARAMETER Collector
The path to otelcol-contrib.exe, 0.140.1 like Veyra's agent.

.PARAMETER WithIis
IIS runs on this machine and serves http://localhost/: the check requests pages and expects IIS's metrics too.

.PARAMETER WriteEvent
Writes an error to the Application log first, and restarts the Print Spooler, so the Event Log and services checks
do not depend on the logs' history. It needs
an administrator and registers the event source VeyraCheck, so it is for throwaway machines such as CI runners.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File integrations\windows\test\run.ps1 -Collector C:\otelcol\otelcol-contrib.exe
#>
param(
    [Parameter(Mandatory = $true)]
    [string] $Collector,

    [switch] $WithIis,

    [switch] $WriteEvent
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here "out"

if (Test-Path $out) {
    Remove-Item -Recurse -Force $out
}

New-Item -ItemType Directory -Path $out | Out-Null

$env:CHECK_OUT = $out
$env:VEYRA_OTLP_ENDPOINT = "http://127.0.0.1:1"
$env:VEYRA_INGESTION_KEY = "vyk_check"
$env:VEYRA_ENVIRONMENT = "production"

$configs = @(
    "--config", (Join-Path $here "..\collector.yaml"),
    "--config", (Join-Path $here "..\iis.yaml"),
    "--config", (Join-Path $here "..\services.yaml"),
    "--config", (Join-Path $here "to-file.yaml")
)

if (-not $WithIis) {
    # A day's log of two sites, as IIS writes them: headers, then one request per line, in UTC. The first site logs
    # the bytes sent and received too, as IIS on GitHub's Windows runners does; the second only the other fields.
    $now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss")
    $fields = "date time s-ip cs-method cs-uri-stem cs-uri-query s-port cs-username c-ip cs(User-Agent) " +
        "cs(Referer) sc-status sc-substatus sc-win32-status"
    $sites = @{
        "W3SVC1" = @(
            "#Fields: $fields sc-bytes cs-bytes time-taken",
            "$now 10.0.0.5 GET /orders - 443 - 10.0.0.9 Mozilla/5.0 - 200 0 0 951 169 42",
            "$now 10.0.0.5 GET /missing - 443 - 10.0.0.9 Mozilla/5.0 - 404 0 2 5044 181 3",
            "$now 10.0.0.5 POST /checkout id=7 443 - 10.0.0.9 Mozilla/5.0 - 500 0 0 1208 412 1290"
        )
        "W3SVC2" = @(
            "#Fields: $fields time-taken",
            "$now 10.0.0.6 GET /health - 80 - 10.0.0.9 curl/8.9.1 - 200 0 0 2"
        )
    }

    foreach ($name in $sites.Keys) {
        $site = Join-Path $out "iis\$name"
        New-Item -ItemType Directory -Path $site | Out-Null
        $lines = @(
            "#Software: Microsoft Internet Information Services 10.0",
            "#Version: 1.0",
            "#Date: $now"
        ) + $sites[$name]
        Set-Content -Path (Join-Path $site "u_ex.log") -Value $lines -Encoding ASCII
    }

    $env:IIS_LOG_DIR = Join-Path $out "iis"
    $configs += @("--config", (Join-Path $here "no-iis.yaml"))
}

# A site with years of daily logs, as IIS keeps them (VEY-142): the reader watches only the two newest files of each
# site. Each file carries its own #Date, as IIS writes it; files with the same first bytes would be taken for one.
$logDir = if ($env:IIS_LOG_DIR) { $env:IIS_LOG_DIR } else { "C:\inetpub\logs\LogFiles" }
$rollover = Join-Path $logDir "W3SVC90"
$today = (Get-Date).ToUniversalTime()

function Get-DayLog([int] $Days) {
    Join-Path $rollover ("u_ex" + $today.AddDays($Days).ToString("yyMMdd") + ".log")
}

function Get-Request([string] $Path) {
    $now = (Get-Date).ToUniversalTime().ToString("yyyy-MM-dd HH:mm:ss")
    "$now 10.0.0.7 GET $Path - 80 - 10.0.0.9 curl/8.9.1 - 200 0 0 1"
}

function Write-DayLog([int] $Days, [string] $Path) {
    $fields = "date time s-ip cs-method cs-uri-stem cs-uri-query s-port cs-username c-ip cs(User-Agent) " +
        "cs(Referer) sc-status sc-substatus sc-win32-status time-taken"
    $lines = @(
        "#Software: Microsoft Internet Information Services 10.0",
        "#Version: 1.0",
        ("#Date: " + $today.AddDays($Days).ToString("yyyy-MM-dd") + " 00:00:00"),
        "#Fields: $fields",
        (Get-Request $Path)
    )
    Set-Content -Path (Get-DayLog $Days) -Value $lines -Encoding ASCII
}

if (Test-Path $rollover) {
    Remove-Item -Recurse -Force $rollover
}

New-Item -ItemType Directory -Path $rollover | Out-Null
Write-DayLog -9 "/rollover/old"
Write-DayLog -1 "/rollover/yesterday"
Write-DayLog 0 "/rollover/today"

$wroteEvent = $false
$restartedService = $false

if ($WriteEvent) {
    & eventcreate /T ERROR /ID 900 /L APPLICATION /SO VeyraCheck /D "Veyra's Windows check wrote this error." | Out-Null
    $wroteEvent = $LASTEXITCODE -eq 0

    # A stop and a start of a service, as event 7036 tells them: Spooler is on every Windows image.
    try {
        Restart-Service -Name Spooler -Force
        $restartedService = $true
    }
    catch {
        Write-Host "Could not restart the Print Spooler: $_"
        $restartedService = $false
    }
}

$log = Join-Path $out "collector.log"
$process = Start-Process -FilePath $Collector -ArgumentList $configs -PassThru -NoNewWindow `
    -RedirectStandardError $log

if ($WithIis) {
    Start-Sleep -Seconds 5

    foreach ($path in @("/", "/missing-page")) {
        try {
            Invoke-WebRequest -Uri "http://localhost$path" -UseBasicParsing | Out-Null
        }
        catch {
            # A 404 is what the second request is for.
        }
    }

    # IIS buffers its log for up to a minute; this writes it now.
    & netsh http flush logbuffer | Out-Null
}

# Midnight while the Collector runs: a line for a file older than the two newest is never read, the new day's file is,
# and so is a line IIS writes into the day before after the new day's file exists, from its buffer. The reader looks
# every 2 seconds, so each step waits longer than that.
Start-Sleep -Seconds 6
Add-Content -Path (Get-DayLog -9) -Value (Get-Request "/rollover/old-late") -Encoding ASCII
Write-DayLog 1 "/rollover/tomorrow"
Start-Sleep -Seconds 6
Add-Content -Path (Get-DayLog 0) -Value (Get-Request "/rollover/today-late") -Encoding ASCII

Write-Host "Collecting for 45 seconds..."
Start-Sleep -Seconds 45
if ($process.HasExited) {
    Write-Host "The Collector stopped by itself:"
    Get-Content $log -Tail 20 | ForEach-Object { Write-Host $_ }
    exit 1
}

Stop-Process -Id $process.Id -Force
Start-Sleep -Seconds 1

if ($WithIis) {
    # Beside the real sites, the test site is this check's own.
    Remove-Item -Recurse -Force $rollover
}

# One path the ordering regex does not match makes the reader find no file at all; the Collector only warns.
$unmatched = Select-String -Path $log -Pattern "does not match regex" -SimpleMatch

if ($unmatched) {
    Write-Host "A log file's path did not match the ordering regex, so no IIS log was read:"
    $unmatched | Select-Object -First 5 | ForEach-Object { Write-Host $_.Line }
    exit 1
}

# An event from a provider whose message files are gone, such as an uninstalled driver, arrives without its rendered
# message, and the receiver says so as an error. Real machines have them; they are not the configuration's fault.
$errors = Select-String -Path $log -Pattern '"level":"error"|\terror\t' -SimpleMatch:$false |
    Where-Object { $_.Line -notmatch 'failed to open the metadata for the' }

if ($errors) {
    Write-Host "The Collector logged errors:"
    $errors | Select-Object -First 20 | ForEach-Object { Write-Host $_.Line }

    # The Collector names the file a line came from but not the line, so the site's logs are shown too, with the
    # characters a parser trips over made visible.
    $iisLogs = if ($env:IIS_LOG_DIR) { $env:IIS_LOG_DIR } else { "C:\inetpub\logs\LogFiles" }
    Get-ChildItem -Path $iisLogs -Filter *.log -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        Write-Host "$($_.FullName):"
        # Opened as IIS shares it, still writing, and decoded without dropping a byte order mark.
        $stream = [System.IO.File]::Open($_.FullName, "Open", "Read", "ReadWrite")
        $reader = New-Object System.IO.StreamReader($stream, (New-Object System.Text.UTF8Encoding $false), $false)
        $text = $reader.ReadToEnd()
        $stream.Dispose()
        $text -split "`n" | Select-Object -First 20 | ForEach-Object {
            Write-Host ("  " + ($_ -replace "`r", "<CR>" -replace "`t", "<TAB>" -replace [char]0xFEFF, "<BOM>"))
        }
    }

    exit 1
}

$arguments = @((Join-Path $here "check.mjs"), (Join-Path $out "telemetry.jsonl"))

if ($WithIis) {
    $arguments += "--iis"
}

if ($wroteEvent) {
    $arguments += "--own-event"
}

if ($restartedService) {
    $arguments += "--restarted-spooler"
}

& node @arguments
exit $LASTEXITCODE
