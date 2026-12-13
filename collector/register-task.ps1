# メタグモのコメント収集を、毎晩 Kira の PC で回すタスクとして登録する（Windows のタスクスケジューラ）。
# 使い方（PowerShell 5.1）:  powershell -ExecutionPolicy Bypass -File D:\dev\repos\metagmo\collector\register-task.ps1
# 外すとき:                  Unregister-ScheduledTask -TaskName metagmo-comment-collector -Confirm:$false
# パスはすべて絶対パスで渡す（タスクスケジューラは作業フォルダを当てにできない）。

param(
    [string]$CollectorDir = "D:\dev\repos\metagmo\collector",
    [string]$At = "03:23",
    [string]$TaskName = "metagmo-comment-collector"
)

$node = (Get-Command node -ErrorAction Stop).Source
# 入口は nightly.mjs: 前の日に Claude が分けた票を本番へ入れ（publish.mjs）、続けて集める（collect.mjs）。2026-12-13
$script = Join-Path $CollectorDir "src\nightly.mjs"
$wrangler = Join-Path (Split-Path $CollectorDir -Parent) "node_modules\wrangler"
if (-not (Test-Path $wrangler)) { throw "wrangler が無い。先に $(Split-Path $CollectorDir -Parent) で npm ci を流す（本番へ入れるのに使う）" }
if (-not (Test-Path $script)) { throw "見つからない: $script（main へ統合してから登録する）" }
if (-not (Test-Path (Join-Path $CollectorDir "node_modules\playwright-core"))) {
    throw "playwright-core が無い。先に $CollectorDir で npm ci を流す"
}

$action = New-ScheduledTaskAction -Execute $node -Argument ('"' + $script + '"') -WorkingDirectory $CollectorDir
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "メタグモ: 前の日に分けた本家の感想の票を本番へ入れ、配信サイトのコメントを読んで手元に貯める（collector/README.md）" -Force | Out-Null
Write-Output "登録した: $TaskName（毎日 $At、$node $script）"
