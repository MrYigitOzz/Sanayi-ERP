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

    $manifest = @(
        'Servis360 backup',
        "created_at=$stamp",
        "host=$env:COMPUTERNAME",
        'database=oto_servis'
    )
    Set-Content -LiteralPath (Join-Path $backupFolder 'MANIFEST.txt') -Value $manifest -Encoding utf8
    Get-ChildItem -LiteralPath $backupFolder -Recurse -File | Where-Object { $_.Name -ne 'SHA256SUMS' } |
        ForEach-Object { "$((Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLower())  $($_.FullName.Substring($backupFolder.Length + 1).Replace('\', '/'))" } |
        Set-Content -LiteralPath (Join-Path $backupFolder 'SHA256SUMS') -Encoding ascii

    $archive = Join-Path $backupRoot "servis360-$stamp.zip"
    Compress-Archive -LiteralPath (Get-ChildItem -LiteralPath $backupFolder | ForEach-Object FullName) -DestinationPath $archive
    "$((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLower())  $([System.IO.Path]::GetFileName($archive))" |
        Set-Content -LiteralPath "$archive.sha256" -Encoding ascii
    Remove-Item -LiteralPath $backupFolder -Recurse -Force
    Write-Output "Yedek oluşturuldu: $archive"
    Write-Output 'UYARI: Bu yerel yedek şifrelenmez ve sunucu dışına kopyalanmaz. Üretimde scripts/backup.sh kullanın.'
}
finally {
    Pop-Location
}
