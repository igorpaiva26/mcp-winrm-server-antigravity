import { vault } from './src/crypto-vault.js';

const masterPassword = process.env.WINRM_MASTER_PASS;
const username = process.env.WINRM_AD_USER;
const password = process.env.WINRM_AD_PASS;

if (!masterPassword || masterPassword.length < 8) {
  console.error('Erro: senha mestra inválida (mínimo 8 caracteres).');
  process.exit(1);
}
if (!username || !password) {
  console.error('Erro: usuário e senha do Windows são obrigatórios.');
  process.exit(1);
}

const WINDOWS_SERVERS = [
  { name: 'WIN-SRV-01', host: 'win-srv-01.dominio.local', description: 'Servidor Windows exemplo 01' },
  { name: 'WIN-SRV-02', host: 'win-srv-02.dominio.local', description: 'Servidor Windows exemplo 02' },
];

if (!vault.isInitialized()) {
  vault.initVault(masterPassword);
  console.log('Cofre WinRM inicializado com sucesso.');
} else {
  vault.unlock(masterPassword);
  console.log('Cofre WinRM destrancado.');
}

for (const srv of WINDOWS_SERVERS) {
  vault.addServer(masterPassword, {
    name: srv.name,
    host: srv.host,
    port: 5985,
    username,
    password,
    useSsl: false,
    description: srv.description,
  });
}

console.log(`Total de ${WINDOWS_SERVERS.length} servidores Windows gravados com segurança no cofre winrm-vault!`);
