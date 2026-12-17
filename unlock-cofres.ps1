param(
  [ValidateSet('unlock', 'lock', 'status')]
  [string]$Action = 'unlock'
)

$ErrorActionPreference = 'Stop'

$safeUser = ($env:USERNAME -replace '[^a-zA-Z0-9_-]', '_')
$targets = @(
  @{ Label = 'ssh-vault';   Pipe = "antigravity-ssh-vault-$safeUser" },
  @{ Label = 'winrm-vault'; Pipe = "antigravity-winrm-vault-$safeUser" }
)

function Send-PipeRequest {
  param(
    [string]$PipeName,
    [hashtable]$Payload
  )
  $pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $PipeName, [System.IO.Pipes.PipeDirection]::InOut)
  try {
    $pipe.Connect(2000)
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    $writer = New-Object System.IO.StreamWriter($pipe, $utf8NoBom)
    $writer.AutoFlush = $true
    $reader = New-Object System.IO.StreamReader($pipe, $utf8NoBom)

    $json = ($Payload | ConvertTo-Json -Compress)
    $writer.WriteLine($json)
    $respLine = $reader.ReadLine()
    if (-not $respLine) { throw "Sem resposta do pipe." }
    return ($respLine | ConvertFrom-Json)
  } finally {
    $pipe.Dispose()
  }
}

$plain = $null
try {
  if ($Action -eq 'unlock') {
    Write-Host "=== Desbloqueio Externo dos Cofres Antigravity ===" -ForegroundColor Cyan
    $sec = Read-Host "Digite a senha mestra dos cofres" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
      [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    if ([string]::IsNullOrEmpty($plain)) {
      Write-Host "Senha vazia. Operacao cancelada." -ForegroundColor Yellow
      exit 1
    }
  }

  foreach ($t in $targets) {
    $payload = @{ action = $Action }
    if ($Action -eq 'unlock') { $payload.masterPassword = $plain }

    try {
      $res = Send-PipeRequest -PipeName $t.Pipe -Payload $payload
      if ($res.success) {
        if ($Action -eq 'unlock') {
          Write-Host ("[OK] {0}: destrancado ({1} servidores carregados em RAM)" -f $t.Label, $res.serverCount) -ForegroundColor Green
        } elseif ($Action -eq 'status') {
          Write-Host ("[STATUS] {0}: initialized={1} unlocked={2} servers={3}" -f $t.Label, $res.isInitialized, $res.isUnlocked, $res.serverCount) -ForegroundColor Cyan
        } else {
          Write-Host ("[OK] {0}: trancado" -f $t.Label) -ForegroundColor Green
        }
      } else {
        Write-Host ("[ERRO] {0}: {1}" -f $t.Label, $res.error) -ForegroundColor Red
      }
    } catch {
      Write-Host ("[AVISO] {0}: nao encontrado (abra/reinicie o Antigravity para ativar o pipe)" -f $t.Label) -ForegroundColor Yellow
    }
  }
} finally {
  $plain = $null
}
