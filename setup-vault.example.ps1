$ErrorActionPreference = 'Stop'

Write-Host "=== Configuracao Segura do Cofre WinRM ===" -ForegroundColor Cyan

$secMaster = Read-Host "Digite a senha mestra para o cofre winrm-vault (min. 8 caracteres)" -AsSecureString
$bstrMaster = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secMaster)
$masterPlain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstrMaster)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrMaster)

$adUser = Read-Host "Usuario Windows (ex: DOMINIO\usuario ou Administrator)"
if ([string]::IsNullOrWhiteSpace($adUser)) { throw "Usuario Windows e obrigatorio." }

$secAdPass = Read-Host "Digite a senha de $adUser" -AsSecureString
$bstrAdPass = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secAdPass)
$adPassPlain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstrAdPass)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstrAdPass)

$env:WINRM_MASTER_PASS = $masterPlain
$env:WINRM_AD_USER = $adUser
$env:WINRM_AD_PASS = $adPassPlain

try {
  Push-Location $PSScriptRoot
  node .\setup-vault.mjs
} finally {
  Remove-Item Env:WINRM_MASTER_PASS -ErrorAction SilentlyContinue
  Remove-Item Env:WINRM_AD_USER -ErrorAction SilentlyContinue
  Remove-Item Env:WINRM_AD_PASS -ErrorAction SilentlyContinue
  Pop-Location
}
