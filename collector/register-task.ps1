# メタグモのコメント収集を、毎日 Kira の PC で回すタスクとして登録する（Windows のタスクスケジューラ）。
# 使い方（PowerShell 5.1）:  powershell -ExecutionPolicy Bypass -File D:\dev\repos\metagmo\collector\register-task.ps1
# 外すとき:                  Unregister-ScheduledTask -TaskName metagmo-comment-collector -Confirm:$false
#                            Unregister-ScheduledTask -TaskName metagmo-comment-publish -Confirm:$false
# パスはすべて絶対パスで渡す（タスクスケジューラは作業フォルダを当てにできない）。
# 登録するタスクは 2 つ（D-034・2026-12-16）:
#   metagmo-comment-collector  夜 03:23  nightly.mjs            分けてある票を本番へ入れ、本番の話を集める
#   metagmo-comment-publish    朝 07:30  nightly.mjs --publish-only  朝 06:30 に Claude が分けた票を本番へ入れる

param(
    [string]$CollectorDir = "D:\dev\repos\metagmo\collector",
    [string]$At = "03:23",
    [string]$MorningAt = "07:30",
    [string]$TaskName = "metagmo-comment-collector",
    [string]$MorningTaskName = "metagmo-comment-publish"
)

$node = (Get-Command node -ErrorAction Stop).Source
$script = Join-Path $CollectorDir "src\nightly.mjs"
$wrangler = Join-Path (Split-Path $CollectorDir -Parent) "node_modules\wrangler"
if (-not (Test-Path $wrangler)) { throw "wrangler が無い。先に $(Split-Path $CollectorDir -Parent) で npm ci を流す（本番へ入れるのに使う）" }
if (-not (Test-Path $script)) { throw "見つからない: $script（main へ統合してから登録する）" }
if (-not (Test-Path (Join-Path $CollectorDir "node_modules\playwright-core"))) {
    throw "playwright-core が無い。先に $CollectorDir で npm ci を流す"
}

$night = New-ScheduledTaskAction -Execute $node -Argument ('"' + $script + '"') -WorkingDirectory $CollectorDir
$nightSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $night -Trigger (New-ScheduledTaskTrigger -Daily -At $At) -Settings $nightSettings -Description "メタグモ: 分けてある本家の感想の票を本番へ入れ、本番の話のコメントを読んで手元に貯める（collector/README.md）" -Force | Out-Null
Write-Output "登録した: $TaskName（毎日 $At、$node $script）"

$morning = New-ScheduledTaskAction -Execute $node -Argument ('"' + $script + '" --publish-only') -WorkingDirectory $CollectorDir
$morningSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $MorningTaskName -Action $morning -Trigger (New-ScheduledTaskTrigger -Daily -At $MorningAt) -Settings $morningSettings -Description "メタグモ: 朝に分けた本家の感想の票を本番へ入れる（collector/README.md・D-034）" -Force | Out-Null
Write-Output "登録した: $MorningTaskName（毎日 $MorningAt、$node $script --publish-only）"
