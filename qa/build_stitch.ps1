param(
    [ValidateSet('web-mobile-staging', 'web-mobile', 'web-desktop')]
    [string[]]$Targets = @('web-mobile-staging', 'web-mobile', 'web-desktop'),
    [string]$CreatorPath = 'D:\CoCosEditors\Creator\3.8.8\CocosCreator.exe'
)
$ErrorActionPreference = 'Stop'
$taskProjectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if (-not (Test-Path -LiteralPath $CreatorPath)) { throw "Cocos Creator 3.8.8 was not found at $CreatorPath" }
$env:ELECTRON_RUN_AS_NODE = $null
foreach ($taskTarget in $Targets) {
    $taskConfig = Join-Path $taskProjectRoot "qa/buildConfig_$taskTarget.json"
    $taskLog = Join-Path $taskProjectRoot "temp/stitch-build-$taskTarget.log"
    $taskErr = Join-Path $taskProjectRoot "temp/stitch-build-$taskTarget.err.log"
    $taskCreatorProcess = Start-Process -WindowStyle Hidden -FilePath $CreatorPath -ArgumentList @(
        '--project', ('"' + $taskProjectRoot + '"'), '--build', ('"configPath=' + $taskConfig + '"')
    ) -PassThru -Wait -RedirectStandardOutput $taskLog -RedirectStandardError $taskErr
    $taskFinished = Select-String -LiteralPath $taskLog -Pattern 'build Task.*Finished in' -Quiet
    if ($taskCreatorProcess.ExitCode -notin @(0, 36) -or -not $taskFinished) {
        Get-Content -LiteralPath $taskLog -Encoding utf8 -Tail 30
        throw "$taskTarget build did not finish successfully. See $taskLog and $taskErr"
    }
    Write-Output "PASS $taskTarget (Creator exit $($taskCreatorProcess.ExitCode)); log: $taskLog"
}
