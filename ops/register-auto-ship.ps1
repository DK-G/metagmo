# メタグモの夜の列の枝を、条件を満たせば本番まで出すタスクを登録する（Windows のタスクスケジューラ。ops/auto-ship.mjs）。
# 使い方（PowerShell 5.1）:  powershell -ExecutionPolicy Bypass -File D:\dev\repos\metagmo\ops\register-auto-ship.ps1
# 外すとき:                  Unregister-ScheduledTask -TaskName metagmo-auto-ship -Confirm:$false
# 02:30 にしたのは、夜の列（20:00）の後で、03:23 の収集（同じ canonical clone を使う）より前に終わらせるため。

param(
    [string]$RepoDir = "D:\dev\repos\metagmo",
    [string]$At = "02:30",
    [string]$TaskName = "metagmo-auto-ship"
)

$node = (Get-Command node -ErrorAction Stop).Source
$script = Join-Path $RepoDir "ops\auto-ship.mjs"
if (-not (Test-Path $script)) { throw "見つからない: $script（main へ統合してから登録する）" }

$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $script + '"') -WorkingDirectory $RepoDir
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 45) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "メタグモ: 夜の列の枝を、検証が全部通れば main へ統合・push・deploy する（ops/auto-ship.mjs。AGENTS.md の例外 2026-12-13）" -Force | Out-Null
Write-Output "登録した: $TaskName（毎日 $At、$node $script）"
