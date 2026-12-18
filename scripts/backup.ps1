param(
    [string]$Destination = (Join-Path $PSScriptRoot '..\backups')
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$backupRoot = [System.IO.Path]::GetFullPath($Destination)
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupFolder = Join-Path $backupRoot $stamp
New-Item -ItemType Directory -Force -Path $backupFolder | Out-Null

Push-Location $projectRoot
try {
    $containerPath = "/tmp/oto-servis-$stamp.dump"
    docker compose exec -T db pg_dump -U oto_servis -d oto_servis -Fc --file $containerPath
    if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL yedeği oluşturulamadı.' }
    docker compose cp "db:$containerPath" (Join-Path $backupFolder 'database.dump') | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Veritabanı dump dosyası kopyalanamadı.' }
    docker compose exec -T db rm -f $containerPath

    $documentsPath = Join-Path $projectRoot 'data\documents'
    $keysPath = Join-Path $projectRoot 'data\keys'
    if (Test-Path -LiteralPath $documentsPath) { Copy-Item -LiteralPath $documentsPath -Destination (Join-Path $backupFolder 'documents') -Recurse }
    if (Test-Path -LiteralPath $keysPath) { Copy-Item -LiteralPath $keysPath -Destination (Join-Path $backupFolder 'keys') -Recurse }
    Write-Output "Yedek oluşturuldu: $backupFolder"
}
finally {
    Pop-Location
}
