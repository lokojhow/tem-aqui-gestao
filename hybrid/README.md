# Tem Aqui Gestão — modo híbrido (experimental)

## Objetivo e isolamento
Mesmo produto, interface e repositório, com instalação independente e integração opcional com Tem Aqui Itaíba, Tupanatinga e Entregas. A fonte oficial do modo independente é o banco no computador-servidor do estabelecimento. Terminais autorizados podem trabalhar pela rede local, remotamente por canal seguro ou desconectados; neste último caso mantêm uma projeção local e uma fila persistente. Nenhuma alteração deve ser mesclada em main antes da homologação. Não executar workflows de publicação estável a partir desta branch.

## Implementação nesta branch
- desktop/hybrid-local-server.cjs: SQLite experimental, isolamento por comércio, revisões e gravações atômicas.
- desktop/hybrid-operations.cjs: comandos de produtos, estoque, clientes, recebimentos, caixa e vendas; identificador único por operação; recibo idempotente; horário de ocorrência e recebimento separados.
- desktop/hybrid-api.cjs: API de diagnóstico, snapshot autorizado e operações; credenciais aleatórias por usuário/dispositivo; HTTPS obrigatório fora do teste loopback.
- hybrid/outbox.js: fila IndexedDB persistente, ordenada, isolada por operador/dispositivo; preserva operações e comprovantes; não apaga conflitos.
- hybrid/terminal.js: cache do snapshot e projeção das operações pendentes; primeira autenticação online; envio com a mesma identidade; reconciliação pela revisão do servidor.
- desktop/hybrid-server-cli.cjs: configuração local, credenciais de dispositivos, revogação, serviço experimental HTTPS e comandos de backup/restauração.
- desktop/hybrid-backup.cjs: backup SQLite consistente, verificação de integridade e restauração em novo arquivo sem substituir o banco ativo.
- desktop/hybrid-license.cjs: assinatura e verificação offline de licença e integrações permitidas. Ainda não há cobrança, painel administrativo ou política de suspensão.
- testes Node e IndexedDB simulado; workflow exclusivo desta branch, em Windows e Linux, sem publicação.

## Operação de desenvolvimento (somente dados fictícios)
Use Node 22.16.0, terminal com acesso ao código e uma pasta de dados exclusiva fora do repositório. O módulo SQLite dessa versão do Node é experimental. A pasta de dados, certificados, backups e configurações não devem ser publicados. No Windows, configure as ACLs para limitar o acesso ao usuário/serviço local. Em Linux restrinja as permissões do diretório.

1. `node desktop/hybrid-local-server.cjs --self-test`
2. `node --test desktop/hybrid-operations.test.cjs desktop/hybrid-api.test.cjs desktop/hybrid-admin.test.cjs`
3. Para os testes de fila e terminal, instalar fake-indexeddb@6.0.0 em ambiente de teste separado e apontar NODE_PATH para o node_modules correspondente. Executar `node --test desktop/hybrid-outbox.test.cjs desktop/hybrid-terminal.test.cjs`.
4. Inicialização experimental: `node desktop/hybrid-server-cli.cjs init CAMINHO/config.json loja1 proprietario pc1`. Guarde o token aleatório em local seguro. Não reutilize o banco existente do Tem Aqui.
5. Providenciar certificados TLS confiáveis para o nome do servidor. Configurar os arquivos server-key.pem e server-cert.pem na pasta indicada, host e porta. Nunca aceitar certificados inválidos nem desabilitar a validação TLS. `node desktop/hybrid-server-cli.cjs serve CAMINHO/config.json`. Por padrão, somente loopback.
6. Cadastrar terminal experimental: `node desktop/hybrid-server-cli.cjs device-add CAMINHO/config.json vendedor celular1 employee sell,cash,customers,credit`. Revogar: `node desktop/hybrid-server-cli.cjs device-disable CAMINHO/config.json vendedor celular1`.
7. Após inicializar o banco, backup: `node desktop/hybrid-server-cli.cjs backup CAMINHO/config.json OUTRO_LOCAL/backup.sqlite`. Restaurar somente em arquivo novo usando restore-copy e o ID da instalação (comando identify). Para substituição planejada, parar o serviço, verificar a cópia e preservar o original. Backup do registro de dispositivos/configuração e certificados exige procedimento separado e seguro.
8. O teste de comunicação HTTP sem TLS é exclusivo para loopback automatizado. Não utilizar em rede real.

## Regras de consistência
- A gravação da venda, estoque, caixa e crédito ocorre junto ao recibo da operação. Reenviar o mesmo identificador e conteúdo não pode gerar outra venda.
- Quando a conexão cai, a projeção do terminal é provisória. A fila contém operações imutáveis e o servidor é a autoridade final. Se o preço, saldo, caixa, relógio ou estoque divergir, a operação fica em conflito, com as seguintes bloqueadas até tratamento. O operador deve ser informado; uma venda já feita não pode simplesmente desaparecer.
- O servidor verifica as permissões com a identidade vinculada ao token, não com o perfil fornecido pelo cliente. Revogação remota só pode ser conhecida pelo terminal ao reconectar.
- A decisão atual de piloto é impedir estoque negativo e tratar preço alterado como conflito. Limite de crédito zero foi interpretado como sem limite. Essas regras e descontos/permissões especiais precisam de aprovação comercial antes da produção.
- O uso de snapshots JSON por comércio é experimental e limitado; validar carga, crescimento e migração para tabelas comerciais normalizadas antes de escalar.

## Ainda não liberado para produção
1. Adaptador completo de GestaoBackend, conexão com o layout original e todas as funcionalidades existentes (incluindo categorias, promoções, imagens, funcionários, relatórios, impressão e integrações). Nenhum arquivo original foi substituído.
2. Fluxo de login/pareamento com usuário e senha, credenciais protegidas por armazenamento seguro, criptografia de dados locais sensíveis, política de sessão offline e revogação. A autenticação por token do piloto não substitui esse fluxo.
3. Hospedagem local dos arquivos web/PWA, cache integral offline, sincronização automática na interface, indicador claro de vendas pendentes e painel de resolução de conflitos. O módulo de fila oferece agendamento, mas ainda não está conectado ao PDV.
4. Rede remota segura por túnel/VPN com identidade e TLS confiável, configuração de firewall e testes com celulares reais. Não abrir a porta do banco na internet.
5. Central administrativa Click Tecnologia, cadastro de clientes, cobrança mensal, emissão/revogação de licenças e integrações reais com os outros sistemas. A licença assinada é apenas uma base técnica; não existe bloqueio comercial automático.
6. Backup automático com retenção, armazenamento externo/criptografia, recuperação testada em ambiente de cliente; procedimento de migração de dados atuais.
7. Instalador experimental separado, serviço Windows em segundo plano e inicialização automática; não usar a release windows-latest existente. Verificar compatibilidade Electron e Node.
8. Testes de regressão do modo integrado original, concorrência em carga, homologação fiscal quando aplicável, testes físicos e aprovação do proprietário.

O repositório atualmente é público. Não incluir credenciais, chaves privadas, arquivos de configuração reais ou dados pessoais/comerciais. Não alterar a visibilidade sem autorização do proprietário.
