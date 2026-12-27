param(
    [Parameter(Mandatory)][string]$Tag,
    [Parameter(Mandatory)][string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$manifest = Get-Content -LiteralPath "$root/manifest.json" -Raw | ConvertFrom-Json
if ($Tag -cnotmatch '^v[0-9]+(\.[0-9]+){2,3}$' -or $Tag -cne "v$($manifest.version)") {
    throw 'Release tag does not match manifest.json'
}
if ($manifest.manifest_version -ne 3) { throw 'Expected Manifest V3' }
$files = @('manifest.json','newtab.html','newtab/welcome.html','personalization/analysis.html','settings.html','LICENSE','LICENSE.NoClaude')
foreach ($folder in 'assets','background','bookmarks','developer','history','icons','newtab','personalization','quotes','settings','shared','vendor','_locales') {
    $files += Get-ChildItem -LiteralPath "$root/$folder" -File -Recurse | Where-Object {
        $_.Extension -in '.js','.css','.json','.png','.svg','.mjs' -or $_.Name -in 'lbpcascade_animeface.xml','facefinder.bin','u2netp.onnx','ort-wasm-simd-threaded.wasm'
    } | ForEach-Object { [IO.Path]::GetRelativePath($root, $_.FullName).Replace('\','/') }
}
foreach ($file in $manifest.chrome_url_overrides.newtab,$manifest.options_ui.page,$manifest.background.service_worker,$manifest.icons.'128',"_locales/$($manifest.default_locale)/messages.json",'personalization/models/facefinder.bin','personalization/models/lbpcascade_animeface.xml','personalization/models/u2netp.onnx','vendor/ort.wasm.min.mjs','vendor/ort-wasm-simd-threaded.mjs','vendor/ort-wasm-simd-threaded.wasm') {
    if ($file -cnotin $files) { throw "Missing runtime file $file" }
}
$directory = [IO.Directory]::CreateDirectory($OutputDirectory).FullName
$path = Join-Path $directory "FavoriteTab_$($manifest.version).zip"
$zip = [IO.Compression.ZipFile]::Open($path, 'Create')
try {
    foreach ($file in ($files | Sort-Object -CaseSensitive)) {
        $entry = $zip.CreateEntry($file)
        $entry.LastWriteTime = [DateTimeOffset]'2000-01-01T00:00:00Z'
        $stream = $entry.Open()
        try { $stream.Write([IO.File]::ReadAllBytes("$root/$file")) } finally { $stream.Dispose() }
    }
} finally { $zip.Dispose() }
$zip = [IO.Compression.ZipFile]::OpenRead($path)
try {
    if ($zip.Entries.Count -ne $files.Count) { throw 'Unexpected package contents' }
    foreach ($file in $files) {
        $entry = $zip.GetEntry($file)
        if (!$entry -or !$entry.Length) { throw "Empty or missing file $file" }
        $stream = $entry.Open()
        try {
            if ((Get-FileHash -InputStream $stream).Hash -ne (Get-FileHash -LiteralPath "$root/$file").Hash) { throw "Corrupt entry $file" }
        } finally { $stream.Dispose() }
    }
} finally { $zip.Dispose() }
Write-Output $path
