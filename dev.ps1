#Requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('Setup', 'CheckEnv', 'Decrypt', 'Encrypt', 'Local', 'Hosted', 'PgAdmin')]
    [string]$Action,

    # Public recipient for the existing HyGrow age backups.
    [string]$Recipient = 'age19ml0m6z9prakmc2jfhtpu4d8gn8kyn7t3g2td79gl30l7cs97qsqspu45g',
    [string]$IdentityFile,
    [switch]$Force,

    [switch]$Native,
    [switch]$Tunnel,
    [string]$LanAddress = 'localhost',
    [ValidateRange(1, 65535)]
    [int]$ApiPort = 3000,
    [ValidateRange(1, 65535)]
    [int]$ExpoPort = 8081,
    [string]$BackendUrl = 'https://hygrow-india.duckdns.org'
)

$ErrorActionPreference = 'Stop'
$frontend = Join-Path $PSScriptRoot 'Frontend'
$backend = Join-Path $PSScriptRoot 'Backend'
$packages = @($frontend, $backend)

function Select-DevAction {
    $options = [ordered]@{
        '1' = @('Setup', 'Set up the project')
        '2' = @('Decrypt', 'Decrypt environment backups')
        '3' = @('Encrypt', 'Encrypt environment backups')
        '4' = @('CheckEnv', 'Check environment files against templates')
        '5' = @('Local', 'Run the frontend and backend locally')
        '6' = @('Hosted', 'Run the frontend with the hosted backend')
        '7' = @('PgAdmin', 'Open HyGrow pgAdmin')
    }

    Write-Host ''
    Write-Host 'HyGrow developer tools' -ForegroundColor Cyan
    foreach ($number in $options.Keys) {
        Write-Host "  $number. " -ForegroundColor Green -NoNewline
        Write-Host $options[$number][1]
    }
    Write-Host '  0. Exit' -ForegroundColor DarkGray
    Write-Host ''

    while ($true) {
        $choice = Read-Host 'Enter a number'
        if ($null -eq $choice -or $choice.Trim() -eq '0') { return }
        $choice = $choice.Trim()
        if ($options.Contains($choice)) { return $options[$choice][0] }
        Write-Host "Choose a number from 0 to $($options.Count)." -ForegroundColor Yellow
    }
}

function Invoke-PackageNpm([string]$Directory, [string[]]$Arguments) {
    Push-Location -LiteralPath $Directory
    try {
        $node = Get-Command node -CommandType Application | Select-Object -First 1
        $bundledNpm = Join-Path (Split-Path $node.Source) 'node_modules/npm/bin/npm-cli.js'
        if (Test-Path -LiteralPath $bundledNpm -PathType Leaf) {
            & $node.Source $bundledNpm @Arguments
        } else {
            & npm @Arguments
        }
        if ($LASTEXITCODE -ne 0) {
            throw "$(Split-Path $Directory -Leaf): npm exited with code $LASTEXITCODE."
        }
    } finally {
        Pop-Location
    }
}

function Read-DotEnv([string]$Path, [string]$Key) {
    if (!(Test-Path -LiteralPath $Path -PathType Leaf)) { throw "Missing $Path." }
    # Pass JavaScript over stdin so Windows PowerShell preserves its quotes.
    $parser = @'
const fs = require('node:fs');
const { parseEnv } = require('node:util');
const [, , path, key] = process.argv;
const values = parseEnv(fs.readFileSync(path, 'utf8'));
console.log(key ? values[key] || '' : Object.keys(values).join('\n'));
'@
    $result = $parser | & node - $Path $Key
    if ($LASTEXITCODE -ne 0) { throw "Could not read environment settings from $Path." }
    return $result | Where-Object { $_ }
}

function Assert-EnvKeys([string]$Directory, [string]$Path) {
    $expected = @(Read-DotEnv (Join-Path $Directory '.env.example'))
    $actual = @(Read-DotEnv $Path)
    # Old encrypted backups predate the settings needed by a local Postgres backend.
    $localPostgresKeys = if ($Directory -eq $backend) { @('DATABASE_URL', 'REDIS_URL', 'HYGROW_DEVICE_TOKEN_KEY') } else { @() }
    $missing = @($expected | Where-Object { $_ -cnotin $actual -and $_ -cnotin $localPostgresKeys })
    $extra = @($actual | Where-Object { $_ -cnotin $expected })
    if ($missing.Count -or $extra.Count) {
        $difference = @()
        if ($missing.Count) { $difference += "missing $($missing -join ', ')" }
        if ($extra.Count) { $difference += "extra $($extra -join ', ')" }
        throw "$(Split-Path $Directory -Leaf)/.env differs from .env.example ($($difference -join '; '))."
    }
}

function Invoke-EnvironmentBackup([bool]$Decrypting) {
    $age = (Get-Command age -CommandType Application | Select-Object -First 1).Source
    $staged = @()
    $secureIdentity = $null
    $identity = $null
    try {
        if ($Decrypting) {
            if ($IdentityFile) {
                $identityPath = (Resolve-Path -LiteralPath $IdentityFile).Path
            } else {
                $secureIdentity = Read-Host 'Paste the private age key (AGE-SECRET-KEY-1...)' -AsSecureString
                $identity = [System.Net.NetworkCredential]::new('', $secureIdentity).Password.Trim()
                if ($identity -cnotmatch '^AGE-SECRET-KEY-1[0-9A-Z]+$') {
                    throw 'Paste the single AGE-SECRET-KEY-1 line from your age identity.'
                }
                $identityPath = '-'
            }
        } elseif ($Recipient -cnotmatch '^age1[0-9a-z]+$') {
            throw 'Supply a public age recipient beginning with age1.'
        }

        foreach ($directory in $packages) {
            $plain = Join-Path $directory '.env'
            $encrypted = Join-Path $directory '.env.age'
            $temp = Join-Path $directory ".env.$([Guid]::NewGuid().ToString('N')).tmp"
            $target = $encrypted
            if ($Decrypting) { $target = $plain }
            $staged += @{ Temp = $temp; Target = $target; Directory = $directory }
            if ($Decrypting) {
                if (!(Test-Path -LiteralPath $encrypted -PathType Leaf)) { throw "Missing $encrypted." }
                if ($identityPath -eq '-') {
                    # Send the identity over stdin, without temporary key files or command arguments.
                    $identity | & $age -d -i - -o $temp $encrypted
                } else {
                    & $age -d -i $identityPath -o $temp $encrypted
                }
                if ($LASTEXITCODE -ne 0) { throw "Could not decrypt $encrypted." }
                Assert-EnvKeys $directory $temp
                if ((Test-Path -LiteralPath $plain) -and !$Force) {
                    if ((Get-FileHash -LiteralPath $plain).Hash -ne (Get-FileHash -LiteralPath $temp).Hash) {
                        throw "$plain already contains different values. Keep a local copy or use -Force to replace it."
                    }
                }
            } else {
                Assert-EnvKeys $directory $plain
                & $age -r $Recipient -o $temp $plain
                if ($LASTEXITCODE -ne 0) { throw "Could not encrypt $plain." }
            }
        }

        # Publish only after both files have been validated and processed.
        foreach ($item in $staged) {
            if ($Decrypting -and !$Force -and (Test-Path -LiteralPath $item.Target)) { continue }
            Move-Item -LiteralPath $item.Temp -Destination $item.Target -Force
        }
        if ($Decrypting) { Write-Host 'Restored both local .env files.' -ForegroundColor Green }
        else { Write-Host 'Updated both encrypted .env.age backups.' -ForegroundColor Green }
    } finally {
        $identity = $null
        if ($secureIdentity) { $secureIdentity.Dispose() }
        foreach ($item in $staged) {
            if (Test-Path -LiteralPath $item.Temp) { Remove-Item -LiteralPath $item.Temp -Force }
        }
    }
}

function Start-LocalBackend {
    $node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
    $start = [System.Diagnostics.ProcessStartInfo]::new($node)
    $start.WorkingDirectory = $backend
    $start.UseShellExecute = $false
    $start.Arguments = 'server.js'
    $start.EnvironmentVariables['PORT'] = [string]$ApiPort
    $start.EnvironmentVariables['HYGROW_DATA_BACKEND'] = 'postgres'

    # Keep configured origins and allow the exact addresses used by this Expo session.
    $allowed = $env:ALLOWED_ORIGINS
    $backendEnv = Join-Path $backend '.env'
    if (!$allowed -and (Test-Path -LiteralPath $backendEnv)) {
        $allowed = Read-DotEnv $backendEnv 'ALLOWED_ORIGINS'
    }
    $localOrigins = @("http://localhost:${ExpoPort}", "http://127.0.0.1:${ExpoPort}", "http://${LanAddress}:${ExpoPort}")
    $start.EnvironmentVariables['ALLOWED_ORIGINS'] = (($localOrigins + @($allowed -split ',')) |
        Where-Object { $_ } | Select-Object -Unique) -join ','
    return [System.Diagnostics.Process]::Start($start)
}

function Test-LocalApiListener {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $connection = $client.ConnectAsync([System.Net.IPAddress]::Loopback, $ApiPort)
        return $connection.Wait(100) -and $client.Connected
    } catch [System.AggregateException] {
        return $false
    } finally {
        $client.Dispose()
    }
}

function Wait-LocalBackend([System.Diagnostics.Process]$Process) {
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        if ($Process.WaitForExit(100)) {
            throw "The local API exited on startup (code $($Process.ExitCode)). Check the error above or choose a different -ApiPort."
        }
        if ((Test-LocalApiListener) -and !$Process.HasExited) { return }
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "The local API did not open port $ApiPort within 10 seconds."
}

function Start-HyGrow([bool]$UseLocalApi) {
    $url = $BackendUrl
    if ($UseLocalApi -and $Native) {
        throw 'Use Hosted -Native with an HTTPS Coolify origin for account and device development.'
    }
    if ($UseLocalApi) {
        if ($LanAddress -notmatch '^[A-Za-z0-9][A-Za-z0-9.-]*$') {
            throw 'Provide the LAN host name or IPv4 address without a protocol or port.'
        }
        if ($Tunnel) { throw 'Use Hosted -Tunnel when working from another network.' }
        if (Test-LocalApiListener) { throw "Port $ApiPort is already in use. Choose a different -ApiPort." }
        $url = "http://127.0.0.1:${ApiPort}"
    } else {
        $hosted = $null
        if (![uri]::TryCreate($url, [UriKind]::Absolute, [ref]$hosted) -or
            $hosted.Scheme -ne 'https' -or !$hosted.Host -or $hosted.UserInfo) {
            throw 'Provide an HTTPS backend URL without embedded credentials.'
        }
        $url = $url.TrimEnd('/')
    }

    $api = $null
    $previousBackend = [Environment]::GetEnvironmentVariable('EXPO_PUBLIC_BACKEND_URL')
    $previousContact = [Environment]::GetEnvironmentVariable('EXPO_PUBLIC_CONTACT_BACKEND_URL')
    $previousMode = [Environment]::GetEnvironmentVariable('EXPO_PUBLIC_HYGROW_DATA_BACKEND')
    try {
        if ($UseLocalApi) {
            $api = Start-LocalBackend
            Wait-LocalBackend $api
        }
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_BACKEND_URL', $url)
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_CONTACT_BACKEND_URL', $url)
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_HYGROW_DATA_BACKEND', 'postgres')
        Write-Host "Expo will use the API at $url" -ForegroundColor Cyan
        $expo = @('start', '--', '--port', [string]$ExpoPort)
        if ($Native) { $expo += '--dev-client' } else { $expo += '--web' }
        if ($Tunnel) { $expo += '--tunnel' }
        Invoke-PackageNpm $frontend $expo
    } finally {
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_BACKEND_URL', $previousBackend)
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_CONTACT_BACKEND_URL', $previousContact)
        [Environment]::SetEnvironmentVariable('EXPO_PUBLIC_HYGROW_DATA_BACKEND', $previousMode)
        if ($api) {
            try {
                if (!$api.HasExited) { $api.Kill() }
            } finally {
                $api.Dispose()
            }
        }
    }
}

$selectedAction = $Action
if (!$selectedAction) { $selectedAction = Select-DevAction }
if (!$selectedAction) { return }

switch ($selectedAction) {
    'Setup' {
        Write-Host 'Installing the frontend and backend dependencies.' -ForegroundColor Cyan
        foreach ($directory in $packages) { Invoke-PackageNpm $directory @('ci') }
        $autolinkingCache = Join-Path $frontend 'android/build/generated/autolinking/autolinking.json'
        if (Test-Path -LiteralPath $autolinkingCache -PathType Leaf) {
            Remove-Item -LiteralPath $autolinkingCache
        }
        if ($packages | Where-Object { !(Test-Path -LiteralPath (Join-Path $_ '.env')) }) {
            Write-Host 'Choose Decrypt to restore the backups, or copy and configure each .env.example.' -ForegroundColor Yellow
        }
        Write-Host 'Setup complete.' -ForegroundColor Green
    }
    'CheckEnv' {
        foreach ($directory in $packages) { Assert-EnvKeys $directory (Join-Path $directory '.env') }
        Write-Host 'Both .env files match their .env.example keys.' -ForegroundColor Green
    }
    'Decrypt' { Invoke-EnvironmentBackup $true }
    'Encrypt' { Invoke-EnvironmentBackup $false }
    'Local' { Start-HyGrow $true }
    'Hosted' { Start-HyGrow $false }
    'PgAdmin' {
        $pgAdminEnv = Join-Path $PSScriptRoot '.env'
        $pgAdminUrl = 'https://pgadmin.hygrow-india.duckdns.org/'
        if (Test-Path -LiteralPath $pgAdminEnv -PathType Leaf) {
            $configuredUrl = Read-DotEnv $pgAdminEnv 'HYGROW_PGADMIN_URL'
            if ($configuredUrl) { $pgAdminUrl = $configuredUrl }
        }
        $pgAdminUri = $null
        if (![uri]::TryCreate($pgAdminUrl, [UriKind]::Absolute, [ref]$pgAdminUri) -or
            $pgAdminUri.Scheme -ne 'https' -or !$pgAdminUri.Host -or
            $pgAdminUri.UserInfo -or $pgAdminUri.Query -or $pgAdminUri.Fragment) {
            throw 'Set HYGROW_PGADMIN_URL to an HTTPS address without login details.'
        }
        Start-Process -FilePath $pgAdminUri.AbsoluteUri
    }
}
