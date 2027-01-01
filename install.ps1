# Installs or updates Vibe on Windows 10 or later, then opens it. macOS and Linux use install.sh.
#
#   irm https://raw.githubusercontent.com/noahruiz416/vibe-sf-apartment-finder-app/main/install.ps1 | iex
#
# Everything goes in the .vibe-apartments folder of your user, including a private copy of Node.js.
# It needs no administrator. An update replaces app\ and never touches data\. If your data is inside app\, it is copied.
# For tests: VIBE_ARCHIVE is another address for the code, and VIBE_NO_START=1 does not start Vibe.

function Install-Vibe {
  $ErrorActionPreference = 'Stop'
  $archive = if ($env:VIBE_ARCHIVE) { $env:VIBE_ARCHIVE } else { 'https://github.com/noahruiz416/vibe-sf-apartment-finder-app/archive/refs/heads/main.tar.gz' }
  $nodeSite = 'https://nodejs.org/dist/latest-v24.x'
  $root = Join-Path $env:USERPROFILE '.vibe-apartments'
  $app = Join-Path $root 'app'
  $new = Join-Path $root 'app.new'
  $old = Join-Path $root 'app.old'
  $nodeDir = Join-Path $root 'node'
  $node = Join-Path $nodeDir 'node.exe'
  $bin = Join-Path $root 'bin'
  $log = Join-Path $root 'install.log'
  # The tools that come with Windows. Git and others add their own tar, which reads C: as a computer name.
  $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'

  function Get-File($url, $file) {
    & $curl -fsSL --retry 3 -o $file $url
    if ($LASTEXITCODE) { throw "Vibe was not installed: could not download $url. Check your internet connection and run the command again." }
  }
  function Expand-File($file, $folder) {
    New-Item -ItemType Directory -Force $folder | Out-Null
    & $tar -xf $file -C $folder --strip-components 1
    if ($LASTEXITCODE) { throw "Vibe was not installed: could not unpack $file." }
  }
  function Remove-Folder($folder) { if (Test-Path $folder) { Remove-Item -Recurse -Force $folder } }

  foreach ($tool in $curl, $tar) { if (-not (Test-Path $tool)) { throw 'Vibe needs Windows 10 version 1803 or later.' } }
  New-Item -ItemType Directory -Force $root | Out-Null
  $temp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
  New-Item -ItemType Directory $temp | Out-Null
  $oldPath = $env:Path
  try {
    # Node.js
    $version = if (Test-Path $node) { & $node --version } else { '' }
    if ($version -notlike 'v24.*') {
      Write-Host "`nDownloading Node.js, which runs Vibe..."
      $chip = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
      $sums = Join-Path $temp 'sums'
      Get-File "$nodeSite/SHASUMS256.txt" $sums
      $line = Get-Content $sums | Where-Object { $_ -match "  node-v[0-9.]+-win-$chip\.zip$" } | Select-Object -First 1
      if (-not $line) { throw "Vibe was not installed: Node.js has no download for win-$chip." }
      $sum, $name = $line -split '\s+'
      $zip = Join-Path $temp $name
      Get-File "$nodeSite/$name" $zip
      if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $sum) { throw 'Vibe was not installed: the Node.js download is damaged. Run the command again.' }
      Remove-Folder $nodeDir
      Expand-File $zip $nodeDir
    }

    # Vibe
    Write-Host "`nDownloading Vibe..."
    $package = Join-Path $temp 'vibe.tar.gz'
    Get-File $archive $package
    Remove-Folder $new
    # An earlier update that stopped between the two moves below
    if (-not (Test-Path $app) -and (Test-Path $old)) { Move-Item $old $app }
    Expand-File $package $new
    if (Test-Path "$app\.env") { Copy-Item "$app\.env" "$new\.env" }
    elseif (-not (Test-Path "$app\data")) { [IO.File]::WriteAllText("$new\.env", "VIBE_DATA_DIR=~/.vibe-apartments/data`n") }
    Write-Host "`nSetting up Vibe. This can take a few minutes..."
    $env:Path = "$nodeDir;$env:Path"
    # cmd writes the log, because Windows PowerShell treats warnings from other programs as errors.
    & $env:ComSpec /d /c "cd /d `"$new`" && (npm.cmd ci --no-audit --no-fund && npm.cmd run build) > `"$log`" 2>&1"
    if ($LASTEXITCODE) {
      Get-Content $log -Tail 20 | Write-Host
      throw "Vibe was not installed: the setup stopped. The full log is in $log"
    }
    # Keep the old version until the new one is ready.
    if (Test-Path "$app\build\main.js") {
      & $node "$app\build\main.js" stop
      if ($LASTEXITCODE) { throw 'Vibe was not updated: stop Vibe and run the command again.' }
    }
    if (Test-Path $app) {
      & $node "$new\build\main.js" keep-data $app
      if ($LASTEXITCODE) { throw 'Vibe was not updated: your data could not be copied to the new version. Nothing has changed.' }
    }
    Remove-Folder $old
    if (Test-Path $app) { Move-Item $app $old }
    Move-Item $new $app
    Remove-Folder $old
  } finally {
    $env:Path = $oldPath
    Remove-Folder $temp
  }

  # The vibe command
  $other = Get-Command vibe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($other -and $other.Source -ne "$bin\vibe.cmd") {
    Write-Host "`nNote: another program is named vibe ($($other.Source)). In new terminal windows, vibe opens this app instead."
  }
  New-Item -ItemType Directory -Force $bin | Out-Null
  $command = @(
    '@echo off'
    'rem Opens Vibe. Other commands: vibe stop, vibe refresh'
    'setlocal'
    'set "args=%*"'
    'if not defined args set "args=open"'
    '"%USERPROFILE%\.vibe-apartments\node\node.exe" "%USERPROFILE%\.vibe-apartments\app\build\main.js" %args%'
  ) -join "`r`n"
  [IO.File]::WriteAllText("$bin\vibe.cmd", "$command`r`n")
  # Edit the saved Path directly, because [Environment] would replace the variables inside it with their values.
  $key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
  $path = [string]$key.GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  if (($path -split ';') -notcontains $bin) {
    $key.SetValue('Path', "$bin;$path", 'ExpandString')
    [Environment]::SetEnvironmentVariable('VIBE_INSTALL', $null, 'User') # tells Windows that the variables changed
  }
  $key.Close()
  if (($env:Path -split ';') -notcontains $bin) { $env:Path = "$bin;$env:Path" }

  Write-Host "`nVibe is installed. To open it later, open a new terminal window and type: vibe`nTo get the newest version, type: vibe update"
  if (-not $env:VIBE_NO_START) { & "$bin\vibe.cmd" }
}

Install-Vibe
