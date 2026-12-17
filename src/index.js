import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { vault } from './crypto-vault.js';
import { winrmExecute, winrmReadFile, winrmWriteFile, winrmListDir } from './winrm-client.js';
import { startUnlockPipe } from './unlock-pipe.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOGS_DIR = path.join(ROOT_DIR, 'logs');

function sanitizeAuditDetails(details = {}) {
  const clean = { ...details };
  delete clean.password;
  delete clean.masterPassword;
  delete clean.content;
  return clean;
}

function auditLog(toolName, details = {}) {
  const now = new Date();
  const entry = {
    timestamp: now.toISOString(),
    tool: toolName,
    ...sanitizeAuditDetails(details),
  };
  const line = JSON.stringify(entry);
  console.error(`[AUDIT-WINRM] ${line}`);

  try {
    if (!fs.existsSync(LOGS_DIR)) {
      fs.mkdirSync(LOGS_DIR, { recursive: true });
    }
    const dateStr = now.toISOString().slice(0, 10);
    const logFile = path.join(LOGS_DIR, `audit-${dateStr}.jsonl`);
    fs.appendFileSync(logFile, line + '\n', 'utf-8');
  } catch (logErr) {
    console.error(`[AUDIT-WINRM] Falha ao gravar log: ${logErr.message}`);
  }
}

function sanitizeErrorMessage(message) {
  if (!message || typeof message !== 'string') return 'Erro interno desconhecido.';
  return message.replace(/password[=:]\s*\S+/gi, 'password=***');
}

const VaultInitSchema = z.object({
  masterPassword: z.string().min(8, 'Senha mestra deve ter no mínimo 8 caracteres.'),
});

const VaultUnlockSchema = z.object({
  masterPassword: z.string().min(1, 'Senha mestra é obrigatória.'),
});

const VaultAddServerSchema = z.object({
  masterPassword: z.string().min(1).optional(),
  name: z.string().min(1),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535).optional(),
  username: z.string().min(1),
  password: z.string().min(1),
  useSsl: z.boolean().optional(),
  description: z.string().optional(),
});

const VaultAddBatchSchema = z.object({
  masterPassword: z.string().min(1).optional(),
  username: z.string().min(1),
  password: z.string().min(1),
  port: z.number().int().min(1).max(65535).optional(),
  useSsl: z.boolean().optional(),
  servers: z.array(
    z.object({
      name: z.string().min(1),
      host: z.string().min(1),
      description: z.string().optional(),
    })
  ),
});

const VaultRemoveServerSchema = z.object({
  masterPassword: z.string().min(1).optional(),
  name: z.string().min(1),
});

const WinrmExecuteSchema = z.object({
  server: z.string().min(1),
  command: z.string().min(1),
  cwd: z.string().optional(),
  timeout: z.number().int().min(1000).max(300_000).optional(),
});

const WinrmReadFileSchema = z.object({
  server: z.string().min(1),
  remotePath: z.string().min(1),
  maxBytes: z.number().int().min(1).optional(),
});

const WinrmWriteFileSchema = z.object({
  server: z.string().min(1),
  remotePath: z.string().min(1),
  content: z.string(),
});

const WinrmListDirSchema = z.object({
  server: z.string().min(1),
  remotePath: z.string().min(1),
});

const server = new Server(
  {
    name: 'winrm-vault',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'winrm_vault_status',
      description: 'Verifica o status do cofre WinRM (se inicializado, destrancado e lista de servidores Windows).',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'winrm_vault_init',
      description: 'Inicializa o cofre criptografado WinRM pela primeira vez com uma senha mestra (mín. 8 caracteres).',
      inputSchema: {
        type: 'object',
        properties: {
          masterPassword: { type: 'string', description: 'Senha mestra do cofre WinRM (mín. 8 caracteres).' },
        },
        required: ['masterPassword'],
      },
    },
    {
      name: 'winrm_vault_unlock',
      description: 'Destranca o cofre WinRM na memória da sessão atual.',
      inputSchema: {
        type: 'object',
        properties: {
          masterPassword: { type: 'string', description: 'Senha mestra do cofre WinRM.' },
        },
        required: ['masterPassword'],
      },
    },
    {
      name: 'winrm_vault_lock',
      description: 'Tranca o cofre WinRM removendo credenciais da memória.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'winrm_vault_add_server',
      description: 'Adiciona ou atualiza um servidor Windows no cofre WinRM criptografado.',
      inputSchema: {
        type: 'object',
        properties: {
          masterPassword: { type: 'string' },
          name: { type: 'string', description: 'Identificador único (ex: win-prod-01).' },
          host: { type: 'string', description: 'FQDN ou IP do servidor Windows (preferível FQDN, ex: servidor.dominio.local).' },
          port: { type: 'number', description: 'Porta WinRM (padrão: 5985 HTTP, 5986 HTTPS).' },
          username: { type: 'string', description: 'Usuário WinRM (ex: DOMINIO\\usuario ou Administrator).' },
          password: { type: 'string', description: 'Senha do usuário.' },
          useSsl: { type: 'boolean', description: 'Usar HTTPS/WinRM (5986).' },
          description: { type: 'string', description: 'Descrição do servidor.' },
        },
        required: ['name', 'host', 'username', 'password'],
      },
    },
    {
      name: 'winrm_vault_add_servers_batch',
      description: 'Adiciona ou atualiza múltiplos servidores Windows no cofre WinRM compartilhando a mesma credencial.',
      inputSchema: {
        type: 'object',
        properties: {
          masterPassword: { type: 'string' },
          username: { type: 'string', description: 'Usuário compartilhado (ex: DOMINIO\\usuario).' },
          password: { type: 'string', description: 'Senha compartilhada.' },
          port: { type: 'number' },
          useSsl: { type: 'boolean' },
          servers: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                host: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['name', 'host'],
            },
          },
        },
        required: ['username', 'password', 'servers'],
      },
    },
    {
      name: 'winrm_vault_remove_server',
      description: 'Remove um servidor Windows do cofre WinRM.',
      inputSchema: {
        type: 'object',
        properties: {
          masterPassword: { type: 'string' },
          name: { type: 'string' },
        },
        required: ['name'],
      },
    },
    {
      name: 'winrm_execute',
      description: 'Executa um comando PowerShell remoto em um servidor Windows via WinRM.',
      inputSchema: {
        type: 'object',
        properties: {
          server: { type: 'string', description: 'Nome do servidor no cofre WinRM.' },
          command: { type: 'string', description: 'Comando ou script PowerShell a executar.' },
          cwd: { type: 'string', description: 'Diretório de trabalho inicial (opcional).' },
          timeout: { type: 'number', description: 'Timeout em ms (padrão 60000).' },
        },
        required: ['server', 'command'],
      },
    },
    {
      name: 'winrm_read_file',
      description: 'Lê o conteúdo de um arquivo texto em um servidor Windows remoto via WinRM.',
      inputSchema: {
        type: 'object',
        properties: {
          server: { type: 'string' },
          remotePath: { type: 'string' },
          maxBytes: { type: 'number' },
        },
        required: ['server', 'remotePath'],
      },
    },
    {
      name: 'winrm_write_file',
      description: 'Grava um arquivo texto em um servidor Windows remoto via WinRM.',
      inputSchema: {
        type: 'object',
        properties: {
          server: { type: 'string' },
          remotePath: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['server', 'remotePath', 'content'],
      },
    },
    {
      name: 'winrm_list_dir',
      description: 'Lista arquivos e pastas de um diretório em um servidor Windows remoto via WinRM.',
      inputSchema: {
        type: 'object',
        properties: {
          server: { type: 'string' },
          remotePath: { type: 'string' },
        },
        required: ['server', 'remotePath'],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  try {
    switch (name) {
      case 'winrm_vault_status': {
        const res = vault.getStatus();
        auditLog(name, { isUnlocked: res.isUnlocked, serverCount: res.serverCount });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_vault_init': {
        const { masterPassword } = VaultInitSchema.parse(args);
        const res = vault.initVault(masterPassword);
        auditLog(name, { success: true });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_vault_unlock': {
        const { masterPassword } = VaultUnlockSchema.parse(args);
        const res = vault.unlock(masterPassword);
        auditLog(name, { success: true, count: res.servers?.length });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_vault_lock': {
        const res = vault.lock();
        auditLog(name, { success: true });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_vault_add_server': {
        const parsed = VaultAddServerSchema.parse(args);
        const res = vault.addServer(parsed.masterPassword, parsed);
        auditLog(name, { server: parsed.name, host: parsed.host });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_vault_add_servers_batch': {
        const parsed = VaultAddBatchSchema.parse(args);
        let lastRes = null;
        for (const srv of parsed.servers) {
          lastRes = vault.addServer(parsed.masterPassword, {
            name: srv.name,
            host: srv.host,
            port: parsed.port || 5985,
            username: parsed.username,
            password: parsed.password,
            useSsl: parsed.useSsl || false,
            description: srv.description || '',
          });
        }
        auditLog(name, { count: parsed.servers.length });
        return { content: [{ type: 'text', text: JSON.stringify(lastRes, null, 2) }] };
      }
      case 'winrm_vault_remove_server': {
        const parsed = VaultRemoveServerSchema.parse(args);
        const res = vault.removeServer(parsed.masterPassword, parsed.name);
        auditLog(name, { server: parsed.name });
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_execute': {
        const parsed = WinrmExecuteSchema.parse(args);
        const cred = vault.getServerCredentials(parsed.server);
        auditLog(name, { server: parsed.server, command: parsed.command });
        const res = await winrmExecute(cred, parsed.command, parsed.cwd, parsed.timeout);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_read_file': {
        const parsed = WinrmReadFileSchema.parse(args);
        const cred = vault.getServerCredentials(parsed.server);
        auditLog(name, { server: parsed.server, remotePath: parsed.remotePath });
        const res = await winrmReadFile(cred, parsed.remotePath, parsed.maxBytes);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_write_file': {
        const parsed = WinrmWriteFileSchema.parse(args);
        const cred = vault.getServerCredentials(parsed.server);
        auditLog(name, { server: parsed.server, remotePath: parsed.remotePath });
        const res = await winrmWriteFile(cred, parsed.remotePath, parsed.content);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      case 'winrm_list_dir': {
        const parsed = WinrmListDirSchema.parse(args);
        const cred = vault.getServerCredentials(parsed.server);
        auditLog(name, { server: parsed.server, remotePath: parsed.remotePath });
        const res = await winrmListDir(cred, parsed.remotePath);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
      }
      default:
        throw new Error(`Ferramenta desconhecida: ${name}`);
    }
  } catch (err) {
    const safeMsg = sanitizeErrorMessage(err.message);
    auditLog(name, { error: safeMsg });
    return {
      isError: true,
      content: [{ type: 'text', text: `Erro em ${name}: ${safeMsg}` }],
    };
  }
});

async function main() {
  startUnlockPipe('antigravity-winrm-vault', vault, auditLog);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('MCP WinRM Vault Server rodando via stdio.');
}

main().catch((err) => {
  console.error('Erro fatal ao iniciar MCP WinRM Vault:', err);
  process.exit(1);
});
