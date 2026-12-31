# このファイルはBOM付きUTF-8で保存する（BOMがないとPowerShell 5.1が誤読する）。
# 開発用コマンドの入口。環境変数はこのプロセス内だけで設定し、システム設定は変えない。
# 例: .\tool\dev.ps1 npm test
$env:PATH = "E:\tools\node-v24.24.0;$env:PATH"
$env:npm_config_cache = 'E:\tools\npm-cache'
# ユーザー名に日本語が含まれるため、作業用の置き場所は英数字だけのパスにする。
$env:TEMP = 'E:\tools\drivelogger-tmp'
$env:TMP = $env:TEMP
$env:EXPO_NO_TELEMETRY = '1'
$command = $args[0]
$rest = @($args | Select-Object -Skip 1)
& $command @rest
exit $LASTEXITCODE
