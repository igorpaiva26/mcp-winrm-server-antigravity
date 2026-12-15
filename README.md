# MCP WinRM Server (`winrm-vault`)

Servidor MCP (Model Context Protocol) seguro para automação **Windows via PowerShell Remoting (WinRM)** com cofre criptografado em **AES-256-GCM** (PBKDF2 SHA-512), logs de auditoria diários e bloqueio de comandos destrutivos.

## Recursos

- **Cofre criptografado (`AES-256-GCM`):** credenciais armazenadas em `servers-config.enc.json` e carregadas apenas em memória após `winrm_vault_unlock`.
- **Execução remota PowerShell (`winrm_execute`):** usa `PSCredential` via variáveis de ambiente efêmeras e `-NonInteractive`.
- **Operações de arquivo (`winrm_read_file`, `winrm_write_file`, `winrm_list_dir`):** leitura, gravação UTF-8 e listagem de diretórios.
- **Trava anti-destrutiva (`assertSafeCommand`):** bloqueia no código comandos como `Remove-Item`, `del`, `rmdir`, `Format-Volume`, `Clear-Disk`, `Restart-Computer`, `Stop-Computer`, `reg delete`, `sc delete`, `DROP`/`TRUNCATE`/`DELETE FROM`, etc.
- **Auditoria JSONL:** registra todas as chamadas em `logs/audit-YYYY-MM-DD.jsonl` sanitizando senhas e conteúdos sensíveis.

## Instalação

```bash
npm install
```

Registre no `mcp_config.json` do seu cliente MCP:

```json
{
  "mcpServers": {
    "winrm-vault": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": [
        "C:\\caminho\\para\\mcp-winrm-server-antigravity\\src\\index.js"
      ]
    }
  }
}
```

## Setup rápido do cofre

Copie `setup-vault.example.ps1` e `setup-vault.example.mjs` para `setup-vault.ps1` e `setup-vault.mjs`, preencha seus servidores e execute o script interativo sem expor senhas em histórico:

```powershell
.\setup-vault.ps1
```
