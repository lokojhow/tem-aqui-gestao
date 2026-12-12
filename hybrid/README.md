# Tem Aqui Gestão — Piloto híbrido local 0.1.0

**Experimental, somente dados fictícios.** Branch feat/modo-hibrido-local. Nenhum arquivo preexistente deve ser modificado em main, nem a release windows-latest substituída. O modo integrado existente permanece separado. Este piloto ainda não é a versão comercial completa.

## O que o piloto implementa

- Servidor SQLite no computador do estabelecimento, gravações atômicas e recibos idempotentes de operações. O servidor não usa Supabase.
- Interface original (index.html e app-v094.js, transformados apenas ao servir a versão piloto); PDV, produtos, categorias, promoções, estoque, clientes, fiado, caixa e relatórios básicos. Reaproveita o logo e os estilos; inclui os leitores existentes, mas requer teste físico.
- Terminal HTTPS com cache de dados e fila IndexedDB, inclusive após fechar o navegador. Após reconectar, reenvia o mesmo ID e payload, valida a revisão e atualiza os dados. O PWA possui cache próprio, sem scripts CDN.
- Credencial individual por operador e dispositivo; permissões e revogação no servidor. No piloto, o operador digita identificador e token do dispositivo, inclusive para reabrir o cache offline.
- Indicador explícito de pendências e conflitos; reenvio manual do mesmo ID após conferência. Não há descarte de vendas pendentes.
- Backup consistente SQLite, verificação de integridade, restauração em novo arquivo, e backup diário configurável enquanto o servidor estiver ligado.
- Painel Click separado: cadastro de estabelecimento, mensalidade por cliente, recebimentos manuais, licenças assinadas Ed25519, autorização individual de Itaíba, Tupanatinga e Entregas. Sem acesso ao banco de vendas dos clientes.
- Instalação de licença no computador-servidor, validada pela instalação e estabelecimento. As autorizações podem ser consultadas pela API autenticada, mas os conectores externos ainda não foram implantados. Nenhuma licença bloqueia acesso ao banco comercial neste piloto.
- Instalador Windows separado (Inno Setup) e pacote do painel administrativo. Os builds são artefatos privados da execução do GitHub Actions, não uma publicação ou atualização da versão estável.

## Instalação piloto no Windows

1. No GitHub Actions, abra o workflow "Gerar instalador isolado do piloto híbrido", selecione uma execução aprovada e baixe o artefato Tem-Aqui-Gestao-Hybrid-Piloto. O ZIP contém o instalador .exe e SHA-256. Confira o hash antes de executar. A versão piloto não possui assinatura comercial de código.
2. Instale no caminho sugerido, separado da aplicação estável. Abra "Iniciar servidor piloto" no menu Iniciar. O script usa a pasta LOCALAPPDATA/ClickTecnologia/TemAquiGestaoHybridPilot, fora do diretório do programa. Não use dados reais.
3. A primeira execução cria configuração e uma credencial de proprietário. Guarde o token em local seguro. Não envie por chat, não inclua em URL, não o publique.
4. É obrigatório fornecer certificado TLS confiável para o nome/IP do servidor, com chave privada correspondente. Os arquivos padrão são server-key.pem e server-cert.pem na pasta de dados. Configure host/porta e rede somente com suporte técnico. A configuração inicial escuta exclusivamente 127.0.0.1:8765; não permite acesso remoto enquanto não configurada. Não desative a validação TLS.
5. Após iniciar, abra https://NOME_DO_SERVIDOR:8765 (substitua pelo endereço coberto pelo certificado). Faça o login com o identificador e token do operador. Para outro terminal, cadastre um dispositivo específico. O navegador precisa confiar no certificado. Instale o PWA se o navegador oferecer essa opção.
6. Mantenha a janela do servidor aberta. Serviço Windows e inicialização automática em segundo plano ainda não estão instalados. O instalador não apaga o banco de dados ao desinstalar.

## Comandos do servidor (Node 22.16.0)

Os comandos são executados no diretório de instalação, usando runtime/node.exe no Windows ou Node compatível para desenvolvimento. Use a pasta de dados exclusiva e restrita por ACLs. Substitua CONFIG pelo caminho completo de config.json.

- `node desktop/hybrid-server-cli.cjs init CONFIG loja1 proprietario pc1` — criar instalação.
- `node desktop/hybrid-server-cli.cjs serve CONFIG` — iniciar servidor com interface HTTPS.
- `node desktop/hybrid-server-cli.cjs device-add CONFIG vendedor celular1 employee sell,cash,customers,credit` — token individual.
- `node desktop/hybrid-server-cli.cjs device-disable CONFIG vendedor celular1` — revogar acesso; dispositivo offline só recebe a revogação ao reconectar.
- `node desktop/hybrid-server-cli.cjs identify CONFIG` — ID da instalação depois de iniciar o banco.
- `node desktop/hybrid-server-cli.cjs backup CONFIG DESTINO/backup.sqlite` — backup manual. Destino deve ser novo.
- `node desktop/hybrid-server-cli.cjs backup-config CONFIG PASTA_EXTERNA` — backup diário; não exclui backups automaticamente. Escolha disco seguro e protegido. A rotina começa com o servidor ligado e não depende de nuvem.
- `node desktop/hybrid-server-cli.cjs restore-copy CONFIG BACKUP NOVO_ARQUIVO ID_DA_INSTALACAO` — restauração em novo arquivo. Não sobrescreve o banco ativo. Parar servidor e preservar original antes de qualquer substituição.
- `node desktop/hybrid-server-cli.cjs license-trust CONFIG CHAVE_PUBLICA_PEM` — configure uma vez a chave pública conferida com a Click.
- `node desktop/hybrid-server-cli.cjs license-install CONFIG ARQUIVO_LICENCA` — instalar licença assinada; exige ID da loja e instalação correspondentes e validade vigente.
- `node desktop/hybrid-server-cli.cjs license-status CONFIG` — consultar status e autorizações.

Faça backup separado da configuração, do registro de credenciais, das chaves TLS e do emissor administrativo. Nenhum desses arquivos deve ir ao GitHub. A rotina automática copia somente o banco comercial. Recomenda-se disco externo criptografado e teste periódico de restauração.

## Painel Click Tecnologia

Baixe separadamente o artefato Click-Admin-Piloto e extraia em pasta exclusiva do administrador. Execute admin-start.ps1 (ou os comandos abaixo com Node). Guarde o token do painel e a chave privada; o pacote distribuído aos clientes não deve conter a chave de emissão.

- `node hybrid/admin-server.cjs init DIRETORIO_ADMIN` — cria banco, chave Ed25519 e token do administrador.
- `node hybrid/admin-server.cjs serve DIRETORIO_ADMIN 8766` — painel em http://127.0.0.1:8766, apenas na própria máquina.

Cadastre o estabelecimento com seu ID de instalação, valor mensal acordado e ID da loja. Os recebimentos são manuais, identificados por referência única; não existe cobrança bancária automática. Selecione as integrações permitidas e emita licença com validade. Salve a licença e a chave pública separadamente para instalação no servidor do cliente. Desativar um cadastro impede novas licenças; as já emitidas não são revogadas instantaneamente. A central ainda não está hospedada na internet.

## Regras adotadas para o piloto

- O servidor é a autoridade final; em operação offline os dados são provisórios. Conflitos não são descartados. A fila só avança após confirmação ou tratamento do conflito inicial.
- Estoque negativo não é permitido. Divergência de preço, caixa ou saldo gera conflito. Limite de crédito zero significa sem limite. Promoções simultâneas usam o maior desconto vigente, com arredondamento em centavos; publicação externa é bloqueada. Política comercial definitiva ainda precisa de homologação.
- A licença controla autorizações assinadas; não ativa integrações nem envia os dados da loja. Não há política automática de bloqueio por vencimento.
- A credencial é individual; não há login por senha, pareamento por QR ou sessão offline com vencimento definidos. Não use em ambiente compartilhado sem proteção do sistema operacional e do dispositivo.
- A base SQLite usa snapshots JSON limitados a 16 MiB; validar volume e normalização antes de uso comercial. Não aceitar dados pessoais reais neste piloto.

## Testes

O workflow de testes executa a base SQLite, API, operações, backup, licenças, categorias, promoção, painel Click, fila e adaptador em Windows e Linux. Um job separado em Ubuntu 24.04 usa Chromium real para registrar venda sem rede, reabrir o PWA e reconciliar com o servidor. Os builds do instalador usam testes de núcleo como pré-condição. Consulte a execução específica correspondente ao commit antes de utilizar o artefato.

## Pendências reais antes de comercializar

- Homologação no computador Windows do usuário, navegador/celular reais, periféricos, impressoras, teste de rede e servidor remoto. Configurar TLS, firewall e VPN/túnel seguro sem expor o banco. Não há serviço Windows automático.
- Gestão visual completa de funcionários, login por senha e pareamento, armazenamento protegido de credenciais, criptografia do cache e política de acesso offline/revogação.
- Integrações reais, com autorização explícita e mapeamento de cada estabelecimento, Tem Aqui Itaíba/Tupanatinga/Entregas. Preservar a operação integrada atual. Nenhum conector real implementado no piloto.
- Hospedar e proteger o painel Click para acesso centralizado remoto; configurar recebimentos reais e política de renovação/licença, sem bloquear acesso ou exportação dos dados do cliente.
- Imagens locais dos produtos, recursos adicionais e correções específicas da interface original, impressão, relatórios avançados, migração segura e reconciliação de dados existentes, testes de regressão integral.
- Resolução auditada de conflitos irreconciliáveis, proteção contra uso simultâneo de múltiplas abas, testes de carga e crescimento, retenção e criptografia dos backups, recuperação de configuração e chaves.
- Assinatura do instalador, atualização automática segregada, políticas comerciais e fiscais aplicáveis (não é emissão de NF-e/NFC-e).

O repositório é público. Não publicar credenciais, chaves privadas, bancos de clientes, dados pessoais ou configurações reais.
