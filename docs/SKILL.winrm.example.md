---
name: infra-winrm
description: Procedimento, regras de runbook/histórico e inventário dos servidores Windows no cofre winrm-vault (PowerShell Remoting / WinRM).
---

# Infraestrutura Windows — MCP `winrm-vault`

## Procedimento obrigatório
1. Chamar `winrm_vault_status`. Se `isUnlocked: false`, pedir ao usuário para rodar `& "<CAMINHO_PARA>\unlock-cofres.ps1"` no PowerShell (sem digitar senha no chat; fallback: `winrm_vault_unlock` se preferir enviar a senha).
2. Usar **somente** `winrm_execute`, `winrm_read_file`, `winrm_write_file` e `winrm_list_dir`.
3. **Nunca** executar comandos destrutivos (`Remove-Item`, `Format-Volume`, `Restart-Computer`, `reg delete`, `DROP`, etc. — bloqueados também no código do `winrm-client.js`).
4. Antes de alterar qualquer arquivo ou registro:
   - Fazer backup `.bak.<yyyyMMdd_HHmmss>` (ou `reg export`) e confirmar existência.
   - Mostrar o plano de rollback na resposta.
   - Editar → validar → reiniciar/recarregar serviço (se aplicável) → validar saúde.
5. **Finalizar:** atualizar o runbook do servidor (seção abaixo) e entregar resumo curto (servidor, o que foi feito, resultado, `.bak`/`.reg` se houver, e 1 linha informando `Runbook atualizado: <SERVIDOR>.md`).
6. **Cofre:** Nunca perguntar ou oferecer para trancar o cofre (`winrm_vault_lock`) ao final da tarefa — ele só é trancado quando o usuário fechar o Antigravity (ou se pedir explicitamente).

## Runbooks por Servidor (Memória Operacional)

Diretório: `<SEU_DIR_RUNBOOKS>\windows\<NOME_NO_COFRE>.md` (1 arquivo por servidor, nome exato do cofre).

### Regras de Consulta (econômica em tokens)
- **NÃO** leia runbooks automaticamente ao iniciar uma conversa e **NÃO** dê sugestões proativas baseadas no runbook.
- Consulte `<SERVIDOR>.md` **somente** quando o usuário pedir (*"o que já fizemos no servidor X?"*) ou durante um troubleshooting que precise de contexto prévio.
- Leia apenas `StartLine: 1, EndLine: 60` (o histórico fica em ordem reversa).

### Regras de Registro (ao final de cada tarefa/troubleshooting)
- Ao concluir qualquer troubleshooting, alteração, restart ou diagnóstico relevante, crie ou atualize `windows\<NOME_NO_COFRE>.md` (nova entrada sempre **no topo** de `## Histórico`):
  ```markdown
  # <NOME_NO_COFRE>
  - **IP:** <ip> | **SO:** <versão Windows Server> | **Ambiente:** <região / on-prem>
  - **Serviços / Caminhos:** <serviços, IIS, bancos, portas e caminhos descobertos>

  ## Histórico

  ### YYYY-MM-DD — <Título curto>
  - **Causa/Contexto:** <contexto completo, versão/build inicial, sintoma ou pendência>
  - **Ação:** <procedimento detalhado: scripts/arquivos usados, comandos principais, backups .bak/.reg>
  - **Resultado:** <estado final, versão/build atingida, erros encontrados e causa raiz>
  - **Pendências / Próximo passo:** <o que falta fazer ou monitorar, se houver>
  ```
- **Segurança:** NUNCA grave senhas, connection strings, tokens ou chaves (sempre mascare com `****`).

## Inventário de referência (exemplo)
> A fonte de verdade é sempre `winrm_vault_status`.

| Nome no Cofre | Host / FQDN | Porta | Usuário | Notas |
| :--- | :--- | :--- | :--- | :--- |
| `win-app-01` | `win-app-01.dominio.local` | `5985` | `DOMINIO\usuario` | Servidor IIS / .NET |
| `win-ts-01` | `win-ts-01.dominio.local` | `5985` | `DOMINIO\usuario` | Terminal Server / RDS |
