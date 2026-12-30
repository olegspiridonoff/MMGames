$WorkerDir = "C:\workers"
$PythonwExe = (Get-Command pythonw.exe -ErrorAction SilentlyContinue).Source
if (-not $PythonwExe) {
    $PythonwExe = "$env:LOCALAPPDATA\Programs\Python\Python310\pythonw.exe"
}

$TaskName = "MMGames_GPU_Worker"

# Создаём обёртку .vbs, которая запускает pythonw.exe полностью скрыто с нужными переменными
$VbsPath = "$WorkerDir\start_hidden.vbs"
$VbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
Set Env = WshShell.Environment("Process")
Env("GPU_WORKER_TOKEN") = "my_super_secret_token_123"
Env("GPU_WORKER_PORT") = "8090"
WshShell.CurrentDirectory = "$WorkerDir"
WshShell.Run """$PythonwExe"" ""$WorkerDir\gpu_worker_agent.py""", 0, False
"@
Set-Content -Path $VbsPath -Value $VbsContent -Encoding ASCII

# Регистрируем задачу в Планировщике заданий при входе текущего пользователя
$Action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$VbsPath`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Days 0) `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null

# Сразу запускаем задачу для проверки
Start-ScheduledTask -TaskName $TaskName
Write-Host "Готово! Задача '$TaskName' создана и запущена в фоне. Логи: $WorkerDir\gpu_agent.log" -ForegroundColor Green
