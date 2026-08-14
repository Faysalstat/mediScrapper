<#
.SYNOPSIS
  Registers (or removes) the two Windows Task Scheduler entries for the MedEx scraper's
  refresh tiers (FR5): a daily listing-discovery crawl and a daily rolling detail refresh.

.DESCRIPTION
  Both tasks are created with /IT (interactive-only) and no stored password, which is what
  makes Task Scheduler run them in the operator's own logged-on desktop session rather than
  a non-interactive Session 0. This is required, not optional: the CAPTCHA-handling design
  needs a visible browser window to solve a Cloudflare challenge in, and a non-interactive
  session has no desktop for that window to render to at all. The machine can stay logged
  in with the screen locked overnight; the interactive session persists through a lock.

  By default this script only PRINTS the schtasks commands it would run - registering a
  scheduled task changes system state, so it requires an explicit -Register switch.

.PARAMETER Register
  Actually create the scheduled tasks (schtasks /Create). Without this switch, the script
  only prints what it would do.

.PARAMETER Unregister
  Remove the two scheduled tasks if they exist.

.EXAMPLE
  .\register-tasks.ps1
  .\register-tasks.ps1 -Register
  .\register-tasks.ps1 -Unregister
#>
param(
    [switch]$Register,
    [switch]$Unregister
)

$ErrorActionPreference = 'Stop'

$ProjectRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$NodeExe = (Get-Command node).Source
$CliEntry = Join-Path $ProjectRoot 'dist\cli\index.js'
$RunAsUser = "$env:USERDOMAIN\$env:USERNAME"

$Tasks = @(
    [pscustomobject]@{
        Name = 'MedEx Daily Listing Crawl'
        Time = '02:00'
        Args = 'crawl listing --resume'
    },
    [pscustomobject]@{
        Name = 'MedEx Rolling Detail Refresh'
        Time = '03:00'
        Args = 'crawl detail --limit=1500 --resume'
    }
)

function Get-CreateCommand($task) {
    $tr = "`"$NodeExe`" `"$CliEntry`" $($task.Args)"
    return @(
        '/Create', '/F',
        '/SC', 'DAILY',
        '/TN', $task.Name,
        '/TR', $tr,
        '/ST', $task.Time,
        '/RL', 'LIMITED',
        '/IT',
        '/RU', $RunAsUser
    )
}

if (-not (Test-Path $CliEntry)) {
    Write-Warning "Compiled CLI not found at $CliEntry - run 'npm run build' first."
}

if ($Unregister) {
    foreach ($task in $Tasks) {
        Write-Host "Removing task: $($task.Name)"
        try {
            & schtasks /Delete /TN $task.Name /F | Out-Null
        } catch {
            Write-Warning "Could not remove '$($task.Name)': $_"
        }
    }
    return
}

foreach ($task in $Tasks) {
    $createArgs = Get-CreateCommand $task
    $quotedArgs = $createArgs | ForEach-Object { if ($_ -match '\s') { "`"$_`"" } else { $_ } }
    $printable = "schtasks " + ($quotedArgs -join ' ')

    if ($Register) {
        Write-Host "Registering task: $($task.Name)"
        & schtasks @createArgs
    } else {
        Write-Host "[dry run] Would run:"
        Write-Host "  $printable"
    }
}

if (-not $Register -and -not $Unregister) {
    Write-Host ""
    Write-Host "No changes made. Re-run with -Register to actually create these scheduled tasks."
}
